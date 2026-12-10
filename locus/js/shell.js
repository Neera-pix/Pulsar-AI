// =====================================================
// PULSAR AI — Shell (Реальный UI без заглушек)
// =====================================================
import { Pulsar } from './pulsar.js';
import { engine } from './engine.js';
import { memory } from './memory.js';
import { personas } from './personas.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

// Состояние
const UI = {
  activeChatId: null,
  activePersonaId: 'analyst',
  activePersonalityId: null,
  colliderRunning: false,
};

// Загрузка чатов из памяти телефона (localStorage)
let CHATS = JSON.parse(localStorage.getItem('pulsar_chats')) || [];
let MESSAGES = JSON.parse(localStorage.getItem('pulsar_messages')) || {};

function saveData() {
  localStorage.setItem('pulsar_chats', JSON.stringify(CHATS));
  localStorage.setItem('pulsar_messages', JSON.stringify(MESSAGES));
}

// Пульсары
const pulsars = new Map();
function makePulsar(key, canvas, opts) {
  if (!canvas) return;
  try {
    if (!pulsars.has(key)) pulsars.set(key, new Pulsar(canvas, opts));
    pulsars.get(key).resize();
  } catch (e) {}
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2500);
}

function showTab(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
  const tgt = $('screen-' + name);
  if (tgt) tgt.classList.remove('hidden');
  document.querySelectorAll('#nav .tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));

  if (name === 'home') { renderChatList(); makePulsar('home', $('pulsar-home'), { color: 'cyan', energy: 0.3 }); }
  if (name === 'profile') renderPersonalityList();
  if (name === 'settings') renderSettings();
  if (name === 'inference') refreshInferenceUI();
}

// Рендер списка чатов
function renderChatList() {
  const list = $('chat-list');
  if (!CHATS.length) {
    list.innerHTML = `<div class="empty-state">Нет чатов. Нажмите + чтобы создать.</div>`;
    return;
  }

  list.innerHTML = CHATS.map(c => {
    const msgs = MESSAGES[c.id] || [];
    const lastMsg = msgs.length ? msgs[msgs.length - 1].text.slice(0, 40) : 'Нет сообщений';
    return `
      <button class="chat-item" data-action="open-chat" data-chat="${c.id}">
        <div class="av a1">${esc(c.name[0].toUpperCase())}</div>
        <div class="ci">
          <div class="ci-top"><span class="ci-name">${esc(c.name)}</span></div>
          <div class="ci-bot"><span class="ci-prev">${esc(lastMsg)}</span></div>
        </div>
      </button>`;
  }).join('');
}

// Открытие чата
function openChat(chatId) {
  const chat = CHATS.find(c => c.id === chatId);
  if (!chat) return;
  UI.activeChatId = chatId;
  $('chat-header-name').textContent = chat.name;
  
  const stream = $('chat-stream');
  const msgs = MESSAGES[chatId] || [];
  stream.innerHTML = msgs.length ? '' : `<div class="sys">Начало диалога</div>`;
  
  msgs.forEach(m => appendMessageToDOM(chatId, m));
  
  document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
  $('screen-chat').classList.remove('hidden');
  stream.scrollTop = stream.scrollHeight;
}

function appendMessageToDOM(chatId, msg) {
  const stream = $('chat-stream');
  const isOut = msg.role === 'out';
  const div = document.createElement('div');
  div.className = `msg ${isOut ? 'out' : 'in'}`;
  div.innerHTML = `
    <div class="mcol">
      <div class="meta"><span>${isOut ? 'Вы' : 'Pulsar AI'}</span><span>·</span><span>${msg.time || ''}</span></div>
      <div class="bubble ${isOut ? 'out' : 'in'}">${esc(msg.text)}</div>
    </div>`;
  stream.appendChild(div);
}

// Отправка сообщения
async function sendChat() {
  if (!engine.getStatus().loadedModel) {
    toast('Сначала загрузите GGUF модель в Настройках!');
    showTab('settings');
    return;
  }
  const input = $('text-input');
  const text = input.value.trim();
  if (!text || !UI.activeChatId) return;

  const chatId = UI.activeChatId;
  if (!MESSAGES[chatId]) MESSAGES[chatId] = [];

  const time = new Date().toLocaleTimeString().slice(0, 5);
  const userMsg = { role: 'out', text, time };
  MESSAGES[chatId].push(userMsg);
  appendMessageToDOM(chatId, userMsg);
  saveData();
  input.value = '';
  
  const stream = $('chat-stream');
  stream.scrollTop = stream.scrollHeight;

  // Индикатор загрузки
  const thinkEl = document.createElement('div');
  thinkEl.className = 'msg in';
  thinkEl.innerHTML = `<div class="mcol"><div class="bubble in thinking-text">думает<span class="dots-anim"></span></div></div>`;
  stream.appendChild(thinkEl);

  try {
    const result = await engine.generate(text);
    stream.removeChild(thinkEl);
    
    const aiMsg = { role: 'in', text: result.text, time: new Date().toLocaleTimeString().slice(0, 5) };
    MESSAGES[chatId].push(aiMsg);
    appendMessageToDOM(chatId, aiMsg);
    saveData();
    
    // Показываем токены/сек
    const tools = document.createElement('div');
    tools.className = 'msg-tools';
    tools.innerHTML = `<span class="tool-chip toks">⚡ ${result.tokS} tok/s</span>`;
    stream.querySelector('.msg:last-child .bubble').appendChild(tools);
    
    stream.scrollTop = stream.scrollHeight;
  } catch (err) {
    stream.removeChild(thinkEl);
    toast('Ошибка: ' + err.message);
  }
}

// Настройки (Загрузка модели)
function renderSettings() {
  const list = $('models-list');
  const status = engine.getStatus();
  if (status.loadedModel) {
    list.innerHTML = `<div class="model-item"><span class="dotm on"></span><span>${esc(status.loadedModel.name)}</span></div>`;
  } else {
    list.innerHTML = `<div class="empty-state">Модель не загружена</div>`;
  }
}

// Обработчики кликов
function initEvents() {
  document.getElementById('app').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === 'show-tab') showTab(btn.dataset.tab);
    if (action === 'open-chat') openChat(btn.dataset.chat);
    
    // СОЗДАНИЕ ЧАТА
    if (action === 'new-chat') {
      const name = prompt('Название нового чата:');
      if (name && name.trim()) {
        const newChat = { id: Date.now().toString(), name: name.trim() };
        CHATS.unshift(newChat);
        MESSAGES[newChat.id] = [];
        saveData();
        renderChatList();
        openChat(newChat.id);
      }
    }

    // ЗАГРУЗКА МОДЕЛИ
    if (action === 'load-model' || action === 'new-model') {
      $('gguf-uploader').click();
    }

    if (action === 'send-chat') sendChat();
    if (action === 'open-inference') showTab('inference');
  });

  // Обработка выбора GGUF файла
  $('gguf-uploader').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    toast('Загрузка ' + file.name + '...');
    try {
      await engine.loadModel(file);
      toast('Модель успешно загружена!');
      renderSettings();
    } catch (err) {
      toast('Ошибка загрузки: ' + err.message);
    }
    e.target.value = ''; // сброс
  });

  // Отправка по Enter
  $('text-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') sendChat();
  });

  // Переключение GPU / CPU
  document.querySelectorAll('[data-action="set-device"]').forEach(btn => {
    btn.addEventListener('click', () => {
      engine.setMode(btn.dataset.dev);
      refreshInferenceUI();
    });
  });
}

function refreshInferenceUI() {
  const status = engine.getStatus();
  document.querySelectorAll('.dev-btn').forEach(b => b.classList.toggle('active', b.dataset.dev === status.mode));
  const badge = $('infer-mode-badge');
  if (badge) {
    badge.textContent = status.mode.toUpperCase();
    badge.className = 'mode-badge ' + status.mode;
  }
}

// Запуск
async function init() {
  personas.init();
  await memory.init();
  await engine.detect();
  initEvents();
  showTab('home');
  renderChatList();
}

// Запуск
async function init() {
  try {
    console.log("Запуск приложения...");
    personas.init();
    
    // Если база данных тормозит, мы не ждем её бесконечно
    memory.init().catch(e => console.warn('Ошибка памяти:', e)); 
    
    await engine.detect();
    initEvents();
    showTab('home');
    renderChatList();
    console.log("Приложение успешно запущено!");
  } catch (err) {
    console.error("Критическая ошибка при запуске:", err);
    alert("Ошибка при запуске: " + err.message);
  }
}

// Правильный запуск для модулей
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

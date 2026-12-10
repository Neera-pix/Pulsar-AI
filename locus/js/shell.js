// =====================================================
// LOCUS — Shell
// UI-слой: навигация, рендер, обработка действий.
// Связывает engine + memory + personas + pulsar.
// =====================================================

import { Pulsar } from './pulsar.js';
import { engine, MODEL_CATALOG } from './engine.js';
import { memory, MEMORY_TYPES, MEMORY_SCOPES, HISTORY_TYPES } from './memory.js';
import { personas, PRESETS } from './personas.js';

// ---------- Утилиты ----------
const $ = (id) => document.getElementById(id);
const $$ = (sel) => document.querySelectorAll(sel);

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, m => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]
  ));
}

function nowClock() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtDateShort(iso) {
  if (!iso) return '';
  return String(iso).slice(0, 10);
}

function toast(msg) {
  const t = $('toast');
  if (!t) return;
  t.textContent = String(msg);
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}

// ---------- Состояние UI ----------
const UI = {
  activeChatId: null,
  activePersonaId: null,
  activePersonalityId: null,
  editingMemoryId: null,
  memScope: 'all',
  memSelectedChats: [],
  memFilter: 'all',
  memFilterChat: null,
  histFilter: 'all',
  colliderRunning: false,
  colliderRound: 0,
  colliderTopic: 'архитектура локального AI на телефоне'
};

// Демо-чаты (позже — в storage)
const CHATS = [
  { id: 'main', name: 'Аналитик', personaId: 'analyst', avatarClass: 'a1', icon: 'Q', lastMessage: '', unread: 0 },
  { id: 'dev', name: 'Кодер', personaId: 'coder', avatarClass: 'a3', icon: 'G', lastMessage: '', unread: 0 },
  { id: 'docs', name: 'Документы', personaId: 'analyst', avatarClass: 'a4', icon: '📄', lastMessage: '', unread: 0 }
];

// Сообщения чатов: { chatId: [{ role: 'in'|'out', text, ts, metrics? }] }
const MESSAGES = {};

// Пульсары
const pulsars = new Map(); // key → Pulsar

function makePulsar(key, canvas, opts = {}) {
  if (!canvas) return null;
  if (pulsars.has(key)) {
    try { pulsars.get(key).resize(); } catch (_) {}
    return pulsars.get(key);
  }
  try {
    const p = new Pulsar(canvas, opts);
    pulsars.set(key, p);
    return p;
  } catch (err) {
    console.warn('pulsar create failed', key, err);
    return null;
  }
}

function disposePulsar(key) {
  const p = pulsars.get(key);
  if (p) { p.destroy(); pulsars.delete(key); }
}

// ---------- Навигация ----------
function showTab(name) {
  $$('.screen').forEach(s => s.classList.add('hidden'));
  const tgt = $('screen-' + name);
  if (tgt) tgt.classList.remove('hidden');

  $$('#nav .tab').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === name);
  });

  // Ленивая инициализация при показе экрана
  requestAnimationFrame(() => {
    if (name === 'home') {
      makePulsar('home', $('pulsar-home'), { color: 'cyan', energy: 0.35, density: 0.22 });
      renderChatList();
    }
    if (name === 'profile') renderPersonalityList();
    if (name === 'settings') { renderModelsList(); renderAgentsList(); }
    if (name === 'inference') refreshInferenceUI();
    if (name === 'memory') renderMemoryList();
    if (name === 'history') renderHistory();
    if (name === 'group') {
      renderColliderMembers();
      makeColliderPulsars();
    }
  });
}

function openChat(chatId) {
  const chat = CHATS.find(c => c.id === chatId);
  if (!chat) { toast('Чат не найден'); return; }

  UI.activeChatId = chatId;
  UI.activePersonaId = chat.personaId || 'analyst';

  const persona = personas.get(UI.activePersonaId);
  const model = engine.getLoadedModel();

  $('chat-header-name').textContent = persona ? persona.name : chat.name;
  updateStatusLines();

  // Рендер сообщений
  renderChatStream(chatId);

  $$('.screen').forEach(s => s.classList.add('hidden'));
  $('screen-chat').classList.remove('hidden');
  $$('#nav .tab').forEach(b => b.classList.remove('active'));

  requestAnimationFrame(() => {
    const canvas = $('pulsar-chat');
    if (canvas) {
      const key = 'chat-' + chatId;
      const color = persona ? persona.color : 'cyan';
      makePulsar(key, canvas, { color, energy: 0.4, density: 0.28 });
    }
  });
}

function openGroup() {
  $$('.screen').forEach(s => s.classList.add('hidden'));
  $('screen-group').classList.remove('hidden');
  $$('#nav .tab').forEach(b => b.classList.remove('active'));

  requestAnimationFrame(() => {
    renderColliderMembers();
    makeColliderPulsars();
    renderGroupStream();
  });
}

function openInference() {
  $$('.screen').forEach(s => s.classList.add('hidden'));
  $('screen-inference').classList.remove('hidden');
  $$('#nav .tab').forEach(b => b.classList.remove('active'));
  requestAnimationFrame(() => refreshInferenceUI());
}

function openMemory(chatId) {
  $$('.screen').forEach(s => s.classList.add('hidden'));
  $('screen-memory').classList.remove('hidden');
  $$('#nav .tab').forEach(b => b.classList.remove('active'));

  if (chatId) {
    UI.memFilter = 'chats';
    UI.memFilterChat = chatId;
  } else {
    UI.memFilter = 'all';
    UI.memFilterChat = null;
  }
  requestAnimationFrame(() => {
    $$('.mem-filter').forEach(b => b.classList.toggle('active', b.dataset.filter === UI.memFilter));
    renderMemoryList();
  });
}

function openHistory() {
  $$('.screen').forEach(s => s.classList.add('hidden'));
  $('screen-history').classList.remove('hidden');
  $$('#nav .tab').forEach(b => b.classList.remove('active'));
  requestAnimationFrame(() => renderHistory());
}

function openPersonality(id) {
  UI.activePersonalityId = id;

  let p;
  if (id === 'new') {
    p = {
      id: null,
      name: 'Новая личность',
      role: 'описание роли',
      modelId: 'qwen25-3b',
      color: 'cyan',
      systemPrompt: '',
      params: { temperature: 0.7, topP: 0.9, topK: 40, contextLength: 4096, repeatPenalty: 1.1 }
    };
  } else {
    p = personas.get(id);
    if (!p) { toast('Личность не найдена'); return; }
  }

  $('per-head-title').textContent = id === 'new' ? 'Новая личность' : p.name;
  $('per-name-display').textContent = p.name;
  $('per-role-display').textContent = p.modelId + ' · ' + p.role;
  $('per-name-input').value = p.name;
  $('per-role-input').value = p.role;
  $('per-system').value = p.systemPrompt || '';

  renderModelOptions($('per-model'), p.modelId);
  renderPresetChips();

  $('per-temp').value = p.params.temperature;
  $('per-temp-val').textContent = p.params.temperature.toFixed(2);
  $('per-topp').value = p.params.topP;
  $('per-topp-val').textContent = p.params.topP.toFixed(2);
  $('per-topk').value = p.params.topK;
  $('per-topk-val').textContent = p.params.topK;
  $('per-ctx').value = p.params.contextLength;
  $('per-ctx-val').textContent = p.params.contextLength;
  $('per-rep').value = p.params.repeatPenalty;
  $('per-rep-val').textContent = p.params.repeatPenalty.toFixed(2);

  renderPersonaMemoryPreview();

  $$('.screen').forEach(s => s.classList.add('hidden'));
  $('screen-personality').classList.remove('hidden');
  $$('#nav .tab').forEach(b => b.classList.remove('active'));

  requestAnimationFrame(() => {
    const canvas = $('pulsar-personality');
    if (canvas) {
      disposePulsar('personality');
      makePulsar('personality', canvas, { color: p.color, energy: 0.45, density: 0.32 });
    }
  });
}

// ---------- Рендер: главная → чаты ----------
function renderChatList() {
  const list = $('chat-list');
  if (!list) return;

  const colliderHTML = `
    <button class="chat-item collider" data-action="open-group">
      <div class="av a2">⚡</div>
      <div class="ci">
        <div class="ci-top">
          <span class="ci-name">Коллайдер · общий чат</span>
          <span class="tag live">LIVE</span>
        </div>
        <div class="ci-bot">
          <span class="ci-prev">${esc(personas.colliderPersonas().map(p => p.name).join(' ↔ '))}</span>
        </div>
      </div>
    </button>`;

  const chatsHTML = CHATS.map(c => {
    const persona = personas.get(c.personaId);
    const name = persona ? `${persona.name}` : c.name;
    const last = (MESSAGES[c.id] && MESSAGES[c.id].length)
      ? MESSAGES[c.id][MESSAGES[c.id].length - 1].text
      : '';
    const preview = last ? last.slice(0, 60) : 'Нет сообщений';
    return `
      <button class="chat-item" data-action="open-chat" data-chat="${esc(c.id)}">
        <div class="av ${c.avatarClass}">${esc(c.icon)}</div>
        <div class="ci">
          <div class="ci-top">
            <span class="ci-name">${esc(name)}</span>
            <span class="ci-time">${last ? nowClock() : ''}</span>
          </div>
          <div class="ci-bot">
            <span class="ci-prev">${esc(preview)}</span>
          </div>
        </div>
      </button>`;
  }).join('');

  list.innerHTML = colliderHTML + chatsHTML;

  // Счётчик памяти
  const st = memory.stats();
  const homeCount = $('home-mem-count');
  if (homeCount) homeCount.textContent = `${st.total} фактов`;
  const memLine = $('mem-count-line');
  if (memLine) memLine.textContent = `${st.total} фактов • ${st.allChats} общих • ${st.byChats} по чатам`;

  // Активная модель на карточке
  const activeModel = $('home-active-model');
  if (activeModel) {
    const loaded = engine.getLoadedModel();
    activeModel.textContent = loaded ? `${loaded.name} · ${loaded.quant}` : 'Модель не загружена';
  }
}

// ---------- Рендер: чат ----------
function renderChatStream(chatId) {
  const stream = $('chat-stream');
  if (!stream) return;

  const msgs = MESSAGES[chatId] || [];
  if (!msgs.length) {
    stream.innerHTML = `<div class="sys">Локальная сессия • история в OPFS</div>`;
    return;
  }

  stream.innerHTML = `<div class="sys">Локальная сессия • история в OPFS</div>` +
    msgs.map(m => messageHTML(m)).join('');

  initMsgPulsars(stream);
  stream.scrollTop = stream.scrollHeight;
}

function messageHTML(m) {
  const persona = personas.get(UI.activePersonaId);
  const color = persona ? persona.color : 'cyan';
  const inCls = color === 'magenta' ? 'magenta' : color === 'amber' ? 'amber' : color === 'lime' ? 'lime' : '';
  const name = persona ? persona.name : 'AI';
  const model = persona ? personas.get(persona.id)?.modelId : '';

  if (m.role === 'out') {
    return `
      <div class="msg out">
        <div class="mcol">
          <div class="meta"><span>Вы</span><span>·</span><span>${esc(m.ts || '')}</span></div>
          <div class="bubble out">${esc(m.text)}</div>
        </div>
      </div>`;
  }

  const tools = [];
  if (m.metrics) {
    tools.push(`<span class="tool-chip toks">⚡ ${m.metrics.tokS} tok/s</span>`);
    tools.push(`<span class="tool-chip mode">${m.metrics.mode === 'gpu' ? '🎮 GPU' : '🔋 CPU'}</span>`);
    tools.push(`<span class="tool-chip">ctx ${m.metrics.contextLength}</span>`);
  }

  const avCls = color === 'magenta' ? 'ai-avatar sm mg' : color === 'amber' ? 'ai-avatar sm am' : color === 'lime' ? 'ai-avatar sm lm' : 'ai-avatar sm';

  return `
    <div class="msg in">
      <div class="${avCls}"><canvas class="ai-msg-canvas"></canvas></div>
      <div class="mcol">
        <div class="meta"><span>${esc(name)}</span><span>·</span><span>${esc(m.ts || '')}</span></div>
        <div class="bubble in ${inCls}">${esc(m.text)}
          ${tools.length ? `<div class="msg-tools">${tools.join('')}</div>` : ''}
        </div>
      </div>
    </div>`;
}

function initMsgPulsars(root) {
  if (!root) return;
  root.querySelectorAll('.ai-msg-canvas').forEach((c, i) => {
    const key = 'msg-' + (root.id || 'x') + '-' + i;
    makePulsar(key, c, { color: 'cyan', energy: 0.3, density: 0.22 });
  });
}

function showThinking(persona) {
  const stream = $('chat-stream');
  if (!stream) return null;
  const el = document.createElement('div');
  el.className = 'msg in';
  el.innerHTML = `
    <div class="think-pulsar"><canvas></canvas></div>
    <div class="mcol">
      <div class="meta"><span>${esc(persona ? persona.name : 'AI')}</span><span>·</span><span>размышляет</span></div>
      <div class="bubble in thinking-text">обрабатывает запрос<span class="dots-anim"></span></div>
    </div>`;
  stream.appendChild(el);
  stream.scrollTop = stream.scrollHeight;

  const canvas = el.querySelector('canvas');
  const key = 'thinking-' + Date.now();
  makePulsar(key, canvas, { color: persona ? persona.color : 'magenta', energy: 0.8, density: 0.32 });
  return { el, key };
}

function hideThinking(t) {
  if (!t) return;
  disposePulsar(t.key);
  t.el.remove();
}

function addMessage(chatId, msg) {
  if (!MESSAGES[chatId]) MESSAGES[chatId] = [];
  msg.ts = msg.ts || nowClock();
  MESSAGES[chatId].push(msg);
}

// ---------- Отправка в чат ----------
async function sendChat() {
  const input = $('text-input');
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;
  if (!UI.activeChatId) { toast('Откройте чат'); return; }

  const chatId = UI.activeChatId;
  const personaId = UI.activePersonaId || 'analyst';
  const persona = personas.get(personaId) || personas.get('analyst');

  addMessage(chatId, { role: 'out', text });
  input.value = '';

  // Перерисовать ленту (просто добавляем DOM, чтобы не перерисовывать всё)
  const stream = $('chat-stream');
  if (stream) {
    const wrap = document.createElement('div');
    wrap.innerHTML = messageHTML({ role: 'out', text, ts: nowClock() });
    stream.appendChild(wrap.firstElementChild);
    stream.scrollTop = stream.scrollHeight;
  }

  memory.logEvent('chat', persona ? persona.name : 'Чат', text.slice(0, 50), chatId);

  const built = personas.buildPrompt(personaId, text, chatId);
  const thinking = showThinking(persona);

  try {
    const result = await engine.generate(built.prompt, built.params);
    hideThinking(thinking);

    const reply = { role: 'in', text: result.text, metrics: result };
    addMessage(chatId, reply);

    if (stream) {
      const wrap = document.createElement('div');
      wrap.innerHTML = messageHTML(reply);
      const node = wrap.firstElementChild;
      stream.appendChild(node);
      const canvas = node.querySelector('.ai-msg-canvas');
      if (canvas) makePulsar('msg-' + Date.now(), canvas, { color: persona ? persona.color : 'cyan', energy: 0.3, density: 0.22 });
      stream.scrollTop = stream.scrollHeight;
    }

    memory.logEvent('chat', persona ? persona.name : 'AI', result.text.slice(0, 60), chatId, {
      tokS: result.tokS, mode: result.mode
    });
  } catch (err) {
    hideThinking(thinking);
    toast('Ошибка: ' + err.message);
  }
}

// ---------- Коллайдер ----------
function renderColliderMembers() {
  const root = $('group-members');
  if (!root) return;
  const list = personas.colliderPersonas();
  const avatarCls = { cyan: '', magenta: 'mg', amber: 'am', lime: 'lm' };

  root.innerHTML = list.map(p => `
    <div class="group-member">
      <div class="ai-avatar ${avatarCls[p.color] || ''}">
        <canvas class="pulsar-grp" data-color="${esc(p.color)}" data-persona="${esc(p.id)}"></canvas>
      </div>
      <div class="name" data-persona="${esc(p.id)}">${esc(p.name)}</div>
    </div>
  `).join('');
}

function makeColliderPulsars() {
  $$('.pulsar-grp').forEach(c => {
    const personaId = c.dataset.persona;
    const color = c.dataset.color || 'cyan';
    const key = 'grp-' + personaId;
    makePulsar(key, c, { color, energy: 0.3, density: 0.24 });
  });
}

function setColliderActiveMember(personaId) {
  $$('.group-member .name').forEach(n => {
    n.classList.toggle('active', n.dataset.persona === personaId);
  });
}

function renderGroupStream() {
  const stream = $('group-stream');
  if (!stream) return;
  const msgs = MESSAGES.group || [];
  if (!msgs.length) {
    stream.innerHTML = `<div class="sys">Коллайдер моделей • раунд = обмен 4 реплик</div>`;
    return;
  }
  stream.innerHTML = `<div class="sys">Коллайдер моделей • раунд = обмен 4 реплик</div>` +
    msgs.map(m => {
      if (m.role === 'out') {
        return `
          <div class="msg out">
            <div class="mcol">
              <div class="meta"><span>Вы</span><span>·</span><span>${esc(m.ts || '')}</span></div>
              <div class="bubble out">${esc(m.text)}</div>
            </div>
          </div>`;
      }
      if (m.role === 'round') {
        return `<div class="round-tag">РАУНД ${esc(String(m.text))}</div>`;
      }
      const color = m.color || 'cyan';
      const avCls = color === 'magenta' ? 'ai-avatar sm mg' : color === 'amber' ? 'ai-avatar sm am' : color === 'lime' ? 'ai-avatar sm lm' : 'ai-avatar sm';
      const bubbleCls = color === 'magenta' ? 'magenta' : color === 'amber' ? 'amber' : color === 'lime' ? 'lime' : '';
      const tools = m.metrics
        ? `<div class="msg-tools">
             <span class="tool-chip toks">⚡ ${m.metrics.tokS} tok/s</span>
             <span class="tool-chip mode">${m.metrics.mode === 'gpu' ? '🎮 GPU' : '🔋 CPU'}</span>
           </div>`
        : '';
      return `
        <div class="msg in">
          <div class="${avCls}"><canvas class="ai-msg-canvas"></canvas></div>
          <div class="mcol">
            <div class="meta"><span>${esc(m.name || '')}</span><span>·</span><span>${esc(m.ts || '')}</span></div>
            <div class="bubble in ${bubbleCls}">${esc(m.text)}${tools}</div>
          </div>
        </div>`;
    }).join('');
  initMsgPulsars(stream);
  stream.scrollTop = stream.scrollHeight;
}

function addGroupMessage(msg) {
  if (!MESSAGES.group) MESSAGES.group = [];
  msg.ts = msg.ts || nowClock();
  MESSAGES.group.push(msg);
}

async function startRound() {
  if (UI.colliderRunning) return;
  UI.colliderRunning = true;
  UI.colliderRound++;
  const roundNum = UI.colliderRound;

  $('grp-start').classList.add('hidden');
  $('grp-stop').classList.remove('hidden');
  $('grp-state').textContent = 'round ' + roundNum;

  addGroupMessage({ role: 'round', text: String(roundNum) });
  renderGroupStream();

  memory.logEvent('group', 'Коллайдер · раунд ' + roundNum, 'Запущен раунд моделей', 'group');

  await personas.runCollider(UI.colliderTopic, {
    onStart: (persona) => {
      setColliderActiveMember(persona.id);
    },
    onReply: (persona, result) => {
      addGroupMessage({
        role: 'in',
        name: persona.name + ' · ' + persona.modelId,
        text: result.text,
        color: persona.color,
        metrics: { tokS: result.tokS, mode: result.mode, contextLength: result.contextLength || engine.getContext() }
      });
      renderGroupStream();
    },
    shouldStop: () => !UI.colliderRunning
  }, (prompt, params) => engine.generate(prompt, params));

  setColliderActiveMember(null);
  UI.colliderRunning = false;
  $('grp-start').classList.remove('hidden');
  $('grp-stop').classList.add('hidden');
  $('grp-state').textContent = 'idle';
}

function stopRound() {
  UI.colliderRunning = false;
  engine.cancelGeneration();
  setColliderActiveMember(null);
  $('grp-start').classList.remove('hidden');
  $('grp-stop').classList.add('hidden');
  $('grp-state').textContent = 'idle';
}

async function sendGroup() {
  const input = $('group-input');
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;
  UI.colliderTopic = text;
  addGroupMessage({ role: 'out', text });
  input.value = '';
  renderGroupStream();
  memory.logEvent('group', 'Коллайдер', text.slice(0, 40), 'group');
  await new Promise(r => setTimeout(r, 200));
  startRound();
}

// ---------- Рендер: личности ----------
function renderPersonalityList() {
  const root = $('personality-list');
  if (!root) return;

  const list = personas.list();
  if (!list.length) {
    root.innerHTML = `<div class="empty-state">Пока нет личностей</div>`;
    return;
  }

  const avatarCls = { cyan: '', magenta: 'mg', amber: 'am', lime: 'lm' };

  root.innerHTML = list.map(p => `
    <button class="card personality-card" data-action="open-personality" data-id="${esc(p.id)}">
      <div class="ai-avatar ${avatarCls[p.color] || ''}">
        <canvas class="pulsar-pers" data-color="${esc(p.color)}" data-id="${esc(p.id)}"></canvas>
      </div>
      <div class="personality-card-body">
        <div class="personality-card-name">${esc(p.name)}${p.builtin ? '' : ' <span class="tag cy" style="margin-left:6px">СВОЯ</span>'}</div>
        <div class="personality-card-role">${esc(p.modelId)} · ${esc(p.role)}</div>
        <div class="personality-card-tags">
          <span class="tag cy">T=${p.params.temperature.toFixed(2)}</span>
          <span class="tag cy">CTX=${p.params.contextLength}</span>
        </div>
      </div>
      <svg class="arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--dim)" stroke-width="2">
        <polyline points="9 18 15 12 9 6"/>
      </svg>
    </button>
  `).join('');

  requestAnimationFrame(() => {
    root.querySelectorAll('.pulsar-pers').forEach(c => {
      const id = c.dataset.id;
      const color = c.dataset.color || 'cyan';
      makePulsar('pers-' + id, c, { color, energy: 0.28, density: 0.22 });
    });
  });

  // Профиль пользователя (заглушка, если не заполнен)
  const profileHero = $('profile-hero');
  if (profileHero && !profileHero.dataset.filled) {
    $('profile-name').textContent = 'Локальный профиль';
    $('profile-id').textContent = 'ID #' + (Math.floor(1000 + Math.random() * 9000));
    $('profile-tags').innerHTML = `
      <button class="persona-tag" data-action="open-memory">🧠 ${memory.stats().total} фактов</button>
      <span class="persona-tag">🤖 ${list.length} личности</span>
    `;
    profileHero.dataset.filled = '1';
  }
}

function renderPersonaMemoryPreview() {
  const root = $('per-mem-preview');
  if (!root) return;
  const items = memory.listMemory({ scope: 'all' }).slice(0, 3);
  if (!items.length) {
    root.innerHTML = `<div class="hint">Нет общих фактов. Добавьте на экране «Память».</div>`;
    return;
  }
  root.innerHTML = items.map(m => `
    <div class="mem-chip"><b>${MEMORY_TYPES[m.type].label}:</b> ${esc(m.text.slice(0, 80))}${m.text.length > 80 ? '…' : ''}</div>
  `).join('');
}

function renderPresetChips() {
  const root = $('preset-chips');
  if (!root) return;
  const list = personas.listPresets();
  root.innerHTML = list.map(p => `
    <button class="preset-chip" data-action="apply-preset" data-preset="${esc(p.id)}">${esc(p.label)}</button>
  `).join('');
}

// ---------- Рендер: модели и агенты ----------
function renderModelsList() {
  const root = $('models-list');
  if (!root) return;
  const installed = engine.listInstalled();
  const all = engine.listCatalog();

  root.innerHTML = all.map(m => {
    const on = installed.some(x => x.id === m.id);
    return `
      <div class="model-item">
        <div class="model-item-name">
          <span class="dotm ${on ? 'on' : 'off'}"></span>
          <span>${esc(m.name)} · ${esc(m.quant)}</span>
        </div>
        <span class="mono dim-10">${m.sizeMB} МБ</span>
      </div>`;
  }).join('');
}

function renderAgentsList() {
  const root = $('agents-list');
  if (!root) return;
  const list = personas.colliderPersonas();
  root.innerHTML = list.map(p => `
    <div class="agent-item">
      <div class="agent-av">${esc(p.name.charAt(0))}</div>
      <div>
        <div class="agent-name">${esc(p.name)}</div>
        <div class="agent-role">${esc(p.modelId)} · ${esc(p.role)}</div>
      </div>
    </div>
  `).join('');
}

function renderModelOptions(select, currentValue) {
  if (!select) return;
  const list = engine.listInstalled();
  select.innerHTML = list.map(m => `
    <option value="${esc(m.id)}" ${currentValue === m.id ? 'selected' : ''}>${esc(m.name)} · ${esc(m.quant)}</option>
  `).join('');
  if (currentValue && !list.some(m => m.id === currentValue)) {
    const opt = document.createElement('option');
    opt.value = currentValue;
    opt.textContent = currentValue;
    opt.selected = true;
    select.appendChild(opt);
  }
}

// ---------- Рендер: память ----------
function renderMemoryList() {
  const root = $('mem-list');
  if (!root) return;

  let list = memory.listMemory();
  if (UI.memFilter === 'all-chats') list = list.filter(m => m.scope === 'all');
  else if (UI.memFilter === 'chats') list = list.filter(m => m.scope === 'chats');
  else if (['fact', 'preference', 'context'].includes(UI.memFilter)) list = list.filter(m => m.type === UI.memFilter);

  if (UI.memFilterChat && UI.memFilter === 'chats') {
    list = list.filter(m => m.scope === 'chats' && m.chats.includes(UI.memFilterChat));
  }

  if (!list.length) {
    root.innerHTML = `<div class="empty-state">Пусто. Добавьте память кнопкой ниже.</div>`;
  } else {
    root.innerHTML = list.map(m => {
      const scopeLabel = m.scope === 'all'
        ? `<span class="scope-tag all">Все чаты</span>`
        : `<span class="scope-tag chats">${esc(m.chats.join(', '))}</span>`;
      return `
        <div class="mem-card">
          <div class="mem-card-head">
            <span class="type-tag ${esc(m.type)}">${esc(MEMORY_TYPES[m.type].label)}</span>
            ${scopeLabel}
          </div>
          <div class="mem-card-body">${esc(m.text)}</div>
          <div class="mem-card-foot">
            <span class="mem-card-date">${esc(fmtDateShort(m.date))}</span>
            <div class="mem-card-actions">
              <button class="mem-act" data-action="edit-memory" data-id="${esc(m.id)}">✎</button>
              <button class="mem-act del" data-action="delete-memory" data-id="${esc(m.id)}">🗑</button>
            </div>
          </div>
        </div>`;
    }).join('');
  }

  const st = memory.stats();
  const line = $('mem-count-line');
  if (line) line.textContent = `${st.total} фактов • ${st.allChats} общих • ${st.byChats} по чатам`;
}

function openMemorySheet(id) {
  UI.editingMemoryId = id || null;
  const sheet = $('mem-sheet');
  if (!sheet) return;
  sheet.classList.remove('hidden');
  requestAnimationFrame(() => sheet.classList.add('open'));

  const title = $('mem-sheet-title');
  const textEl = $('mem-text');
  const typeEl = $('mem-type');
  const delBtn = $('mem-delete-btn');

  if (id) {
    const m = memory.getMemory(id);
    if (!m) return;
    title.textContent = 'Редактировать память';
    textEl.value = m.text;
    typeEl.value = m.type;
    UI.memScope = m.scope;
    UI.memSelectedChats = [...m.chats];
    delBtn.classList.remove('hidden');
  } else {
    title.textContent = 'Новая память';
    textEl.value = '';
    typeEl.value = 'fact';
    UI.memScope = 'all';
    UI.memSelectedChats = [];
    delBtn.classList.add('hidden');
  }
  setMemScope(UI.memScope);
  renderMemChatList();
}

function closeMemorySheet() {
  const sheet = $('mem-sheet');
  if (!sheet) return;
  sheet.classList.remove('open');
  setTimeout(() => sheet.classList.add('hidden'), 260);
  UI.editingMemoryId = null;
}

function setMemScope(scope) {
  UI.memScope = scope;
  $$('.scope-btn').forEach(b => b.classList.toggle('active', b.dataset.scope === scope));
  const listEl = $('mem-chat-list');
  if (listEl) listEl.classList.toggle('hidden', scope !== 'chats');
}

function renderMemChatList() {
  const root = $('mem-chat-list');
  if (!root) return;
  root.innerHTML = CHATS.map(c => `
    <label class="chat-check">
      <input type="checkbox" value="${esc(c.id)}" ${UI.memSelectedChats.includes(c.id) ? 'checked' : ''}>
      <span>${esc(c.name)}</span>
    </label>
  `).join('');
  root.querySelectorAll('input[type=checkbox]').forEach(cb => {
    cb.addEventListener('change', () => {
      const v = cb.value;
      if (cb.checked) { if (!UI.memSelectedChats.includes(v)) UI.memSelectedChats.push(v); }
      else UI.memSelectedChats = UI.memSelectedChats.filter(x => x !== v);
    });
  });
}

async function saveMemory() {
  const text = $('mem-text').value.trim();
  if (!text) { toast('Введите текст'); return; }
  if (UI.memScope === 'chats' && UI.memSelectedChats.length === 0) {
    toast('Выберите хотя бы один чат'); return;
  }
  const type = $('mem-type').value;

  try {
    if (UI.editingMemoryId) {
      await memory.updateMemory(UI.editingMemoryId, {
        text, type, scope: UI.memScope, chats: UI.memSelectedChats
      });
      memory.logEvent('memory', 'Изменена память', text.slice(0, 40));
    } else {
      await memory.addMemory({ text, type, scope: UI.memScope, chats: UI.memSelectedChats });
      memory.logEvent('memory', 'Добавлена память', text.slice(0, 40));
    }
    closeMemorySheet();
    renderMemoryList();
    if (UI.activePersonaId) renderPersonaMemoryPreview();
    toast('Память сохранена');
  } catch (err) {
    toast('Ошибка: ' + err.message);
  }
}

async function deleteMemoryById(id) {
  if (!confirm('Удалить эту память?')) return;
  try {
    await memory.removeMemory(id);
    memory.logEvent('memory', 'Удалена память', '');
    renderMemoryList();
    toast('Удалено');
  } catch (err) { toast(err.message); }
}

// ---------- Рендер: история ----------
function renderHistory() {
  const root = $('hist-list');
  if (!root) return;

  const list = memory.listHistory({ type: UI.histFilter === 'all' ? null : UI.histFilter });
  if (!list.length) {
    root.innerHTML = `<div class="empty-state">Пусто</div>`;
  } else {
    const groups = {};
    for (const h of list) {
      const day = String(h.date).slice(0, 10);
      if (!groups[day]) groups[day] = [];
      groups[day].push(h);
    }
    const days = Object.keys(groups).sort().reverse();
    root.innerHTML = days.map(day => {
      const items = groups[day].map(h => {
        const icon = HISTORY_TYPES[h.type] ? HISTORY_TYPES[h.type].icon : '·';
        const cls = h.type === 'memory' ? 'mem' : h.type === 'personality' ? 'per' : h.type === 'group' ? 'grp' : '';
        const time = String(h.date).slice(11);
        return `
          <button class="hist-item" data-action="hist-open" data-chat="${esc(h.chatId || '')}">
            <div class="hist-icon ${cls}">${esc(icon)}</div>
            <div class="hist-body">
              <div class="hist-title">${esc(h.title)}</div>
              <div class="hist-preview">${esc(h.preview || '')}</div>
            </div>
            <div class="hist-time">${esc(time)}</div>
          </button>`;
      }).join('');
      return `<div class="hist-date">${esc(day)}</div>${items}`;
    }).join('');
  }

  const line = $('hist-count-line');
  if (line) line.textContent = `${list.length} событий`;
}

// ---------- Рендер: инференс ----------
function refreshInferenceUI() {
  const mode = engine.getMode();
  const ctx = engine.getContext();
  const status = engine.getStatus();

  // Кнопки устройства
  $$('.dev-btn').forEach(b => b.classList.toggle('active', b.dataset.dev === mode));
  const badge = $('infer-mode-badge');
  if (badge) {
    badge.textContent = mode === 'gpu' ? 'GPU' : 'CPU';
    badge.className = 'mode-badge ' + mode;
  }

  // Скорость
  const speedMap = { gpu: 28, cpu: 8 };
  const gpuSpeed = $('gpu-speed');
  if (gpuSpeed) gpuSpeed.textContent = '~' + speedMap.gpu + ' tok/s';
  const cpuSpeed = $('cpu-speed');
  if (cpuSpeed) cpuSpeed.textContent = '~' + speedMap.cpu + ' tok/s';

  // Контекст
  $$('.ctx-btn').forEach(b => b.classList.toggle('active', +b.dataset.ctx === ctx));
  const ctxVal = $('ctx-val');
  if (ctxVal) ctxVal.textContent = ctx;
  const ctxSlider = $('sl-ctx-global');
  if (ctxSlider && +ctxSlider.value !== ctx) ctxSlider.value = ctx;

  // Информация о контексте
  const ctxInfo = $('ctx-info');
  if (ctxInfo) {
    const info = ctx <= 2048
      ? '<b>2K токенов</b> — быстрый старт. KV-cache ~400 МБ.'
      : ctx <= 4096
      ? '<b>4K токенов</b> — оптимальный баланс для 12 ГБ RAM. KV-cache ~800 МБ.'
      : ctx <= 8192
      ? '<b>8K токенов</b> — длинные диалоги. KV-cache ~1.5 ГБ. На CPU медленно.'
      : '<b>16K токенов</b> — максимум. KV-cache может быть >3 ГБ. Только для коротких сессий.';
    ctxInfo.innerHTML = info;
  }

  // WebGPU детект
  const gpuDetect = $('gpu-detect');
  if (gpuDetect) {
    const ok = status.webgpu;
    gpuDetect.innerHTML = ok
      ? `<span class="dot cyan"></span><span>WebGPU: <b class="cyan">доступен</b> • VRAM ~${status.vramMB} МБ</span>`
      : `<span class="dot" style="background:var(--amber);box-shadow:0 0 8px var(--amber)"></span><span>WebGPU: <b style="color:var(--amber)">недоступен</b> — будет CPU</span>`;
  }

  // Скорость в правой плашке
  const speedVal = $('speed-val');
  if (speedVal) speedVal.innerHTML = `${status.estimatedSpeed}<span class="u">tok/s</span>`;
  const latency = $('latency-val');
  if (latency) latency.textContent = `~${mode === 'gpu' ? 120 : 380} ms`;

  // Бары графика
  const bars = $$('#speed-chart .speed-bar');
  bars.forEach(b => {
    const h = mode === 'gpu' ? (40 + Math.random() * 55) : (15 + Math.random() * 40);
    b.style.height = Math.min(100, h) + '%';
    b.style.background = mode === 'gpu'
      ? 'linear-gradient(180deg,var(--cyan),var(--magenta))'
      : 'linear-gradient(180deg,var(--amber),var(--pink))';
  });

  // Подсказка
  const hint = $('infer-hint');
  if (hint) {
    hint.textContent = mode === 'gpu'
      ? 'WebGPU-ускорение. Максимальная скорость — 25–35 tok/s на Qwen 3B Q4. Требует поддержку WebGPU и достаточный объём VRAM.'
      : 'WASM на CPU. Медленно, но стабильно — 6–10 tok/s. Работает даже без WebGPU.';
  }

  // Кнопки в настройках
  $('set-btn-gpu')?.classList.toggle('active', mode === 'gpu');
  $('set-btn-cpu')?.classList.toggle('active', mode === 'cpu');

  updateStatusLines();
}

function updateStatusLines() {
  const mode = engine.getMode();
  const ctx = engine.getContext();
  const status = engine.getStatus();
  const modeLabel = mode === 'gpu' ? 'GPU' : 'CPU';

  const home = $('home-mode-line');
  if (home) home.textContent = `${modeLabel} • ${status.estimatedSpeed} tok/s • ctx ${ctx}`;
  const chat = $('chat-header-mode');
  if (chat) chat.textContent = `${modeLabel} • ctx ${ctx}`;
  const infer = $('infer-status-line');
  if (infer) infer.textContent = `${modeLabel} • ${status.estimatedSpeed} tok/s • ctx ${ctx}`;
  const quick = $('quick-infer-mode');
  if (quick) quick.textContent = modeLabel;
  const chatInfer = $('chat-infer-info');
  if (chatInfer) chatInfer.textContent = `${modeLabel} • ctx ${ctx}`;
}

// ---------- Действия: чат-настройки ----------
function openChatSheet() {
  const sheet = $('chat-sheet');
  if (!sheet) return;
  sheet.classList.remove('hidden');
  requestAnimationFrame(() => sheet.classList.add('open'));

  const count = UI.activeChatId ? memory.forChat(UI.activeChatId).length : 0;
  const el = $('chat-mem-count');
  if (el) el.textContent = `${count} применимых фактов`;

  updateStatusLines();
  renderModelOptions($('chat-model-select'), engine.getLoadedModel()?.id);
}

function closeChatSheet() {
  const sheet = $('chat-sheet');
  if (!sheet) return;
  sheet.classList.remove('open');
  setTimeout(() => sheet.classList.add('hidden'), 260);
}

// ---------- Действия: слайдеры ----------
function bindSlider(id, valId, fmt) {
  const sl = $(id);
  const val = $(valId);
  if (!sl || !val) return;
  sl.addEventListener('input', () => {
    val.textContent = fmt ? fmt(sl.value) : sl.value;
  });
}

function bindAllSliders() {
  bindSlider('per-temp', 'per-temp-val', v => (+v).toFixed(2));
  bindSlider('per-topp', 'per-topp-val', v => (+v).toFixed(2));
  bindSlider('per-topk', 'per-topk-val');
  bindSlider('per-ctx', 'per-ctx-val');
  bindSlider('per-rep', 'per-rep-val', v => (+v).toFixed(2));
  bindSlider('sl-temp', 's-temp', v => (+v).toFixed(2));
  bindSlider('sl-topp', 's-topp', v => (+v).toFixed(2));
  bindSlider('sl-topk', 's-topk');
  bindSlider('sl-rep', 's-rep', v => (+v).toFixed(2));
  bindSlider('sl-max', 's-max');

  const ctxSlider = $('sl-ctx-global');
  if (ctxSlider) {
    ctxSlider.addEventListener('input', () => {
      engine.setContext(+ctxSlider.value);
      refreshInferenceUI();
    });
  }
}

// ---------- Действия: сохранение личности ----------
function savePersonality() {
  const id = UI.activePersonalityId;
  const name = $('per-name-input').value.trim() || 'Без имени';
  const role = $('per-role-input').value.trim();
  const systemPrompt = $('per-system').value;
  const modelId = $('per-model').value;
  const params = {
    temperature: +$('per-temp').value,
    topP: +$('per-topp').value,
    topK: +$('per-topk').value,
    contextLength: +$('per-ctx').value,
    repeatPenalty: +$('per-rep').value
  };

  try {
    if (id === 'new' || id == null) {
      const created = personas.create({
        name, role, systemPrompt, modelId, params, color: 'cyan'
      });
      UI.activePersonalityId = created.id;
      toast('Личность создана');
      memory.logEvent('personality', 'Создана личность', name);
    } else {
      personas.update(id, { name, role, systemPrompt, modelId, params });
      toast('Личность сохранена');
      memory.logEvent('personality', 'Изменена личность', name);
    }
    showTab('profile');
  } catch (err) {
    toast('Ошибка: ' + err.message);
  }
}

function deletePersonality() {
  const id = UI.activePersonalityId;
  if (!id || id === 'new') { showTab('profile'); return; }
  if (!confirm('Удалить личность?')) return;
  try {
    personas.remove(id);
    memory.logEvent('personality', 'Удалена личность', '');
    toast('Удалено');
    showTab('profile');
  } catch (err) {
    toast(err.message);
  }
}

// ---------- Действия: экспорт ----------
function exportHistory() {
  const jsonl = memory.exportJSONL();
  const blob = new Blob([jsonl], { type: 'application/x-ndjson' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `locus-history-${Date.now()}.jsonl`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('История экспортирована');
}

// ---------- Действия: файлы ----------
function pickGGUFFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.gguf,application/octet-stream';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    toast('Файл: ' + file.name + ' (' + Math.round(file.size / 1024 / 1024) + ' МБ)');
    // TODO: реальная загрузка через wllama
  };
  input.click();
}

function pickAttachment() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.pdf,.docx,.txt,.md,image/*';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    toast('Обработка ' + file.name + '...');
    try {
      const doc = await memory.parseFile(file);
      toast(`Готово: ${doc.chunkCount} фрагментов`);
      memory.logEvent('memory', 'Загружен документ', file.name, UI.activeChatId);
    } catch (err) {
      toast('Ошибка: ' + err.message);
    }
  };
  input.click();
}

// ---------- Делегирование событий ----------
function initDelegation() {
  const app = $('app');
  if (!app) return;

  app.addEventListener('click', async (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;

    switch (action) {
      case 'show-tab':
        showTab(target.dataset.tab);
        break;
      case 'open-chat':
        openChat(target.dataset.chat);
        break;
      case 'open-group':
        openGroup();
        break;
      case 'open-inference':
        openInference();
        break;
      case 'open-memory':
        openMemory(target.dataset.chat || null);
        break;
      case 'open-history':
        openHistory();
        break;
      case 'open-personality':
        openPersonality(target.dataset.id || 'new');
        break;
      case 'save-personality':
        savePersonality();
        break;
      case 'delete-personality':
        deletePersonality();
        break;
      case 'apply-preset': {
        const preset = personas.getPreset(target.dataset.preset);
        if (preset) {
          $('per-system').value = preset.text;
          toast('Пресет применён');
        }
        break;
      }
      case 'save-custom-preset': {
        const text = $('per-system').value.trim();
        if (!text) { toast('Промпт пуст'); break; }
        try {
          personas.addCustomPreset({ label: '⭐ Свой', text });
          renderPresetChips();
          toast('Сохранено как пресет');
        } catch (err) { toast(err.message); }
        break;
      }
      case 'set-device':
        engine.setMode(target.dataset.dev);
        refreshInferenceUI();
        break;
      case 'set-ctx':
        engine.setContext(+target.dataset.ctx);
        refreshInferenceUI();
        break;
      case 'test-inference': {
        toast('Замер скорости...');
        const sv = $('speed-val');
        if (sv) sv.innerHTML = '…<span class="u">tok/s</span>';
        try {
          await engine.generate('Тест производительности. Ответь одним предложением.', { maxTokens: 64 });
          refreshInferenceUI();
          toast('Замер завершён');
        } catch (err) {
          toast('Ошибка: ' + err.message);
        }
        break;
      }
      case 'load-model':
        pickGGUFFile();
        break;
      case 'new-model':
        pickGGUFFile();
        break;
      case 'new-chat':
        toast('Создание чата — в разработке');
        break;
      case 'attach':
        pickAttachment();
        break;
      case 'send-chat':
        sendChat();
        break;
      case 'send-group':
        sendGroup();
        break;
      case 'start-round':
        startRound();
        break;
      case 'stop-round':
        stopRound();
        break;
      case 'open-memory-sheet':
        openMemorySheet(null);
        break;
      case 'open-chat-sheet':
        openChatSheet();
        break;
      case 'close-memory-sheet':
        closeMemorySheet();
        break;
      case 'close-chat-sheet':
        closeChatSheet();
        break;
      case 'set-mem-scope':
        setMemScope(target.dataset.scope);
        break;
      case 'save-memory':
        saveMemory();
        break;
      case 'edit-memory':
        openMemorySheet(target.dataset.id);
        break;
      case 'delete-memory':
        deleteMemoryById(target.dataset.id);
        break;
      case 'delete-memory-from-sheet':
        if (UI.editingMemoryId) {
          await deleteMemoryById(UI.editingMemoryId);
          closeMemorySheet();
        }
        break;
      case 'set-mem-filter':
        UI.memFilter = target.dataset.filter;
        if (UI.memFilter !== 'chats') UI.memFilterChat = null;
        $$('.mem-filter').forEach(b => b.classList.toggle('active', b.dataset.filter === UI.memFilter));
        renderMemoryList();
        break;
      case 'set-hist-filter':
        UI.histFilter = target.dataset.filter;
        $$('#hist-list').length; // no-op
        $$('.mem-filter').forEach(b => {
          if (b.dataset.action === 'set-hist-filter') {
            b.classList.toggle('active', b.dataset.filter === UI.histFilter);
          }
        });
        renderHistory();
        break;
      case 'apply-chat-settings':
        toast('Настройки сохранены');
        closeChatSheet();
        break;
      case 'reset-chat-settings':
        toast('Сброшено');
        break;
      case 'export-history':
        exportHistory();
        break;
      case 'hist-open':
        if (target.dataset.chat) {
          const c = CHATS.find(x => x.id === target.dataset.chat);
          if (c) { openChat(c.id); break; }
        }
        toast('Открыть событие');
        break;
      default:
        console.warn('unknown action', action);
    }
  });

  // Enter для отправки сообщений
  const textInput = $('text-input');
  if (textInput) {
    textInput.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); }
    });
  }
  const groupInput = $('group-input');
  if (groupInput) {
    groupInput.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendGroup(); }
    });
  }

  // Имя личности — превью в реальном времени
  const nameInput = $('per-name-input');
  if (nameInput) {
    nameInput.addEventListener('input', () => {
      $('per-name-display').textContent = nameInput.value || 'Без имени';
    });
  }
}

// ---------- Инициализация ----------
async function init() {
  try {
    // Данные
    personas.init();
    await memory.init();
    await engine.detect();

    // Автозагрузка модели, если есть
    const installed = engine.listInstalled();
    if (installed.length > 0) {
      engine.loadModel(installed[0].id).catch(() => {});
    }

    // Привязки
    bindAllSliders();
    initDelegation();

    // Начальный рендер
    showTab('home');
    refreshInferenceUI();

    // Подписки на изменения модулей
    memory.on('memory:changed', () => {
      renderMemoryList();
      if (UI.activePersonaId) renderPersonaMemoryPreview();
      renderChatList();
    });
    memory.on('history:added', () => {
      if (!$('screen-history').classList.contains('hidden')) renderHistory();
    });
    personas.on('personas:changed', () => {
      renderPersonalityList();
      renderAgentsList();
      renderChatList();
    });
    engine.on('status', () => updateStatusLines());

    console.log('Locus initialized');
  } catch (err) {
    console.error('init failed', err);
    toast('Ошибка инициализации: ' + err.message);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

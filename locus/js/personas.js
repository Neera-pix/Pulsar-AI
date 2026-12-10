// =====================================================
// LOCUS — Personas
// Личности, промпт-пресеты, агенты, коллайдер.
// Экспорт: personas (объект), PRESETS, DEFAULT_PERSONAS
// =====================================================

import { memory } from './memory.js';

// ---------- Промпт-пресеты ----------
export const PRESETS = {
  analyst: {
    id: 'analyst',
    label: '📊 Аналитик',
    text: 'Ты — Аналитик. Разбираешь документы, извлекаешь факты, всегда ссылаешься на источник. Отвечаешь структурно: тезис → доказательство → вывод. Сомнения выражаешь явно.',
    builtin: true
  },
  coder: {
    id: 'coder',
    label: '💻 Кодер',
    text: 'Ты — Кодер. Пишешь чистый, комментированный код. Всегда указываешь язык, зависимости и edge-кейсы. Предпочитаешь минимальные решения. Отвечаешь кодом, а не абзацами текста.',
    builtin: true
  },
  critic: {
    id: 'critic',
    label: '🔍 Критик',
    text: 'Ты — Критик. Твоя задача — найти слабые места в плане, коде или тексте. Будь конструктивен: указывай не только проблему, но и альтернативу. Не соглашайся ради согласия.',
    builtin: true
  },
  creative: {
    id: 'creative',
    label: '✨ Креатив',
    text: 'Ты — креативный помощник. Генерируешь нестандартные идеи, используешь метафоры и неожиданные повороты. Не боишься предлагать смелые решения. Избегаешь шаблонных ответов.',
    builtin: true
  },
  mentor: {
    id: 'mentor',
    label: '🎓 Ментор',
    text: 'Ты — Ментор. Объясняешь сложное простыми словами, задаёшь наводящие вопросы, помогаешь ученику прийти к ответу самому. Не даёшь готовых решений сразу — ведёшь по шагам.',
    builtin: true
  },
  translator: {
    id: 'translator',
    label: '🌐 Переводчик',
    text: 'Ты — Переводчик. Переводишь точно, сохраняя стиль и нюансы. Если фраза двусмысленна — уточняешь контекст. Не добавляешь и не убираешь смысл.',
    builtin: true
  }
};

// ---------- Дефолтные личности ----------
export const DEFAULT_PERSONAS = [
  {
    id: 'analyst',
    name: 'Аналитик',
    role: 'строгий, структурный, с цитатами',
    modelId: 'qwen25-3b',
    color: 'cyan',
    systemPrompt: PRESETS.analyst.text,
    params: { temperature: 0.4, topP: 0.9, topK: 40, contextLength: 4096, repeatPenalty: 1.1 },
    builtin: true
  },
  {
    id: 'coder',
    name: 'Кодер',
    role: 'инженерный, точный',
    modelId: 'gemma3n-4b',
    color: 'magenta',
    systemPrompt: PRESETS.coder.text,
    params: { temperature: 0.2, topP: 0.85, topK: 30, contextLength: 8192, repeatPenalty: 1.05 },
    builtin: true
  },
  {
    id: 'critic',
    name: 'Критик',
    role: 'скептичный, ищет слабости',
    modelId: 'phi35-mini',
    color: 'amber',
    systemPrompt: PRESETS.critic.text,
    params: { temperature: 0.6, topP: 0.9, topK: 40, contextLength: 4096, repeatPenalty: 1.15 },
    builtin: true
  },
  {
    id: 'router',
    name: 'Роутер',
    role: 'классификатор запросов',
    modelId: 'smollm2-135m',
    color: 'lime',
    systemPrompt: 'Ты — Роутер. Классифицируешь запрос пользователя по сложности: simple / complex / agent_needed / file_qa. Отвечаешь одним словом-категорией.',
    params: { temperature: 0.1, topP: 0.7, topK: 10, contextLength: 2048, repeatPenalty: 1.0 },
    builtin: true
  }
];

// ---------- Коллайдер: роли и порядок ----------
const COLLIDER_ORDER = ['analyst', 'coder', 'critic', 'router'];

// ---------- Состояние ----------
const STATE = {
  list: [],
  customPresets: {},
  ready: false
};

// ---------- События ----------
const listeners = new Map();
function emit(event, data) {
  const set = listeners.get(event);
  if (!set) return;
  for (const cb of set) {
    try { cb(data); } catch (err) { console.error('personas: listener error', err); }
  }
}

// ---------- Утилиты ----------
function uid(prefix = 'per') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function clone(obj) {
  if (obj == null) return obj;
  if (Array.isArray(obj)) return obj.map(clone);
  if (typeof obj === 'object') {
    const out = {};
    for (const k in obj) out[k] = clone(obj[k]);
    return out;
  }
  return obj;
}

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

function normalizeParams(p = {}) {
  return {
    temperature:   p.temperature   != null ? clamp(+p.temperature, 0, 1.5)   : 0.7,
    topP:          p.topP          != null ? clamp(+p.topP, 0, 1)            : 0.9,
    topK:          p.topK          != null ? clamp(Math.round(+p.topK), 1, 100) : 40,
    contextLength: p.contextLength != null ? clamp(Math.round(+p.contextLength), 512, 32768) : 4096,
    repeatPenalty: p.repeatPenalty != null ? clamp(+p.repeatPenalty, 1, 1.5) : 1.1
  };
}

function normalizePersona(input = {}) {
  return {
    id: input.id || uid(),
    name: String(input.name || 'Без имени').slice(0, 32),
    role: String(input.role || '').slice(0, 80),
    modelId: input.modelId || 'qwen25-3b',
    color: input.color || 'cyan',
    systemPrompt: String(input.systemPrompt || ''),
    params: normalizeParams(input.params),
    builtin: !!input.builtin,
    createdAt: input.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

// ---------- Публичный API ----------
export const personas = {
  // ---- инициализация ----
  init() {
    if (STATE.ready) return;
    STATE.list = DEFAULT_PERSONAS.map(clone);
    STATE.ready = true;
    emit('ready', { count: STATE.list.length });
  },

  // ---- CRUD личностей ----
  list() {
    return STATE.list.map(clone);
  },

  get(id) {
    const p = STATE.list.find(x => x.id === id);
    return p ? clone(p) : null;
  },

  create(input) {
    const p = normalizePersona({ ...input, id: null, builtin: false });
    STATE.list.push(p);
    emit('persona:added', clone(p));
    emit('personas:changed', { action: 'create', id: p.id });
    return clone(p);
  },

  update(id, patch) {
    const idx = STATE.list.findIndex(x => x.id === id);
    if (idx < 0) throw new Error('Личность не найдена');
    const cur = STATE.list[idx];
    const next = normalizePersona({
      ...cur,
      ...patch,
      id: cur.id,
      builtin: cur.builtin,
      params: { ...cur.params, ...(patch.params || {}) },
      createdAt: cur.createdAt,
      updatedAt: new Date().toISOString()
    });
    STATE.list[idx] = next;
    emit('persona:updated', clone(next));
    emit('personas:changed', { action: 'update', id });
    return clone(next);
  },

  remove(id) {
    const cur = STATE.list.find(x => x.id === id);
    if (!cur) return false;
    if (cur.builtin) throw new Error('Встроенную личность удалить нельзя');
    STATE.list = STATE.list.filter(x => x.id !== id);
    emit('persona:removed', { id });
    emit('personas:changed', { action: 'remove', id });
    return true;
  },

  // ---- промпт-пресеты ----
  listPresets() {
    const builtin = Object.values(PRESETS);
    const custom = Object.values(STATE.customPresets);
    return [...builtin, ...custom];
  },

  getPreset(id) {
    return PRESETS[id] || STATE.customPresets[id] || null;
  },

  applyPreset(personaId, presetId) {
    const preset = this.getPreset(presetId);
    if (!preset) throw new Error('Пресет не найден');
    return this.update(personaId, { systemPrompt: preset.text });
  },

  addCustomPreset({ label, text }) {
    if (!text || !text.trim()) throw new Error('Пустой текст пресета');
    const id = uid('preset');
    STATE.customPresets[id] = {
      id,
      label: String(label || '⭐ Свой').slice(0, 32),
      text: String(text).trim(),
      builtin: false
    };
    emit('presets:changed', { id });
    return clone(STATE.customPresets[id]);
  },

  removeCustomPreset(id) {
    delete STATE.customPresets[id];
    emit('presets:changed', { id });
  },

  // ---- сборка эффективного промпта (с памятью и историей) ----
  buildPrompt(personaId, userPrompt, chatId) {
    const p = this.get(personaId);
    if (!p) throw new Error('Личность не найдена');

    const relevant = (memory && typeof memory.search === 'function')
      ? memory.search(userPrompt, chatId, 5).map(x => x.record)
      : [];

    const memBlock = relevant.length
      ? `\n\n[Память по этому чату]\n${relevant.map(m => `- (${m.type}) ${m.text}`).join('\n')}`
      : '';

    const systemBlock = p.systemPrompt ? `${p.systemPrompt}${memBlock}` : memBlock.trim();

    const finalPrompt = [
      systemBlock ? `Системная инструкция: ${systemBlock}` : '',
      `Пользователь: ${String(userPrompt || '').trim()}`
    ].filter(Boolean).join('\n\n');

    return {
      persona: p,
      prompt: finalPrompt,
      memoryContext: relevant,
      params: {
        temperature: p.params.temperature,
        topP: p.params.topP,
        topK: p.params.topK,
        maxTokens: Math.min(512, p.params.contextLength),
        repeatPenalty: p.params.repeatPenalty
      }
    };
  },

  // ---- коллайдер ----
  colliderIds() {
    return COLLIDER_ORDER.filter(id => STATE.list.some(p => p.id === id));
  },

  colliderPersonas() {
    return this.colliderIds().map(id => this.get(id));
  },

  /**
   * Запускает один «раунд» коллайдера.
   * Каждая личность получает контекст: исходный запрос + все предыдущие реплики этого раунда.
   *
   * @param {string} topic  исходный запрос пользователя
   * @param {Object} opts { onStart(persona), onReply(persona, result), shouldStop() }
   * @param {Function} generateFn  функция генерации из engine (чтобы не тянуть engine сюда)
   * @returns {Promise<Array<{persona, result}>>}
   */
  async runCollider(topic, opts, generateFn) {
    const list = this.colliderPersonas();
    const results = [];
    const transcript = [];

    for (const p of list) {
      if (opts && typeof opts.shouldStop === 'function' && opts.shouldStop()) break;

      if (opts && typeof opts.onStart === 'function') {
        opts.onStart(p);
      }

      const contextBlock = transcript.length
        ? `\n\n[Что уже сказали другие]\n${transcript.map(r => `${r.name}: ${r.text}`).join('\n')}`
        : '';

      const userPrompt = `Общий вопрос: ${topic}${contextBlock}\n\nОтветь как ${p.name} (${p.role}). Кратко, по существу, не дублируй уже сказанное.`;

      let result;
      try {
        const built = this.buildPrompt(p.id, userPrompt, 'group');
        result = await generateFn(built.prompt, built.params);
      } catch (err) {
        result = { text: `Ошибка генерации: ${err.message}`, tokS: 0, tokens: 0, mode: '—' };
      }

      const entry = { persona: p, result };
      results.push(entry);
      transcript.push({ name: p.name, text: result.text || '' });

      if (opts && typeof opts.onReply === 'function') {
        opts.onReply(p, result);
      }
    }

    return results;
  },

  // ---- статус ----
  stats() {
    return {
      total: STATE.list.length,
      builtin: STATE.list.filter(p => p.builtin).length,
      custom: STATE.list.filter(p => !p.builtin).length,
      presets: this.listPresets().length
    };
  },

  // ---- подписка ----
  on(event, cb) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(cb);
    return () => this.off(event, cb);
  },

  off(event, cb) {
    const set = listeners.get(event);
    if (set) set.delete(cb);
  }
};

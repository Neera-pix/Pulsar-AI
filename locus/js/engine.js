// =====================================================
// LOCUS — Engine
// Управление инференсом. Абстрагирует backend (wllama/WebLLM).
// Пока что — симуляция генерации с правильной скоростью.
// Позже внутренности заменяются на реальный wllama без изменения API.
// =====================================================

// ---------- Каталог известных моделей ----------
export const MODEL_CATALOG = [
  {
    id: 'smollm2-135m',
    name: 'SmolLM2 135M',
    quant: 'Q4',
    sizeMB: 105,
    ctxMax: 2048,
    role: 'router',
    description: 'Быстрый классификатор запросов',
    recommended: 'cpu'
  },
  {
    id: 'qwen25-1.5b',
    name: 'Qwen 2.5 1.5B',
    quant: 'Q4_K_M',
    sizeMB: 1100,
    ctxMax: 8192,
    role: 'general',
    description: 'Баланс скорости и качества',
    recommended: 'gpu'
  },
  {
    id: 'qwen25-3b',
    name: 'Qwen 2.5 3B',
    quant: 'Q4_K_M',
    sizeMB: 1900,
    ctxMax: 8192,
    role: 'analyst',
    description: 'Глубокий анализ, работа с документами',
    recommended: 'gpu'
  },
  {
    id: 'gemma3n-4b',
    name: 'Gemma 3n 4B',
    quant: 'Q4',
    sizeMB: 2500,
    ctxMax: 8192,
    role: 'coder',
    description: 'Код, схемы, ревью',
    recommended: 'gpu'
  },
  {
    id: 'phi35-mini',
    name: 'Phi-3.5 mini',
    quant: 'Q4',
    sizeMB: 2100,
    ctxMax: 4096,
    role: 'critic',
    description: 'Критик, ищет слабые места',
    recommended: 'gpu'
  }
];

// ---------- Состояние ----------
const STATE = {
  mode: 'gpu',              // 'gpu' | 'cpu'
  contextLength: 4096,      // токенов
  webgpuAvailable: false,
  vramEstimateMB: 0,
  installedModels: new Set([
    'smollm2-135m',
    'qwen25-1.5b',
    'qwen25-3b'
  ]),
  loadedModelId: null,
  loading: false,
  generating: false,
  lastMetrics: null,
  totalTokensGenerated: 0
};

// ---------- События (простая шина) ----------
const listeners = new Map();

function emit(event, data) {
  const set = listeners.get(event);
  if (!set) return;
  for (const cb of set) {
    try { cb(data); } catch (err) { console.error('engine: listener error', err); }
  }
}

// ---------- Утилиты ----------
function now() { return performance.now(); }

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

function estimateSpeed() {
  // Эмпирическая модель: GPU в разы быстрее, контекст влияет на CPU заметно
  if (STATE.mode === 'gpu') {
    const base = 30;
    const ctxPenalty = STATE.contextLength > 8192 ? 3 : STATE.contextLength > 4096 ? 1.5 : 0;
    return clamp(base - ctxPenalty + (Math.random() * 6 - 3), 18, 42);
  } else {
    const base = 10;
    const ctxPenalty = STATE.contextLength > 8192 ? 3 : STATE.contextLength > 4096 ? 1.5 : 0;
    return clamp(base - ctxPenalty + (Math.random() * 3 - 1.5), 3, 14);
  }
}

function fakeTokenize(text) {
  // Простая имитация: разбиение по словам + пунктуация
  const tokens = [];
  const re = /\S+\s*/g;
  let m;
  while ((m = re.exec(text)) !== null) tokens.push(m[0]);
  if (tokens.length === 0) tokens.push(text);
  return tokens;
}

function fakeDetokenize(tokens) {
  return tokens.join('');
}

// ---------- Публичный API ----------
export const engine = {
  // ---- обнаружение возможностей ----
  async detect() {
    let webgpu = false;
    let vramMB = 0;

    if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
      try {
        const adapter = await navigator.gpu.requestAdapter();
        if (adapter) {
          webgpu = true;
          // Оценка VRAM: пытаемся взять из adapter.info (Chrome 122+)
          if (adapter.info && adapter.info.memoryHeaps && adapter.info.memoryHeaps[0]) {
            vramMB = Math.round(adapter.info.memoryHeaps[0].size / (1024 * 1024));
          }
          // Fallback-оценка для мобильных Adreno/Mali
          if (!vramMB) {
            const limits = adapter.limits;
            if (limits && limits.maxBufferSize) {
              vramMB = Math.round(limits.maxBufferSize / (1024 * 1024) / 2);
            } else {
              vramMB = 2048;
            }
          }
        }
      } catch (err) {
        webgpu = false;
      }
    }

    STATE.webgpuAvailable = webgpu;
    STATE.vramEstimateMB = vramMB;
    emit('capabilities', { webgpu, vramMB });
    return { webgpu, vramMB };
  },

  // ---- режим инференса ----
  getMode() { return STATE.mode; },

  setMode(mode) {
    if (mode !== 'gpu' && mode !== 'cpu') return;
    if (mode === 'gpu' && !STATE.webgpuAvailable) {
      // Не блокируем — просто предупреждаем, пусть UI решает
      emit('warn', { message: 'WebGPU недоступен, будет использован CPU' });
    }
    STATE.mode = mode;
    emit('mode', { mode });
    emit('status', this.getStatus());
  },

  // ---- длина контекста ----
  getContext() { return STATE.contextLength; },

  setContext(tokens) {
    const t = clamp(Math.round(tokens), 512, 32768);
    STATE.contextLength = t;
    emit('context', { contextLength: t });
    emit('status', this.getStatus());
  },

  // ---- каталог моделей ----
  listCatalog() { return MODEL_CATALOG.slice(); },

  listInstalled() {
    return MODEL_CATALOG.filter(m => STATE.installedModels.has(m.id));
  },

  getModel(id) {
    return MODEL_CATALOG.find(m => m.id === id) || null;
  },

  isInstalled(id) { return STATE.installedModels.has(id); },

  installModel(id) {
    if (!this.getModel(id)) return false;
    STATE.installedModels.add(id);
    emit('models', { installed: Array.from(STATE.installedModels) });
    return true;
  },

  uninstallModel(id) {
    if (STATE.loadedModelId === id) this.unload();
    STATE.installedModels.delete(id);
    emit('models', { installed: Array.from(STATE.installedModels) });
  },

  // ---- загрузка/выгрузка модели ----
  getLoadedModel() {
    return STATE.loadedModelId ? this.getModel(STATE.loadedModelId) : null;
  },

  async loadModel(id) {
    if (STATE.loading) throw new Error('Уже загружается другая модель');
    const model = this.getModel(id);
    if (!model) throw new Error('Модель не найдена в каталоге');
    if (!STATE.installedModels.has(id)) throw new Error('Модель не установлена');

    // Проверка бюджета VRAM/контекста
    const ctx = STATE.contextLength;
    if (ctx > model.ctxMax) {
      emit('warn', { message: `Модель поддерживает только ${model.ctxMax} токенов контекста. Уменьшите настройку.` });
      STATE.contextLength = model.ctxMax;
      emit('context', { contextLength: STATE.contextLength });
    }

    if (STATE.mode === 'gpu' && STATE.vramEstimateMB > 0) {
      const need = model.sizeMB + Math.round(ctx * 0.25); // веса + KV-cache
      if (need > STATE.vramEstimateMB * 0.95) {
        emit('warn', { message: `Возможен OOM: модели нужно ~${need} МБ, доступно ~${STATE.vramEstimateMB} МБ. Рекомендуется CPU или меньший контекст.` });
      }
    }

    STATE.loading = true;
    emit('loading', { modelId: id, progress: 0 });

    // Симуляция загрузки: 800–1600 мс
    const steps = 20;
    const delay = 60 + Math.random() * 40;
    for (let i = 1; i <= steps; i++) {
      await new Promise(r => setTimeout(r, delay));
      emit('loading', { modelId: id, progress: i / steps });
    }

    STATE.loadedModelId = id;
    STATE.loading = false;
    emit('loaded', { modelId: id, model });
    emit('status', this.getStatus());
    return model;
  },

  unload() {
    const id = STATE.loadedModelId;
    STATE.loadedModelId = null;
    if (id) emit('unloaded', { modelId: id });
    emit('status', this.getStatus());
  },

  // ---- генерация ----
  /**
   * @param {string} prompt
   * @param {Object} params { temperature, topP, topK, maxTokens, repeatPenalty, systemPrompt, memoryContext }
   * @param {(chunk: string) => void} onToken  вызывается для каждого токена (стриминг)
   * @returns {Promise<{ text, tokens, tokS, duration, mode, contextLength }>}
   */
  async generate(prompt, params = {}, onToken = null) {
    if (STATE.generating) throw new Error('Уже идёт генерация');
    if (!STATE.loadedModelId) {
      // Автозагрузка первой доступной установленной
      const first = this.listInstalled()[0];
      if (!first) throw new Error('Нет установленных моделей');
      await this.loadModel(first.id);
    }

    STATE.generating = true;
    const model = this.getLoadedModel();
    const mode = STATE.mode;
    const ctx = STATE.contextLength;

    const maxTokens = clamp(params.maxTokens || 512, 32, ctx);
    const temperature = params.temperature != null ? params.temperature : 0.7;
    const topP = params.topP != null ? params.topP : 0.9;
    const topK = params.topK != null ? params.topK : 40;
    const repeatPenalty = params.repeatPenalty != null ? params.repeatPenalty : 1.1;

    emit('generate:start', { prompt, params: { temperature, topP, topK, maxTokens, repeatPenalty }, mode, contextLength: ctx });

    // Симуляция ответа — генерируем осмысленный текст-заглушку
    const reply = buildFakeReply(prompt, model, { mode, ctx, temperature, memoryContext: params.memoryContext });
    const tokens = fakeTokenize(reply);

    // Ограничиваем длину ответа
    while (tokens.length > maxTokens) tokens.pop();

    const speed = estimateSpeed(); // tok/s
    const tokenDelay = 1000 / speed; // мс на токен

    const startTime = now();
    let generatedText = '';

    for (let i = 0; i < tokens.length; i++) {
      if (!STATE.generating) break; // отмена
      await new Promise(r => setTimeout(r, tokenDelay + (Math.random() * 6 - 3)));
      generatedText += tokens[i];
      if (typeof onToken === 'function') {
        try { onToken(tokens[i], generatedText); } catch (_) {}
      }
      // Периодически шлём метрику
      if (i % 5 === 0 || i === tokens.length - 1) {
        const elapsed = (now() - startTime) / 1000;
        const liveTokS = elapsed > 0 ? (i + 1) / elapsed : 0;
        emit('generate:token', {
          index: i,
          total: tokens.length,
          text: generatedText,
          liveTokS: +liveTokS.toFixed(1)
        });
      }
    }

    const duration = (now() - startTime) / 1000;
    const finalTokS = duration > 0 ? tokens.length / duration : 0;

    const result = {
      text: generatedText,
      tokens: tokens.length,
      tokS: +finalTokS.toFixed(1),
      duration: +duration.toFixed(2),
      mode,
      contextLength: ctx,
      modelId: STATE.loadedModelId,
      modelName: model ? model.name : '—'
    };

    STATE.totalTokensGenerated += tokens.length;
    STATE.lastMetrics = result;
    STATE.generating = false;

    emit('generate:end', result);
    return result;
  },

  cancelGeneration() {
    if (STATE.generating) {
      STATE.generating = false;
      emit('generate:cancel', {});
    }
  },

  // ---- статус ----
  getStatus() {
    const model = this.getLoadedModel();
    const speed = model ? Math.round(estimateSpeed()) : 0;
    return {
      mode: STATE.mode,
      contextLength: STATE.contextLength,
      webgpu: STATE.webgpuAvailable,
      vramMB: STATE.vramEstimateMB,
      loadedModel: model ? { id: model.id, name: model.name, quant: model.quant } : null,
      estimatedSpeed: speed,
      installedCount: STATE.installedModels.size,
      totalTokensGenerated: STATE.totalTokensGenerated
    };
  },

  // ---- подписка на события ----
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

// ---------- Внутренняя логика фейкового ответа ----------
function buildFakeReply(prompt, model, { mode, ctx, temperature, memoryContext }) {
  const modelName = model ? model.name : 'локальная модель';
  const shortPrompt = (prompt || '').trim().slice(0, 80).replace(/\n/g, ' ');
  const memNote = memoryContext && memoryContext.length
    ? ` Учтено фактов из памяти: ${memoryContext.length}.`
    : '';
  const modeNote = mode === 'gpu' ? 'Расчёт на GPU (WebGPU).' : 'Расчёт на CPU (WASM).';
  const tempNote = temperature > 1.0 ? 'Режим творческий.' : temperature < 0.3 ? 'Режим точный.' : 'Сбалансированный режим.';

  const variants = [
    `По запросу «${shortPrompt}» — вот краткий разбор. ${modeNote} ${tempNote}${memNote} Контекст ограничен ${ctx} токенами, поэтому длинные документы будут обрезаны. Модель ${modelName} справляется с анализом, но для сложных задач лучше переключиться на модель большего размера.`,
    `Принял запрос. Использую ${modelName}. ${modeNote}${memNote} ${tempNote} Если нужно — могу выделить ключевые пункты, сравнить с предыдущими ответами или предложить план действий. Уточните, что важнее.`,
    `Разбираю. ${modeNote}${memNote} Основное: запрос понятен, но для полного ответа стоит учесть контекст диалога и память. ${tempNote} Рекомендую уточнить детали, если нужен более точный результат.`,
    `Кратко по сути: ${shortPrompt}. ${modeNote}${memNote} Модель ${modelName} с этим справится. ${tempNote} Готов развернуть любой из пунктов подробнее.`
  ];

  // Детерминированный выбор по промпту, чтобы один и тот же запрос давал похожий ответ
  let hash = 0;
  for (let i = 0; i < shortPrompt.length; i++) {
    hash = ((hash << 5) - hash + shortPrompt.charCodeAt(i)) | 0;
  }
  const idx = Math.abs(hash) % variants.length;
  return variants[idx];
}

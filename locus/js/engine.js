// =====================================================
// PULSAR AI — Engine (Реальный инференс через wllama)
// =====================================================

export const MODEL_CATALOG = []; // Убрали фейковый каталог, теперь грузим свои файлы

const STATE = {
  mode: 'gpu', 
  contextLength: 4096,
  loadedModelName: null,
  loading: false,
  generating: false,
  wllama: null,
  vramEstimateMB: 0
};

const listeners = new Map();
function emit(event, data) {
  const set = listeners.get(event);
  if (set) for (const cb of set) cb(data);
}

export const engine = {
  async detect() {
    let webgpu = false;
    if (navigator.gpu) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        webgpu = true;
        if (adapter.info) STATE.vramEstimateMB = Math.round(adapter.info.memoryHeaps[0].size / 1048576);
      }
    }
    return { webgpu, vramMB: STATE.vramEstimateMB };
  },

  setMode(mode) { STATE.mode = mode; emit('status', this.getStatus()); },
  getMode() { return STATE.mode; },
  setContext(tokens) { STATE.contextLength = Math.max(512, Math.min(8192, tokens)); emit('status', this.getStatus()); },
  getContext() { return STATE.contextLength; },

  // Загрузка реального GGUF файла
  async loadModel(file) {
    if (STATE.loading) throw new Error('Модель уже загружается');
    STATE.loading = true;
    emit('loading', { progress: 0 });

    try {
      // Загрузка реального GGUF файла
async loadModel(file) {
  if (STATE.loading) throw new Error('Модель уже загружается');
  STATE.loading = true;
  emit('loading', { progress: 0 });

  try {
    // Скачиваем движок wllama только сейчас, когда модель реально нужна
    toast('Скачивание движка (около 5 МБ)...'); // можно добавить для наглядности
    const module = await import('https://esm.sh/@wllama/wllama@2.0.0');
    const Wllama = module.Wllama;

    // Инициализация движка
    const wllama = new Wllama({
      'default': 'https://unpkg.com/@wllama/wllama@2.0.0/src/single-thread/wllama.wasm'
    });

    // Загружаем именно ваш файл с телефона
    // ... дальше идет ваш код ...
      // Инициализация движка (WASM файлы подтянутся автоматически с CDN)
      const wllama = new Wllama({
        'default': 'https://unpkg.com/@wllama/wllama@2.0.0/src/single-thread/wllama.wasm'
      });

      // Загружаем именно ваш файл с телефона
      await wllama.loadModel([file], {
        n_ctx: STATE.contextLength,
        n_gpu_layers: STATE.mode === 'gpu' ? 99 : 0, // 99 = все слои на GPU
        progressCallback: ({ loaded, total }) => {
          emit('loading', { progress: loaded / total });
        }
      });

      STATE.wllama = wllama;
      STATE.loadedModelName = file.name;
      STATE.loading = false;
      emit('loaded', { name: file.name });
      emit('status', this.getStatus());
      return true;
    } catch (err) {
      STATE.loading = false;
      throw err;
    }
  },

  // Реальная генерация текста
  async generate(prompt, params = {}, onToken = null) {
    if (!STATE.wllama) throw new Error('Сначала загрузите модель!');
    STATE.generating = true;
    
    try {
      const startTime = performance.now();
      let tokenCount = 0;
      
      const stream = await STATE.wllama.createCompletion(prompt, {
        nPredict: params.maxTokens || 512,
        sampling: {
          temp: params.temperature || 0.7,
          top_k: params.topK || 40,
          top_p: params.topP || 0.9,
          penalty_repeat: params.repeatPenalty || 1.1
        },
        onNewToken: (token, piece, currentText) => {
          tokenCount++;
          if (onToken) onToken(piece, currentText);
          if (tokenCount % 5 === 0) {
            const elapsed = (performance.now() - startTime) / 1000;
            emit('generate:token', { text: currentText, liveTokS: (tokenCount / elapsed).toFixed(1) });
          }
        }
      });

      const duration = (performance.now() - startTime) / 1000;
      const tokS = (tokenCount / duration).toFixed(1);
      
      STATE.generating = false;
      const result = {
        text: stream,
        tokens: tokenCount,
        tokS: Number(tokS),
        mode: STATE.mode,
        contextLength: STATE.contextLength,
        modelName: STATE.loadedModelName
      };
      emit('generate:end', result);
      return result;
    } catch (err) {
      STATE.generating = false;
      throw err;
    }
  },

  cancelGeneration() {
    if (STATE.wllama && STATE.generating) {
      STATE.wllama.exitCompletion();
      STATE.generating = false;
    }
  },

  getStatus() {
    return {
      mode: STATE.mode,
      contextLength: STATE.contextLength,
      loadedModel: STATE.loadedModelName ? { name: STATE.loadedModelName } : null,
      webgpu: STATE.vramEstimateMB > 0
    };
  },

  on(event, cb) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(cb);
  }
};

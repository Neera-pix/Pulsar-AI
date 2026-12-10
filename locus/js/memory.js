// =====================================================
// LOCUS — Memory
// Память (RAG), история событий, документы, IndexedDB.
// Экспорт: memory (объект с методами) + MEMORY_TYPES, HISTORY_TYPES
// =====================================================

// ---------- Константы ----------
export const MEMORY_TYPES = {
  fact:       { id: 'fact',       label: 'Факт',         color: 'cyan' },
  preference: { id: 'preference', label: 'Предпочтение', color: 'amber' },
  context:    { id: 'context',    label: 'Контекст',     color: 'violet' }
};

export const MEMORY_SCOPES = {
  all:   { id: 'all',   label: 'Все чаты' },
  chats: { id: 'chats', label: 'По чатам' }
};

export const HISTORY_TYPES = {
  chat:        { id: 'chat',        icon: '💬', label: 'Чат' },
  memory:      { id: 'memory',      icon: '🧠', label: 'Память' },
  personality: { id: 'personality', icon: '🤖', label: 'Личность' },
  group:       { id: 'group',       icon: '⚡', label: 'Коллайдер' },
  system:      { id: 'system',      icon: '⚙',  label: 'Система' }
};

const DB_NAME = 'locus';
const DB_VERSION = 1;
const STORE_MEMORY = 'memory';
const STORE_HISTORY = 'history';
const STORE_DOCS = 'documents';
const MAX_HISTORY = 2000;

// ---------- Утилиты ----------
function nowISO() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function deepClone(obj) {
  if (obj == null) return obj;
  if (Array.isArray(obj)) return obj.map(deepClone);
  if (typeof obj === 'object') {
    const out = {};
    for (const k in obj) out[k] = deepClone(obj[k]);
    return out;
  }
  return obj;
}

function normalizeText(s) {
  return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// ---------- IndexedDB обёртка ----------
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB недоступен'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_MEMORY)) {
        const store = db.createObjectStore(STORE_MEMORY, { keyPath: 'id' });
        store.createIndex('scope', 'scope', { unique: false });
        store.createIndex('type', 'type', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_HISTORY)) {
        const store = db.createObjectStore(STORE_HISTORY, { keyPath: 'id' });
        store.createIndex('type', 'type', { unique: false });
        store.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_DOCS)) {
        db.createObjectStore(STORE_DOCS, { keyPath: 'id' });
      }
    };
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function dbGetAll(storeName) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function dbPut(storeName, record) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.put(record);
    req.onsuccess = () => resolve(record);
    req.onerror = () => reject(req.error);
  });
}

async function dbDelete(storeName, id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function dbClear(storeName) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

// ---------- In-memory кэш ----------
const cache = {
  memory: [],
  history: [],
  ready: false
};

// ---------- События ----------
const listeners = new Map();
function emit(event, data) {
  const set = listeners.get(event);
  if (!set) return;
  for (const cb of set) {
    try { cb(data); } catch (err) { console.error('memory: listener error', err); }
  }
}

// =====================================================
// ПАМЯТЬ
// =====================================================
function makeMemoryRecord({ text, type, scope, chats }) {
  return {
    id: uid('mem'),
    text: String(text || '').trim(),
    type: MEMORY_TYPES[type] ? type : 'fact',
    scope: MEMORY_SCOPES[scope] ? scope : 'all',
    chats: scope === 'chats' ? Array.from(new Set((chats || []).map(String))) : [],
    date: nowISO(),
    updatedAt: nowISO()
  };
}

function memoryAppliesToChat(m, chatId) {
  if (!m) return false;
  if (m.scope === 'all') return true;
  return Array.isArray(m.chats) && m.chats.includes(String(chatId));
}

function sortByDateDesc(list) {
  return list.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

async function persistMemory(record) {
  await dbPut(STORE_MEMORY, record);
  const idx = cache.memory.findIndex(x => x.id === record.id);
  if (idx >= 0) cache.memory[idx] = record;
  else cache.memory.push(record);
}

async function deleteMemoryById(id) {
  await dbDelete(STORE_MEMORY, id);
  cache.memory = cache.memory.filter(m => m.id !== id);
}

// =====================================================
// ИСТОРИЯ
// =====================================================
function makeHistoryRecord({ type, title, preview, chatId, meta }) {
  return {
    id: uid('hist'),
    type: HISTORY_TYPES[type] ? type : 'system',
    title: String(title || '').trim(),
    preview: String(preview || '').trim(),
    chatId: chatId ? String(chatId) : null,
    meta: meta || null,
    date: nowISO()
  };
}

async function persistHistory(record) {
  await dbPut(STORE_HISTORY, record);
  cache.history.unshift(record);
  if (cache.history.length > MAX_HISTORY) {
    const excess = cache.history.splice(MAX_HISTORY);
    for (const r of excess) {
      try { await dbDelete(STORE_HISTORY, r.id); } catch (_) {}
    }
  }
}

// =====================================================
// ДОКУМЕНТЫ (парсинг)
// =====================================================
async function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

async function readFileAsArrayBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

function chunkText(text, { maxChars = 800, overlap = 100 } = {}) {
  const clean = String(text || '').replace(/\r\n/g, '\n').replace(/\u0000/g, '').trim();
  if (!clean) return [];
  const paragraphs = clean.split(/\n{2,}/);
  const chunks = [];
  let buf = '';
  for (const p of paragraphs) {
    if ((buf + '\n\n' + p).length <= maxChars) {
      buf = buf ? `${buf}\n\n${p}` : p;
    } else {
      if (buf) chunks.push(buf);
      if (p.length <= maxChars) {
        buf = p;
      } else {
        let start = 0;
        while (start < p.length) {
          const end = Math.min(p.length, start + maxChars);
          chunks.push(p.slice(start, end));
          start = end - overlap;
          if (start < 0) start = 0;
          if (end >= p.length) break;
        }
        buf = '';
      }
    }
  }
  if (buf) chunks.push(buf);
  return chunks.filter(c => c.trim().length > 0);
}

async function parsePDF(file) {
  // Ленивая загрузка pdf.js с CDN при первом вызове
  if (!window.pdfjsLib) {
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.0.379/build/pdf.min.mjs';
      s.type = 'module';
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Не удалось загрузить pdf.js'));
      document.head.appendChild(s);
      setTimeout(() => {
        if (window.pdfjsLib) resolve();
        else reject(new Error('pdf.js timeout'));
      }, 8000);
    });
  }
  const pdfjsLib = window.pdfjsLib;
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.0.379/build/pdf.worker.min.mjs';

  const buf = await readFileAsArrayBuffer(file);
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const parts = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const text = content.items.map(it => it.str).join(' ');
    parts.push(text);
  }
  return {
    text: parts.join('\n\n'),
    pages: pdf.numPages
  };
}

async function parseDOCX(file) {
  // Ленивая загрузка mammoth
  if (!window.mammoth) {
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js';
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Не удалось загрузить mammoth'));
      document.head.appendChild(s);
      setTimeout(() => {
        if (window.mammoth) resolve();
        else reject(new Error('mammoth timeout'));
      }, 8000);
    });
  }
  const buf = await readFileAsArrayBuffer(file);
  const result = await window.mammoth.extractRawText({ arrayBuffer: buf });
  return {
    text: result.value || '',
    warnings: result.messages || []
  };
}

async function parseTXT(file) {
  const text = await readFileAsText(file);
  return { text };
}

async function parseFile(file) {
  const name = (file.name || '').toLowerCase();
  const ext = name.split('.').pop();
  const size = file.size || 0;
  const maxSize = 40 * 1024 * 1024; // 40 МБ
  if (size > maxSize) throw new Error('Файл слишком большой (>40 МБ)');

  let parsed;
  let kind;
  try {
    if (ext === 'pdf' || file.type === 'application/pdf') {
      kind = 'pdf';
      parsed = await parsePDF(file);
    } else if (ext === 'docx' || file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      kind = 'docx';
      parsed = await parseDOCX(file);
    } else if (ext === 'txt' || ext === 'md' || ext === 'json' || ext === 'csv' || file.type.startsWith('text/')) {
      kind = 'txt';
      parsed = await parseTXT(file);
    } else {
      // Fallback: пробуем как текст
      kind = 'txt';
      parsed = await parseTXT(file);
    }
  } catch (err) {
    throw new Error(`Не удалось разобрать файл: ${err.message}`);
  }

  const chunks = chunkText(parsed.text || '');

  return {
    id: uid('doc'),
    name: file.name || 'document',
    kind,
    size,
    pages: parsed.pages || null,
    chunkCount: chunks.length,
    chunks,
    text: parsed.text || '',
    uploadedAt: nowISO()
  };
}

// =====================================================
// ПУБЛИЧНЫЙ API
// =====================================================
export const memory = {
  // ---- инициализация ----
  async init() {
    if (cache.ready) return;
    try {
      const [mem, hist] = await Promise.all([
        dbGetAll(STORE_MEMORY),
        dbGetAll(STORE_HISTORY)
      ]);
      cache.memory = mem || [];
      cache.history = (hist || []).sort((a, b) => String(b.date).localeCompare(String(a.date)));
      cache.ready = true;
    } catch (err) {
      console.warn('memory: IndexedDB недоступен, работаем в памяти', err);
      cache.ready = true;
    }
    emit('ready', { memoryCount: cache.memory.length, historyCount: cache.history.length });
  },

  // ---- CRUD памяти ----
  listMemory(filter = {}) {
    let list = cache.memory.slice();
    if (filter.scope) list = list.filter(m => m.scope === filter.scope);
    if (filter.type) list = list.filter(m => m.type === filter.type);
    if (filter.chatId) list = list.filter(m => memoryAppliesToChat(m, filter.chatId));
    return sortByDateDesc(list);
  },

  getMemory(id) {
    return cache.memory.find(m => m.id === id) || null;
  },

  async addMemory(input) {
    const rec = makeMemoryRecord(input);
    if (!rec.text) throw new Error('Пустой текст памяти');
    await persistMemory(rec);
    emit('memory:added', rec);
    emit('memory:changed', { action: 'add', record: rec });
    return rec;
  },

  async updateMemory(id, patch) {
    const cur = cache.memory.find(m => m.id === id);
    if (!cur) throw new Error('Память не найдена');
    const next = {
      ...cur,
      text: patch.text != null ? String(patch.text).trim() : cur.text,
      type: patch.type && MEMORY_TYPES[patch.type] ? patch.type : cur.type,
      scope: patch.scope && MEMORY_SCOPES[patch.scope] ? patch.scope : cur.scope,
      chats: patch.scope === 'chats'
        ? Array.from(new Set((patch.chats || cur.chats || []).map(String)))
        : (patch.scope === 'all' ? [] : cur.chats),
      updatedAt: nowISO()
    };
    await persistMemory(next);
    emit('memory:changed', { action: 'update', record: next });
    return next;
  },

  async removeMemory(id) {
    await deleteMemoryById(id);
    emit('memory:removed', { id });
    emit('memory:changed', { action: 'remove', id });
  },

  // ---- применимые к чату ----
  forChat(chatId) {
    return cache.memory.filter(m => memoryAppliesToChat(m, chatId));
  },

  // ---- поиск для RAG ----
  /**
   * Возвращает top-k применимых к чату записей, отсортированных по релевантности.
   * Релевантность — простая мера пересечения токенов (замена embeddings в MVP).
   */
  search(query, chatId, k = 5) {
    const q = normalizeText(query);
    if (!q) return [];
    const qTokens = new Set(q.split(/[^\p{L}\p{N}]+/u).filter(t => t.length > 2));

    const candidates = this.forChat(chatId).map(m => {
      const txt = normalizeText(m.text);
      const tokens = txt.split(/[^\p{L}\p{N}]+/u).filter(t => t.length > 2);
      let hits = 0;
      for (const t of tokens) if (qTokens.has(t)) hits++;
      const score = tokens.length ? hits / Math.sqrt(tokens.length) : 0;
      // лёгкий бонус по типу
      const typeBoost = m.type === 'fact' ? 0.1 : m.type === 'preference' ? 0.05 : 0;
      return { record: m, score: score + typeBoost };
    });

    return candidates
      .filter(c => c.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  },

  // ---- агрегаты ----
  stats() {
    const all = cache.memory.length;
    const allChats = cache.memory.filter(m => m.scope === 'all').length;
    const byChats = cache.memory.filter(m => m.scope === 'chats').length;
    const byType = { fact: 0, preference: 0, context: 0 };
    for (const m of cache.memory) byType[m.type] = (byType[m.type] || 0) + 1;
    return { total: all, allChats, byChats, byType };
  },

  // ---- документы ----
  async parseFile(file) {
    const doc = await parseFile(file);
    try { await dbPut(STORE_DOCS, doc); } catch (_) {}
    emit('doc:parsed', { id: doc.id, name: doc.name, chunks: doc.chunkCount });
    return doc;
  },

  async listDocuments() {
    try {
      return await dbGetAll(STORE_DOCS);
    } catch (_) {
      return [];
    }
  },

  async removeDocument(id) {
    try { await dbDelete(STORE_DOCS, id); } catch (_) {}
    emit('doc:removed', { id });
  },

  // ---- история ----
  listHistory(filter = {}) {
    let list = cache.history.slice();
    if (filter.type && filter.type !== 'all') {
      list = list.filter(h => h.type === filter.type);
    }
    if (filter.chatId) list = list.filter(h => h.chatId === filter.chatId);
    return list;
  },

  async logEvent(type, title, preview = '', chatId = null, meta = null) {
    const rec = makeHistoryRecord({ type, title, preview, chatId, meta });
    try {
      await persistHistory(rec);
    } catch (_) {}
    emit('history:added', rec);
    return rec;
  },

  async clearHistory() {
    cache.history = [];
    try { await dbClear(STORE_HISTORY); } catch (_) {}
    emit('history:cleared', {});
  },

  // ---- экспорт ----
  exportJSONL() {
    const lines = [];
    for (const h of cache.history) {
      lines.push(JSON.stringify({
        kind: 'history',
        ...h
      }));
    }
    for (const m of cache.memory) {
      lines.push(JSON.stringify({
        kind: 'memory',
        ...m
      }));
    }
    return lines.join('\n');
  },

  exportJSON() {
    return JSON.stringify({
      version: 1,
      exportedAt: nowISO(),
      memory: deepClone(cache.memory),
      history: deepClone(cache.history)
    }, null, 2);
  },

  async importJSON(json) {
    let data;
    try { data = JSON.parse(json); } catch { throw new Error('Некорректный JSON'); }
    if (!data || typeof data !== 'object') throw new Error('Пустой JSON');
    if (Array.isArray(data.memory)) {
      for (const m of data.memory) {
        if (!m || !m.text) continue;
        const rec = makeMemoryRecord(m);
        rec.id = m.id || rec.id;
        rec.date = m.date || rec.date;
        rec.updatedAt = m.updatedAt || rec.updatedAt;
        await persistMemory(rec);
      }
    }
    if (Array.isArray(data.history)) {
      for (const h of data.history) {
        if (!h || !h.title) continue;
        const rec = makeHistoryRecord(h);
        rec.id = h.id || rec.id;
        rec.date = h.date || rec.date;
        try { await persistHistory(rec); } catch (_) {}
      }
    }
    emit('memory:changed', { action: 'import' });
    emit('history:cleared', {});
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

// =====================================================
// Pulsar AI — Service Worker
// Кэширует app shell, не кэширует модели и большие файлы.
// =====================================================

const CACHE_VERSION = 'pulsar-ai-v1';
const APP_SHELL = [
  './',
  './index.html',
  './css/style.css',
  './js/pulsar.js',
  './js/engine.js',
  './js/memory.js',
  './js/personas.js',
  './js/shell.js',
  './manifest.json',
  './assets/icons/favicon.svg'
];

const MODEL_EXT = /\.(gguf|bin|safetensors|onnx|pt)$/i;
const BYPASS_HOSTS = [
  'cdn.jsdelivr.net',
  'huggingface.co',
  'unpkg.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => {
      return cache.addAll(APP_SHELL).catch((err) => {
        console.warn('SW: some shell files failed to cache', err);
      });
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Пропускаем запросы к CDN и моделям
  if (BYPASS_HOSTS.some((h) => url.hostname.endsWith(h))) return;
  if (MODEL_EXT.test(url.pathname)) return;
  if (url.origin !== self.location.origin) return;

  // Cache-first с network-fallback и офлайн-ответом
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;

      return fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => {
        // Офлайн fallback
        if (req.mode === 'navigate') {
          return caches.match('./index.html');
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      });
    })
  );
});

// Сообщения от клиента
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

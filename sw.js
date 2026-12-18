const CACHE_NAME = 'miniphone-v1-shell-2026';

const STATIC_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/tokens.css',
  './css/themes.css',
  './css/base.css',
  './css/pages.css',
  './js/app.js',
  './js/db.js',
  './js/api.js',
  './js/prompt.js',
  './js/parser.js',
  './js/components/modal.js',
  './js/components/toast.js',
  './js/pages/home.js',
  './js/pages/chat-list.js',
  './js/pages/chat-online.js',
  './js/pages/chat-offline.js',
  './js/pages/characters.js',
  './js/pages/presets.js',
  './js/pages/worldbooks.js',
  './js/pages/theme-editor.js',
  './js/pages/settings.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        STATIC_SHELL.map((url) => cache.add(url).catch(() => null))
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return null;
        })
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // 绝不拦截非 GET 请求或跨域 API / 反代接口
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 仅对同源静态文件采用网络优先、离线回退缓存策略
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const cloned = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, cloned));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});

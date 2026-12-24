const CACHE_NAME = 'libertas-jyotish-v162';
// vercel.json の cleanUrls: true に合わせ、リダイレクトされない実体パスを指定する
const ASSETS_TO_CACHE = [
  '/ja',
  '/ja/mypage',
  '/ja/result',
  '/ja/legal',
  '/css/site-menu.css',
  '/css/parchment.css',
  '/css/rtl.css',
  '/js/site-menu.js',
  '/js/analytics.js',
  '/js/today-sky.js',
  '/css/today-sky.css',
  '/css/tools.css',
  '/js/tools.js',
  '/manifest.json',
  '/img/bg-jyotish.jpg',
  '/img/libertas-logo.png',
  '/img/icons/icon-192.png',
  '/img/mandala-zodiac.png',
  '/img/mandala-moon-sun.png',
  '/img/celestial-planets.png',
  '/img/elephant-lotus.png',
  '/img/mandala-wheel.png'
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    // 個別に追加し、1 件でも失敗したら install ごと失敗する addAll の挙動を回避する
    caches.open(CACHE_NAME).then((cache) => Promise.all(
      ASSETS_TO_CACHE.map((url) => cache.add(url).catch((err) => {
        console.warn('[Service Worker] Failed to cache', url, err);
      }))
    ))
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keyList) => {
      return Promise.all(
        keyList.map((key) => {
          if (key !== CACHE_NAME) {
            console.log('[Service Worker] Removing old cache', key);
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

const STATIC_ASSET_PREFIXES = ['/css/', '/js/', '/img/', '/data/'];

function isStaticAsset(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname === '/manifest.json') return true;
  return STATIC_ASSET_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
}

self.addEventListener('fetch', (e) => {
  const userAgent = e.request.headers.get('User-Agent') || '';
  if (e.request.method !== 'GET' || userAgent.includes('Googlebot')) {
    return;
  }
  const url = new URL(e.request.url);
  // API 応答はキャッシュせず直接ネットワークへ通す
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) {
    return;
  }
  // CSS / JS / 画像 / 静的データ は Stale-While-Revalidate（即時表示しつつ裏で更新）
  if (isStaticAsset(url)) {
    e.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(e.request).then((cached) => {
          const networkPromise = fetch(e.request)
            .then((networkResponse) => {
              if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
                cache.put(e.request, networkResponse.clone());
              }
              return networkResponse;
            })
            .catch(() => cached);
          if (cached) {
            e.waitUntil(networkPromise);
            return cached;
          }
          return networkPromise;
        })
      )
    );
    return;
  }
  // HTML 等は Network-First（オンライン時は常に最新を表示、オフライン時のみキャッシュ）
  e.respondWith(
    fetch(e.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(e.request, responseToCache);
          });
        }
        return networkResponse;
      })
      .catch(() => {
        return caches.match(e.request);
      })
  );
});

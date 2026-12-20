// Service Worker（NFR-02 オフライン、FR-21 更新）。install で全ファイルを precache、fetch は cache-first、
// activate で旧版キャッシュを削除。外部オリジンには触れない。
// 更新手順: ファイルを変えたら CACHE_VERSION を上げる → 新SWは skipWaiting で即有効、次の起動から新版になる。
const CACHE_VERSION = 'v2';
const CACHE_PREFIX = 'daily-quest-';
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

// precache 一覧。app/ の実ファイル（sw.js・tests/・tools/ を除く）と一致させる（tests/files.mjs が照合）
const PRECACHE = [
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'js/main.js',
  'js/ui.js',
  'js/logic.js',
  'js/quests.js',
  'js/rng.js',
  'js/store.js',
  'js/exporter.js',
  'img/boss-dragon.svg',
  'img/boss-volcano.svg',
  'img/fit-dawn.svg',
  'img/fit-forest.svg',
  'img/fit-sea.svg',
  'img/hom-cottage.svg',
  'img/hom-hills.svg',
  'img/hom-village.svg',
  'img/rare-aurora.svg',
  'img/rare-nebula.svg',
  'img/stu-milkyway.svg',
  'img/stu-stars.svg',
  'img/stu-tower.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE.map((p) => new Request(p, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const shell = await cache.match('index.html');
      if (shell) return shell;
    }
    try { return await fetch(req); } catch (e) { return Response.error(); }
  })());
});

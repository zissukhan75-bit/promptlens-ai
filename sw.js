const CACHE_NAME = 'promptlens-v5';
const SHARE_CACHE = 'promptlens-shared-video-v1';
const APP_SHELL = [
  './',
  './index.html',
  './styles.css?v=5',
  './manifest.webmanifest',
  './js/app.js?v=5',
  './js/gemini.js?v=5',
  './js/metadata.js?v=5',
  './js/presets.js?v=5',
  './js/storage.js?v=5',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== SHARE_CACHE)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Handle Android Web Share Target POST (user shared a video from Gallery/Instagram/Files)
  if (event.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const videoFile = formData.get('video');
          const sharedUrl = formData.get('url') || formData.get('text') || '';

          const scopeUrl = self.registration.scope;
          if (videoFile && typeof videoFile !== 'string') {
            const cache = await caches.open(SHARE_CACHE);
            const headers = new Headers({
              'Content-Type': videoFile.type || 'video/mp4',
              'X-File-Name': encodeURIComponent(videoFile.name || 'shared-video.mp4'),
            });
            await cache.put(new URL('__shared_video__', scopeUrl).href, new Response(videoFile, { headers }));
            return Response.redirect(new URL('index.html?shared=video', scopeUrl).href, 303);
          }

          if (sharedUrl) {
            return Response.redirect(
              new URL(`index.html?shared_url=${encodeURIComponent(sharedUrl)}`, scopeUrl).href,
              303
            );
          }
        } catch (err) {
          console.error('Share target error:', err);
        }
        return Response.redirect(new URL('index.html', self.registration.scope).href, 303);
      })()
    );
    return;
  }

  // Serve cached shared video back to the app once
  if (event.request.method === 'GET' && url.pathname.endsWith('/__shared_video__')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHARE_CACHE);
        const key = new URL('__shared_video__', self.registration.scope).href;
        const match = await cache.match(key);
        if (match) {
          await cache.delete(key);
          return match;
        }
        return new Response('Not found', { status: 404 });
      })()
    );
    return;
  }

  // Never cache external API calls (Gemini API)
  if (url.origin !== self.location.origin) {
    return;
  }

  // Network-first (bypass stale HTTP cache) for app files, fallback to cache for offline support
  event.respondWith(
    fetch(event.request, { cache: 'no-cache' })
      .then((res) => {
        if (res && res.status === 200 && event.request.method === 'GET') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});

// Habb service worker: appka se otevře i bez sítě, data drží sama aplikace (localStorage + fronta změn).
const VERSION = 'habb-v1';
const SHELL = ['/', '/offline.html', '/manifest.json', '/icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(SHELL);
    // Předstáhnout i JS/CSS, na které úvodní stránka odkazuje – offline tak funguje hned po první návštěvě.
    const html = await (await cache.match('/')).text();
    const assets = [...new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g) ?? [])];
    await Promise.all(assets.map((a) => cache.add(a).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  if (e.request.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(VERSION);
      try {
        const res = await fetch(e.request);
        if (res.ok && url.pathname === '/') e.waitUntil(cache.put('/', res.clone()));
        return res;
      } catch {
        return (url.pathname === '/' && (await cache.match('/'))) || (await cache.match('/offline.html'));
      }
    })());
    return;
  }
  // Soubory s otiskem v názvu se nikdy nemění → nejdřív mezipaměť.
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || url.pathname === '/manifest.json') {
    e.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const hit = await cache.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) e.waitUntil(cache.put(e.request, res.clone()));
      return res;
    })());
  }
});

self.addEventListener('push', (e) => {
  const d = e.data?.json() ?? {};
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // iOS vyžaduje notifikaci pro každý push; je-li appka otevřená, aspoň nezvoní.
    const visible = open.some((c) => c.visibilityState === 'visible');
    await self.registration.showNotification(d.title ?? 'Habb', {
      body: d.body ?? '', tag: d.tag ?? 'chat', renotify: !visible, silent: visible,
      icon: '/icons/icon-192.png', badge: '/icons/badge.png', data: { url: d.url ?? '/' },
    });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const [win] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (win) { win.postMessage({ open: e.notification.data.url }); return win.focus(); }
    return self.clients.openWindow(e.notification.data.url);
  })());
});

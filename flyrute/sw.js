/* Flyrute – offline. Filerne gemmes i IndexedDB og ikke i Cache Storage,
 * fordi sitets egen /sw.js sletter alle andre caches, når den aktiveres.
 * Ret V, når appen ændres, så telefonerne henter den nye udgave. */
const V = 'flyrute-10';
const FILER = ['index.html', 'manifest.webmanifest', 'ikon.png', 'ikon-192.png'];
const db = () => new Promise((ok, nej) => {
  const r = indexedDB.open('flyrute-filer', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('f');
  r.onsuccess = () => ok(r.result); r.onerror = () => nej(r.error);
});
async function gem(filer) {
  const d = await db();
  await new Promise((ok, nej) => {
    const t = d.transaction('f', 'readwrite');
    for (const [n, b] of filer) t.objectStore('f').put(b, n);
    t.oncomplete = ok; t.onerror = t.onabort = () => nej(t.error);
  });
  d.close();
}
async function hent(n) {
  const d = await db();
  const b = await new Promise((ok, nej) => {
    const r = d.transaction('f').objectStore('f').get(n);
    r.onsuccess = () => ok(r.result); r.onerror = () => nej(r.error);
  });
  d.close(); return b;
}
self.addEventListener('install', e => e.waitUntil((async () => {
  await gem(await Promise.all(FILER.map(async n => {
    const r = await fetch(n, { cache: 'reload' });
    if (!r.ok) throw new Error(n);
    return [n, await r.blob()];
  })));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const bund = new URL(self.registration.scope).pathname, sti = new URL(e.request.url).pathname;
  if (!sti.startsWith(bund)) return;
  const n = sti.slice(bund.length) || 'index.html';
  if (!FILER.includes(n)) return;
  e.respondWith(hent(n).catch(() => null).then(b => b ? new Response(b, { headers: { 'Content-Type': b.type } }) : fetch(e.request)));
});

const CACHE = "olli81-desk-v138";
const PRECACHE = ["./", "./index.html", "./desk.css?v=138", "./octo.css?v=138", "./octo.js?v=138", "./app.js?v=138", "./octo-life.js?v=138", "./octo-life.css?v=138", "./assets/kbot-open.webp?v=138", "./assets/kbot-win.webp?v=138", "./assets/kbot-loss.webp?v=138", "./assets/kbot-shell.webp?v=138", "./manifest.json", "./fonts/InterVariable.woff2", "./fonts/InterDisplay-ExtraBold.woff2", "./fonts/InterDisplay-Bold.woff2"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const req = e.request; if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || /state\.json|live\.json/.test(url.pathname)) return;
  e.respondWith(fetch(req, { cache: "no-cache" }).then((res) => { if (res && res.ok && res.type === "basic") { const c = res.clone(); caches.open(CACHE).then((x) => x.put(req, c)); } return res; }).catch(() => caches.match(req)));
});

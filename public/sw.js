const CACHE_NAME = "skorze-ai-shell-v7";
const SHELL = ["/", "/manifest.webmanifest", "/icons/skorzeka.svg"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL)));
  // Activate the latest deployed worker without waiting for the app to be closed.
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key.startsWith("skorze-ai-shell-") && key !== CACHE_NAME)
        .map(key => caches.delete(key))
    ))
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  const requestUrl = new URL(event.request.url);

  // Android/Chrome PWA Share Target: bring shared coupon text or a match URL into SKORZE AI.
  if (event.request.method === "GET" && requestUrl.origin === self.location.origin && requestUrl.pathname === "/share-target/") {
    const params = requestUrl.searchParams;
    const shared = [params.get("title"), params.get("text"), params.get("url")].filter(Boolean).join("\n").trim();
    const destination = new URL("/", self.location.origin);
    if (shared) destination.searchParams.set("shared_text", shared.slice(0, 12000));
    destination.searchParams.set("open", "nesine");
    event.respondWith(Promise.resolve(Response.redirect(destination.toString(), 303)));
    return;
  }

  if (event.request.method !== "GET" || requestUrl.origin !== self.location.origin) return;

  // Network-first: deploys are fetched immediately; the cache is only an offline fallback.
  event.respondWith(
    fetch(event.request).then(response => {
      if (response.ok && response.type === "basic") {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
      }
      return response;
    }).catch(async () => {
      const cached = await caches.match(event.request);
      if (cached) return cached;
      if (event.request.mode === "navigate") {
        const shell = await caches.match("/");
        if (shell) return shell;
      }
      return Response.error();
    })
  );
});

"use strict";
const prefix = "kashef-offline-" + new URL(self.registration.scope).pathname + "-";
const version = prefix + "20261210-3";
const url = path => new URL(path, self.registration.scope).href;
const assets = [
  "./", "style.css?v=13", "engine.js?v=13", "viz.js?v=3", "ocr.js?v=16", "app.js?v=16", "pwa.js?v=1", "eval_results.json",
  "manifest.webmanifest", "icons/kashef-192.png", "icons/kashef-512.png",
  "vendor/tesseract/tesseract.min.js", "vendor/tesseract/worker.min.js", "vendor/tesseract/tesseract-core-lstm.wasm.js",
  "tessdata/mrz.traineddata",
  ...["eng","ara","fra","spa","deu"].map(lang => "tessdata/" + lang + ".traineddata.gz"),
];
const known = new Set(assets.map(url));
self.addEventListener("install", event => {
  event.waitUntil(caches.open(version).then(async cache => {
    await cache.addAll(assets.map(path => new Request(url(path), {cache:"reload", redirect:"error"})));
    await self.skipWaiting();
  }));
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== version) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const key = event.request.url;
  if (event.request.mode === "navigate" && [url("./"),url("index.html")].includes(key)) {
    event.respondWith(caches.open(version).then(async cache => {
      const shell = await cache.match(url("./"));
      return shell && !shell.redirected ? shell : fetch(event.request);
    }));
  } else if (known.has(key)) {
    event.respondWith(caches.open(version).then(async cache => (await cache.match(key)) || fetch(event.request)));
  }
});

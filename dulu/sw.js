// Simpan tampilan aplikasi di HP supaya tetap bisa dibuka saat sinyal putus.
// Kalau ada sinyal, selalu ambil versi terbaru dulu (jadi pembaruan langsung terasa); kalau putus, pakai yang tersimpan.
// Data (Apps Script) tidak lewat sini: permintaan ke domain lain dibiarkan langsung ke internet.
var CACHE = "lapak-dulu-v68";
var FILES = ["./", "index.html", "app.css", "app.js", "config.js", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png", "mitra.html", "mitra.css", "mitra.js", "logo-putih.png", "panduan.html"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf("lapak-dulu-") === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(function (c) {
    return fetch(e.request, { cache: "no-cache" }).then(function (r) {
      if (r.ok) c.put(e.request, r.clone());
      return r;
    }).catch(function () { return c.match(e.request, { ignoreSearch: true }); });
  }));
});

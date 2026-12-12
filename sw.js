// Simpan tampilan aplikasi di HP supaya langsung terbuka, juga saat sinyal putus.
// Tampilan yang tersimpan dipakai dulu (cepat), lalu versi terbaru diambil diam-diam dan dipakai saat aplikasi dibuka berikutnya.
// Data (Supabase) tidak lewat sini: permintaan ke domain lain dibiarkan langsung ke internet.
// Nama simpanan sendiri, dan hanya simpanan versi ini yang dibersihkan, supaya tidak menghapus simpanan aplikasi lama di HP yang sama
var AWAL = "lapak-utama-", CACHE = AWAL + "v71";
var FILES = ["./", "index.html", "app.css", "app.js", "config.js", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png", "mitra.html", "mitra.css", "mitra.js", "logo-putih.png", "panduan.html"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return (k.indexOf(AWAL) === 0 || /^lapak-v\d+$/.test(k)) && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(function (c) {
    var baru = fetch(e.request, { cache: "no-cache" }).then(function (r) {
      if (r.ok) c.put(e.request, r.clone());
      return r;
    });
    // Nomor versi (?v=) ikut dicocokkan, jadi file versi baru selalu diambil dari internet dulu
    return c.match(e.request).then(function (lama) {
      if (lama) { e.waitUntil(baru.catch(function () {})); return lama; }
      return baru.catch(function () { return c.match(e.request, { ignoreSearch: true }); });
    });
  }));
});

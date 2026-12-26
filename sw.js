// Simpan tampilan aplikasi di HP supaya tetap bisa dibuka waktu sinyal putus.
// Halaman (index.html, mitra.html) diambil dari internet dulu (paling lama 3 detik), supaya HP selalu dapat versi terbaru;
// kalau sinyal lemah atau putus, pakai yang tersimpan. File lain (app.js?v=NN dll.) bernomor versi, jadi aman dipakai dari simpanan.
// Data (Supabase) tidak lewat sini: permintaan ke domain lain dibiarkan langsung ke internet.
// Nama simpanan sendiri: yang dibersihkan hanya simpanan versi lama aplikasi ini (dan simpanan lama "lapak-vNN"), simpanan aplikasi lain di HP yang sama tidak disentuh
var AWAL = "lapak-utama-", CACHE = AWAL + "v111.1";
var FILES = ["./", "index.html", "app.css", "app.js", "cabang.js", "config.js", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png", "mitra.html", "mitra.css", "mitra.js", "logo-putih.png", "panduan.html"];

self.addEventListener("install", function (e) {
  // cache: "reload" = ambil langsung dari GitHub, jangan dari simpanan browser yang bisa masih versi lama
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: "reload" }); }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return (k.indexOf(AWAL) === 0 || /^lapak-v\d+$/.test(k)) && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
function halaman(req) { return req.mode === "navigate" || /\/(index\.html|mitra\.html)?$/.test(new URL(req.url).pathname); }
self.addEventListener("fetch", function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  if (halaman(e.request)) {
    e.respondWith(caches.open(CACHE).then(function (c) {
      var baru = fetch(e.request, { cache: "no-cache" }).then(function (r) { if (r.ok) c.put(e.request, r.clone()); return r; });
      var lama = function () { return c.match(e.request, { ignoreSearch: true }).then(function (x) { return x || baru; }); };
      var batas = new Promise(function (ok) { setTimeout(ok, 3000); }).then(lama);
      e.waitUntil(baru.catch(function () {}));
      return Promise.race([baru.catch(lama), batas]);
    }));
    return;
  }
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

/* Aplikasi Lapak Aa Jidun: layar petugas (PIN, setoran pagi, sisa & bayar).
 * Data disimpan dulu di HP (antrean), lalu dikirim ke server (Supabase).
 * Kalau sinyal putus, antrean menunggu dan terkirim sendiri waktu sinyal kembali. */
(function () {
  "use strict";
  var P_SIMPAN = window.SIMPAN_AWAL || "lapak.";   // awalan data tersimpan di HP (lihat config.js)
  var K_SESI = P_SIMPAN + "sesi", K_HARI = P_SIMPAN + "hari", K_ANTRE = P_SIMPAN + "antre", K_ANTRE_KAS = P_SIMPAN + "kasAntre";
  // Alamat http:// punya simpanan HP sendiri, sedangkan Google selalu balik ke https://, jadi dari http:// orang disuruh masuk terus.
  // Pindah ke https://, kecuali masih ada catatan yang belum terkirim di sini: itu dikirim dulu (sesi lama di http masih bisa mengirim).
  var LEWAT_HTTP = location.protocol === "http:" && !/^(localhost|127\.)/.test(location.hostname);
  if (LEWAT_HTTP && !(baca(K_ANTRE) || []).length && !(baca(K_ANTRE_KAS) || []).length) { location.replace("https:" + location.href.slice(5)); return; }
  var S = { sesi: baca(K_SESI), data: baca(K_HARI), antre: baca(K_ANTRE) || [], kirimId: [], tab: "pagi", q: "",
            pin: "", err: "", offline: !navigator.onLine, sibuk: false, muat: false, pesan: "", tanggal: null };

  function baca(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function tulis(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function rp(n) { return (n < 0 ? "− " : "") + "Rp " + Math.abs(Math.round(n)).toLocaleString("id-ID"); }
  function esc(s) { return (s == null ? "" : String(s)).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }   // kutip ikut diamankan: teks dipakai juga di dalam value="..."
  var VERSI_APP = "127.4 (2 Jan, tanya bebas kresek)", VERSI_NO = "127.4";   // naikkan tiap rilis; dicek di bawah halaman Kelola
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
  // Aturan kresek (sama dengan server): < Rp5.000 dibulatkan ke atas ke Rp500, >= Rp5.000 dibulatkan normal ke Rp500
  function bulat(x) { return x < 5000 ? Math.ceil(x / 500) * 500 : Math.round(x / 500) * 500; }
  var tt;
  function toast(t) { var e = document.getElementById("toast"); e.textContent = t; e.classList.add("show"); clearTimeout(tt); tt = setTimeout(function () { e.classList.remove("show"); }, 2200); }

  /* ---------- Server ---------- */
  function api(aksi, isi) {
    isi = isi || {}; isi.aksi = aksi; if (S.sesi) isi.token = S.sesi.token;
    return window.kirimAPI(isi)
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  function sesiHabis(res) {
    if (res && res.err === "sesi") { S.sesi = null; tulis(K_SESI, null); S.err = res.pesan; render(); return true; }
    return false;
  }

  /* ---------- Data hari ini ---------- */
  function terapkan(data, op) {
    if (!data || op.tanggal !== data.tanggal) return;
    if (op.jenis === "packaging" || op.jenis === "hapusPackaging" || op.jenis === "stokMasuk" || op.jenis === "opname") return terapkanPkg(data, op);
    var x = data.mitra.filter(function (m) { return m.row === op.row; })[0];
    if (!x) return;
    if (op.jenis === "kirim" && op.nilai == null) { x.kirim = null; x.sisa = null; }
    else if (op.jenis === "sisa" && op.nilai == null) x.sisa = null;
    else if (op.jenis === "kirim") { x.kirim = op.nilai; if (x.sisa != null && x.sisa > x.kirim) x.sisa = x.kirim; }
    else if (op.jenis === "sisa") x.sisa = Math.min(op.nilai, x.kirim || 0);
    else if (op.jenis === "bayar") x.status = "Lunas Cash";
    else if (op.jenis === "tahan") x.status = "Belum Bayar";
    else if (op.jenis === "transfer") x.status = "Lunas Transfer";
    else if (op.jenis === "batal") x.status = "";
  }
  function terapkanPkg(data, op) {
    var P = data.pkg || (data.pkg = { barang: [], hariIni: [] });
    var brg = P.barang.filter(function (b) { return b.nama === op.barang; })[0];
    if (op.jenis === "packaging" || op.jenis === "pkgLuar") {
      if (P.hariIni.some(function (e) { return e.id === op.id; })) return;
      var luar = op.jenis === "pkgLuar";
      P.hariIni.push({ id: op.id, nama: luar ? "Luar: " + (op.pembeli || "Umum") : op.nama, barang: op.barang, pack: op.pack, total: (brg ? brg.harga : 0) * op.pack, cara: luar ? (op.lewat === "Cash" ? "luarCash" : "luarBank") : op.cara });
    } else if (op.jenis === "hapusPackaging") {
      P.hariIni = P.hariIni.filter(function (e) { return e.id !== op.ref; });
    } else if (op.jenis === "opname" && brg) { brg.sisa = op.sisa; brg.restock = brg.batas > 0 && brg.sisa <= brg.batas; }
    else if (brg && !op._sudah) { brg.sisa += op.pack; brg.restock = brg.batas > 0 && brg.sisa <= brg.batas; op._sudah = 1; }
  }
  function catatOp(op, label) {
    op.id = uid(); op.tanggal = S.data.tanggal;
    S.antre.push(op); tulis(K_ANTRE, S.antre);
    terapkan(S.data, op); tulis(K_HARI, S.data);
    if (label) toast(label + (S.offline ? " · disimpan di HP" : ""));
    renderLatar();
    clearTimeout(tunda); tunda = setTimeout(kirim, 700);
  }
  function muatHari(habisSimpan) {   // habisSimpan: urutan kartu dibiarkan, supaya tombol di bawah jari tidak berganti ke mitra lain
    if (!window.API_URL) return;
    muatProdukUtama();
    if (S.sesi && S.sesi.peran === "cabang") { renderLatar(); return; } // akun cabang hanya memakai menu cabang
    S.muat = true; renderLatar();
    api("hari", { tanggal: S.tanggal }).then(function (res) {
      S.muat = false;
      if (sesiHabis(res)) return;
      if (!res.ok) { S.pesan = res.pesan || "Gagal memuat data."; renderLatar(); return; }
      res.mitra.forEach(function (m) { m._lakuSrv = m.kirim != null && m.sisa != null ? Math.max(0, m.kirim - m.sisa) : 0; });
      res.mitra.forEach(pisahLama);
      S.antre.forEach(function (op) { terapkan(res, op); });
      S.data = res; if (habisSimpan !== true) S.urut = null; S.pesan = ""; S.offline = false; S.tanggal = res.tanggal;
      tulis(K_HARI, res); renderLatar();
      if (habisSimpan !== true) muatRutin();
    }).catch(function () { S.muat = false; S.offline = true; renderLatar(); });
  }

  /* ---------- Antrean simpan ---------- */
  var tunda;
  // Angka masuk yang dilihat HP ini sebelum diubah. Kalau di server sudah beda (pesanan masuk/batal, HP lain), server pakai selisihnya saja.
  function tandaiDari(op, x) {
    if (op.jenis !== "kirim" || op.nilai == null) return;
    var lama = S.antre.filter(function (o) { return o.row === op.row && o.jenis === "kirim" && o.tanggal === op.tanggal && S.kirimId.indexOf(o.id) < 0; })[0];
    if (!lama) op.dari = x.kirim == null ? 0 : x.kirim;
    else if ("dari" in lama) op.dari = lama.dari;   // pencetan beruntun: tetap dari angka sebelum pencetan pertama
  }
  function catat(x, jenis, nilai, label, uangHariIni) {
    if (S.krSibuk === x.row && /^(bayar|tahan|transfer)$/.test(jenis)) { toast("Tunggu sebentar, pilihan kresek " + x.nama + " sedang disimpan."); return render(); }   // totalnya bisa berubah
    var op = { id: uid(), tanggal: S.data.tanggal, row: x.row, nama: x.nama, jenis: jenis, nilai: nilai };
    if (uangHariIni) op.hariIni = true;   // kartu hari lalu, uangnya diserahkan hari ini: keluar dari kas hari ini
    if (jenis === "bayar" && x.lama) op.pisah = true;   // cuma buat hari itu, setoran hari lalunya tetap di daftar sendiri
    // Pencetan beruntun untuk angka yang sama cukup dikirim yang terakhir
    if (jenis === "kirim" || jenis === "sisa") {
      tandaiDari(op, x);
      S.antre = S.antre.filter(function (o) { return !(o.row === op.row && o.jenis === jenis && o.tanggal === op.tanggal && S.kirimId.indexOf(o.id) < 0); });
    }
    S.antre.push(op); tulis(K_ANTRE, S.antre);
    terapkan(S.data, op); tulis(K_HARI, S.data);
    if (jenis === "bayar" || jenis === "tahan") GERAK.kartu[x.row] = "baru";
    if (label) toast(label + (S.offline ? " · disimpan di HP" : ""));
    renderLatar();
    clearTimeout(tunda); tunda = setTimeout(kirim, 700);
  }
  function kirim() {
    if (S.sibuk || !S.antre.length || !S.sesi || !window.API_URL) return;
    S.sibuk = true;
    var paket = S.antre.slice(0, 40);
    S.kirimId = paket.map(function (o) { return o.id; });
    api("simpan", { ops: paket }).then(function (res) {
      S.sibuk = false; S.kirimId = [];
      if (sesiHabis(res)) return;
      if (!res.ok) { S.pesan = res.pesan || "Gagal menyimpan."; renderLatar(); return; }
      var selesai = {}, gagal = [];
      res.hasil.forEach(function (h) { selesai[h.id] = 1; if (!h.ok) gagal.push(h.pesan); });
      S.antre = S.antre.filter(function (o) { return !selesai[o.id]; });
      tulis(K_ANTRE, S.antre); S.offline = false;
      if (gagal.length) toast(gagal[0]);
      if (S.antre.length) kirim(); else { muatHari(true); if (S.tab === "kas") muatKas(); }
    }).catch(function () { S.sibuk = false; S.kirimId = []; S.offline = true; renderLatar(); });
  }
  setInterval(function () {
    if (S.antre.length) kirim();
    if (KS.antre.length) kirimAntreKas();
    else if (KS.data && KS.data.kosong && S.tab === "kas" && !KS.busy && navigator.onLine) muatKas();
  }, 15000);
  window.addEventListener("online", function () { S.offline = false; kirim(); kirimAntreKas(); if (!S.antre.length) muatHari(); });
  window.addEventListener("offline", function () { S.offline = true; renderLatar(); });

  /* ---------- Hitungan ---------- */
  function hitung(x) {
    var laku = x.kirim != null && x.sisa != null ? Math.max(0, x.kirim - x.sisa) : null;
    var hak = (laku || 0) * x.harga, kres = 0, kr = null;
    if (S.data.kresek && x.kresek && !x.kresek.pusat) {   // pusat = bebas kresek: tidak dipotong dan tidak ditampilkan
      var lakuMg = x.kresek.laku - x._lakuSrv + (laku || 0);
      if (x.kresek.lewati) {   // owner memilih: minggu ini kresek tidak dipotong
        var hl = x.kresek.hargaAsli || 0;
        kr = { laku: lakuMg, uk: x.kresek.uk, harga: hl, mentah: lakuMg * hl, lewati: true };
      } else {
        kres = lakuMg > 0 ? bulat(lakuMg * x.kresek.harga) : 0;
        kr = { laku: lakuMg, uk: x.kresek.uk, harga: x.kresek.harga, mentah: lakuMg * x.kresek.harga };
      }
    }
    var pk = potongHariIni(x.nama, "hari");
    return { laku: laku, hak: hak, kres: kres, kr: kr, pk: pk, bayar: x.saldo + hak - kres - pk };
  }

  /* ---------- Tampilan: masuk ---------- */
  // v125: masuk cuma Google. PIN ditutup di server (30-tanpa-pin.sql), jadi layar angka tidak pernah tampil lagi.
  var LAYAR_PIN = false;
  function viewPin(a) {
    var pakaiPin = false, cadangan = false;
    // PIN petugas 4 angka, owner 6: tampil 4 bulatan, bertambah sendiri kalau diketik lebih dari 4
    var dots = ""; for (var i = 0; i < Math.max(4, S.pin.length); i++) dots += '<span class="' + (i < S.pin.length ? "on" : "") + '"></span>';
    var keys = "";
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "OK"].forEach(function (k) { keys += '<button type="button" data-k="' + k + '"' + (k === "OK" ? ' class="ok"' : "") + ' aria-label="' + (k === "⌫" ? "Hapus" : k) + '">' + k + '</button>'; });
    a.innerHTML = '<div class="pin msk' + (pakaiPin ? "" : " g1") + '"><div class="logo"><img src="logo-putih.png" alt="Pusat Jajanan Aa Jidun"></div><h1>Lapak Pasir Koja</h1><p class="hint">' + (pakaiPin ? 'Masukkan PIN kamu, lalu pencet OK</p><div class="dots">' + dots + '</div>' : 'Pakai akun Google yang sudah didaftarkan owner</p>') +
      '<div class="err" role="status">' + esc(S.err) + '</div>' + (LEWAT_HTTP ? '<p class="hint">Masih ada catatan yang belum terkirim di HP ini. Jangan hapus data browser, kabari Aa Jidun.</p>' : '') + (pakaiPin ? '<div class="keys">' + keys + '</div>' : '') +
      '<button type="button" class="btn-g" id="masuk-google"><svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.2l7.9 6.2C12.5 13.6 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z"/><path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C1 16.6 0 20.2 0 24s1 7.4 2.7 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.8-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.2 0-11.5-4.1-13.4-9.8l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>Masuk dengan Google</button>' +
      (pakaiPin ? '<p class="hint">Pakai akun Google yang sudah didaftarkan owner.</p>' : '') + (S.gLama ? '<button type="button" class="btn-s" id="google-lama">Coba cara lama</button>' : '') + (cadangan ? '<button type="button" class="btn-s" id="pakai-pin">Pakai PIN</button>' : '') + '</div>';
    a.querySelector("#masuk-google").onclick = masukGoogle;
    if (S.gLama) a.querySelector("#google-lama").onclick = masukGoogleLama;
    if (cadangan) a.querySelector("#pakai-pin").onclick = function () { S.pakaiPin = true; S.err = ""; render(); };
    a.querySelectorAll("[data-k]").forEach(function (b) {
      b.onclick = function () {
        var k = b.dataset.k; S.err = "";
        if (k === "⌫") S.pin = S.pin.slice(0, -1);
        else if (k === "OK") return masuk();
        else if (S.pin.length < 6) S.pin += k;
        render();
      };
    });
  }
  function masuk() {
    if (S.pin.length < 4) { S.err = "PIN minimal 4 angka."; render(); return; }
    if (!window.API_URL) { S.err = "Aplikasi belum disambungkan ke server."; render(); return; }
    var pin = S.pin; S.pin = ""; S.err = "Mengecek PIN…"; render();
    api("login", { pin: pin, perangkat: perangkatId() }).then(masukJadi).catch(function () { S.err = "Tidak ada sinyal. PIN butuh internet untuk masuk pertama kali."; render(); });
  }
  function perangkatId() {
    var hp; try { hp = localStorage.getItem(P_SIMPAN + "perangkat"); if (!hp) { hp = uid().replace(/[^a-z0-9]/g, "").slice(0, 20); localStorage.setItem(P_SIMPAN + "perangkat", hp); } } catch (e) { hp = ""; }
    return hp;
  }
  function masukJadi(res) {
    if (!res.ok) { S.err = res.pesan; S.gGagal = true; render(); return; }
    S.gGagal = S.gLama = S.pakaiPin = false; tulis(K_GOOGLE, null);
    S.sesi = { token: res.token, nama: res.nama, peran: res.peran }; tulis(K_SESI, S.sesi);
    S.err = ""; S.tanggal = null; render(); muatHari();
  }
  /* ---------- Login Google (Supabase Auth). Akun Google cuma dipakai sekali untuk dapat sesi biasa, lalu dilepas. ---------- */
  var AUTH_URL = String(window.API_URL || "").replace(/\/rest\/v1\/.*$/, "/auth/v1");
  // Cara baru (v101): langsung ke Google, balik ke halaman aplikasi sendiri (layar Google menulis alamat aplikasi, bukan supabase.co).
  // Google kirim id_token; ditukar di Supabase jadi sesi sebentar, lalu loginGoogle seperti biasa. Client ID Google memang publik.
  var GOOGLE_CLIENT = "450766165233-9spgqrpnbjt0d0cngnjgbaa0dd8dj2h2.apps.googleusercontent.com", K_GOOGLE = P_SIMPAN + "google";
  function halamanIni() { return location.origin + location.pathname.replace(/index\.html$/, ""); }
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }
  function acak() { var a = new Uint8Array(16); crypto.getRandomValues(a); return hex(a); }
  function masukGoogle() {
    if (!navigator.onLine) { S.err = "Tidak ada sinyal. Masuk Google butuh internet."; render(); return; }
    if (!(window.crypto && crypto.subtle && window.TextEncoder)) return masukGoogleLama();
    var nonce = acak(), state = acak();
    tulis(K_GOOGLE, { n: nonce, s: state, t: Date.now() });
    S.err = "Membuka Google…"; render();
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(nonce)).then(function (h) {
      location.href = "https://accounts.google.com/o/oauth2/v2/auth?" + [["client_id", GOOGLE_CLIENT], ["redirect_uri", halamanIni()], ["response_type", "id_token"],
        ["scope", "openid email profile"], ["nonce", hex(h)], ["state", state], ["prompt", "select_account"]].map(function (p) { return p[0] + "=" + encodeURIComponent(p[1]); }).join("&");
    }).catch(masukGoogleLama);
  }
  function googleIdToken(idt, state) {
    var g = baca(K_GOOGLE); tulis(K_GOOGLE, null);
    if (!g || !state || g.s !== state || Date.now() - g.t > 15 * 60000) { S.err = "Login Google kedaluwarsa. Pencet Masuk dengan Google lagi."; S.gGagal = true; return; }
    S.err = "Mengecek akun Google…";
    fetch(AUTH_URL + "/token?grant_type=id_token", { method: "POST", headers: { "Content-Type": "application/json", "apikey": window.API_KEY },
      body: JSON.stringify({ provider: "google", id_token: idt, nonce: g.n }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.access_token) throw new Error(j.msg || j.error_description || ("HTTP " + r.status)); return j.access_token; }); })
      .then(googleSelesai)
      .catch(function () { S.err = "Login Google gagal. Coba lagi."; S.gLama = true; render(); });
  }
  // Cara lama (lewat halaman Supabase), cadangan sampai cara baru terbukti jalan
  function masukGoogleLama() {
    S.err = "Membuka Google…"; render();
    location.href = AUTH_URL + "/authorize?provider=google&prompt=select_account&redirect_to=" + encodeURIComponent(halamanIni());
  }
  function googleSelesai(jwt) {
    S.err = "Mengecek akun Google…";
    fetch(window.API_URL, { method: "POST", headers: { "Content-Type": "application/json", "apikey": window.API_KEY, "Authorization": "Bearer " + jwt },
      body: JSON.stringify({ p: { aksi: "loginGoogle", perangkat: perangkatId() } }) })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(masukJadi)
      .catch(function () { S.err = "Login Google gagal (sinyal?). Coba lagi."; S.gGagal = true; render(); })
      .then(function () { fetch(AUTH_URL + "/logout", { method: "POST", headers: { "apikey": window.API_KEY, "Authorization": "Bearer " + jwt } }).catch(function () {}); });
  }
  (function () {   // balik langsung dari Google: #state=…&id_token=… atau #error=…
    if (!/(^#|&)(id_token|error)=/.test(location.hash || "")) return;
    var h = new URLSearchParams(location.hash.slice(1));
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
    if (h.get("id_token")) googleIdToken(h.get("id_token"), h.get("state"));
    else { tulis(K_GOOGLE, null); S.err = h.get("error") === "access_denied" ? "Masuk Google dibatalkan." : "Masuk Google gagal (" + h.get("error") + "). Coba lagi."; S.gLama = true; }
  })();
  (function () {   // balik dari Google: #access_token=… atau #error_description=…
    if (!/access_token=|error_description=/.test(location.hash || "")) return;
    var h = new URLSearchParams(location.hash.slice(1)), jwt = h.get("access_token"), salah = h.get("error_description");
    if (!jwt && !salah) return;
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
    if (jwt) googleSelesai(jwt); else { S.err = "Masuk Google batal: " + salah; S.gGagal = true; }
  })();

  /* ---------- Tampilan: aplikasi ---------- */
  /* ---------- Nomor mitra (nomor tetap di nota): cari pakai nama atau nomor ---------- */
  function nomorDari(q) { var m = String(q || "").trim().match(/^(?:no\.?\s*|#)?(\d{1,4})$/i); return m ? +m[1] : null; }
  // Produk utama per nomor mitra (dari server, disimpan di HP) supaya bisa cari pakai nama produk
  var PU = baca(P_SIMPAN + "produkUtama") || {}, PU_MUAT = false;
  function muatProdukUtama() {
    if (PU_MUAT || !S.sesi) return; PU_MUAT = true;
    if (S.sesi.peran !== "cabang" && !PR.data && !PR.busy) muatProduk();   // katalog + tanda aman untuk cabang, sekali per buka
    api("produkUtama", {}).then(function (res) { if (res && res.ok && res.peta) { PU = res.peta; tulis(P_SIMPAN + "produkUtama", PU); } else PU_MUAT = false; })
      .catch(function () { PU_MUAT = false; });
  }
  // Satu aturan cari untuk semua layar: nomor (persis), nama mitra, atau produk apa pun di harga itu (bukan cuma yang utama).
  // Kata boleh tidak berurutan ("sari mayo"). orang = true kalau nama-nya nama orang, jadi semua harganya ikut dicari.
  function katalog() { return PR.data || (GC.simpan = GC.simpan || baca(P_SIMPAN + "c.produk") || {}); }
  function adaKata(teks, w) { return (" " + teks).indexOf(" " + w) >= 0; }
  function cocokProduk(produk, nama, q) {
    var n = normProduk(q), p = normProduk(produk), m = normProduk(nama), W = n.split(" ");
    return !!n && (p.indexOf(n) >= 0 || W.every(function (w) { return adaKata(p, w) || adaKata(m, w); }) && W.some(function (w) { return adaKata(p, w) && !adaKata(m, w); }));
  }
  function cocokNama(nama, q) {
    var n = normProduk(q), m = normProduk(nama);
    return String(nama || "").toLowerCase().indexOf(String(q).trim().toLowerCase()) >= 0 || !!n && (m.indexOf(n) >= 0 || n.split(" ").every(function (w) { return adaKata(m, w); }));
  }
  function produkKetemu(nama, q, orang) {
    if (!String(q || "").trim() || nomorDari(q) != null) return [];
    return (katalog().produk || []).filter(function (x) { return x.status !== "Berhenti" && (orang ? x.mitra === nama : x.golongan === nama || !x.golongan && x.mitra === orangDari(nama)) && cocokProduk(x.produk, nama, q); }).map(function (x) { return x.produk; });
  }
  function cocokMitra(nama, nomor, q, orang) {
    q = String(q || "").trim(); if (!q) return true;
    var n = nomorDari(q); if (n != null && nomor != null) return +nomor === n;
    if (cocokNama(nama, q) || produkKetemu(nama, q, orang).length || orang && golonganMitra(nama).some(function (m) { return cocokNama(m.nama, q); })) return true;
    if (katalog().produk) return false;
    // katalog belum termuat: pakai daftar ringkas per nomor / nama orang (server 18b, kunci "n:<nama>")
    q = q.toLowerCase();
    return String((nomor != null ? PU[nomor] : PU["n:" + orangDari(nama).toLowerCase()]) || "").indexOf(q) >= 0;
  }
  // Produk yang cocok, ditulis di bawah nama mitra di hasil cari (tidak diulang kalau sudah ada di namanya)
  function ketemu(nama, q, orang) {
    var m = normProduk(nama), L = produkKetemu(nama, q, orang).filter(function (p) { return m.indexOf(normProduk(p)) < 0; });
    return L.length ? '<small class="ktm">' + esc(L.slice(0, 3).join(", ")) + (L.length > 3 ? " +" + (L.length - 3) : "") + '</small>' : "";
  }
  // Aman dibawa ke cabang = harga ke mitra paling tinggi 80% harga jual (8.000 dari 10.000, 4.000 dari 5.000).
  // Daftarnya dari server (23, termasuk harga khusus cabang per mitra); kalau belum ada, dihitung dari harga biasa hari ini.
  var GC = {};
  function daftarCabang() {
    var d = katalog(), M = (S.data && S.data.mitra) || [];
    if (d.golongan) return d.golongan;
    if (GC.d !== d || GC.M !== M) GC = { simpan: GC.simpan, d: d, M: M, L: M.map(function (m) {
      return { gid: m.row, nama: m.nama, orang: orangDari(m.nama), nomor: m.nomor, jual: m.jual || 0, setor: m.harga, mitra: m.harga, bayar: Math.max(Math.round((m.jual || 0) * 0.9), Math.min(m.jual || 0, m.harga + 500)),
        aman: m.harga > 0 && m.harga * 10 <= (m.jual || 0) * 8, rutin: !!(m.kirim || m.kemarin || m.seminggu),
        produk: (d.produk || []).filter(function (x) { return x.golongan === m.nama && x.status !== "Berhenti"; }).map(function (x) { return x.produk; }) };
    }) };
    return GC.L;
  }
  function golCabang(m) { return daftarCabang().filter(function (g) { return g.nama === m.nama; })[0] || { mitra: m.harga, nomor: m.nomor, aman: false }; }
  // Aturan owner 25 Des: punya nomor + harga aman = boleh ke cabang; punya nomor, harga lebih = dinego; belum punya nomor = dinomori dulu.
  function statusCabang(g) { return g.nomor == null ? "nomor" : g.aman ? "ok" : "nego"; }
  var KET_CABANG = { ok: "Aman untuk cabang", nego: "Masih dinego", nomor: "Belum ada nomor" };   // dibaca pembaca layar; di layar cukup titik warna
  function tandaCabang(g) { var s = statusCabang(g); return titikCabang(s); }
  function titikCabang(s) { return '<span class="tc ' + s + '" role="img" aria-label="' + KET_CABANG[s] + '" title="' + KET_CABANG[s] + '"></span>'; }
  function noTag(n) { return n == null ? "" : '<span class="no-m" title="Nomor nota">' + n + '</span>'; }
  function nomorOrang(o) { var x = ((S.data && S.data.mitra) || []).filter(function (m) { return m.nama.replace(/\s*\(.*\)\s*$/, "") === o && m.nomor != null; })[0]; return x ? x.nomor : null; }
  window.cocokMitra = cocokMitra; window.cocokProduk = cocokProduk; window.ketemuProduk = ketemu; window.noTagMitra = noTag;
  // "Pa Yoga (Risol)" jadi ["Pa Yoga", "Risol"]
  function pecah(n) { var m = n.match(/^(.*?)\s*\(([^)]*)\)\s*$/); return m ? [m[1], m[2]] : [n, ""]; }
  function noK(n) { return '<span class="nk">' + (n == null ? "–" : n) + '</span>'; }
  // Satu ringkasan untuk semua layar: angka utama, keterangan, angka pendamping, garis kemajuan
  function ringkas(besar, ket, sisi, persen) {
    var e = document.getElementById("ringkas"); if (!e) return;
    e.className = "kp2" + (S.tab === "pagi" ? " rapat" : ""); e.innerHTML = '<div class="rg-a"><b id="rg-b">' + besar + '</b><small>' + ket + '</small></div>' + sisi.map(function (z) { return '<div class="rg-s"><b>' + z[0] + '</b><small>' + z[1] + '</small></div>'; }).join("") +
      (persen == null ? "" : '<i class="rg-g"><b style="' + lebarGerak("rg" + S.tab, persen) + '"></b></i>');
  }
  function rowPagi(x) {
    var d = document.createElement("div"), pn = pecah(x.nama), sama = x.kirim == null ? kirimKemarin(x) : 0;   // belum diisi: tombol kurang jadi "kemarin 20", dipencet = sama seperti kemarin
    d.className = "m br" + (x.kirim ? " ada" : "");
    d.innerHTML = noK(x.nomor) + '<div class="bn"><b>' + esc(pn[0]) + (x.tipe === "transfer" ? ' <span class="tx" title="Transfer" aria-label="Transfer">TF</span>' : '') + (statusCabang(golCabang(x)) === "ok" && (S.data.cabangAktif || []).length ? titikCabang("ok") : '') + '</b><small>' + (pn[1] ? '<span class="ut">' + esc(pn[1]) + ' ·</span> ' : "") + '<span class="ut">' + rp(x.harga) + '</span></small>' + ketemu(x.nama, S.q) + '</div>' +
      '<div class="step' + (sama ? " kos km" : "") + '"><button type="button" aria-label="' + (sama ? "Sama seperti kemarin, " + sama : "Kurangi") + '">' + (sama ? "<small>kemarin</small>" + sama : "−") + '</button>' + kotak(x.kirim, "Kirim " + x.nama) + '<button type="button" aria-label="Tambah">+</button></div>';
    var b = d.querySelectorAll(".step button"), v = function () { return x.kirim || 0; };
    b[0].onclick = function () { if (sama) catat(x, "kirim", sama, x.nama + " kirim " + sama); else if (v() > 0) catat(x, "kirim", v() - 1); };
    b[1].onclick = function () { catat(x, "kirim", v() + 1); };
    ketik(d, function (n) { catat(x, "kirim", n, x.nama + " kirim " + n); d.classList.toggle("ada", n > 0); }, function () { lanjutMasuk(d); });
    d.querySelector(".step input").setAttribute("enterkeyhint", "next");
    pagiCabang(d, x);
    return d;
  }
  // Jumlah masuk kemarin, untuk tombol "kemarin 20". Dibaca sekali per tanggal; kalau gagal, tombolnya biasa saja.
  var KM = {};
  function kirimKemarin(x) {
    var t = S.data.tanggal;
    if (t !== S.data.hariIni || !x.kemarin) return 0;
    if (KM.t !== t) {
      KM = { t: t, m: baca(P_SIMPAN + "c.kemarin." + t) };
      if (!KM.m) {
        KM.m = {};
        api("hari", { tanggal: geserHari(t, -1) }).then(function (res) {
          if (!res || !res.ok || KM.t !== t) return;
          res.mitra.forEach(function (m) { if (m.kirim > 0) KM.m[m.row] = m.kirim; });
          buangKemarin(); tulis(P_SIMPAN + "c.kemarin." + t, KM.m); renderLatar();
        }).catch(function () { setTimeout(function () { if (KM.t === t) KM = {}; }, 30000); });
      }
    }
    return KM.m[x.row] || 0;
  }
  function buangKemarin() { try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf(P_SIMPAN + "c.kemarin.") === 0) localStorage.removeItem(k); }); } catch (e) {} }
  // Enter di Masuk: hasil cari = kosongkan pencarian dan siap cari mitra berikutnya; daftar biasa = ke kotak mitra di bawahnya
  function lanjutMasuk(d) {
    if (S.q) return cariLagi();
    var n = d.nextElementSibling, i = n && n.querySelector(".step input"); if (i) i.focus();
  }
  function cariLagi() { S.q = ""; S.tunda = false; render(); var q = document.getElementById("q"); if (q) q.focus(); }
  /* ---------- Isian cabang dari layar Masuk dan Sisa (pusat yang mengisi untuk cabang) ---------- */
  // Simpan lewat aksi cabangBawa / cabangSisa (sama dengan menu Cabang). Terima tetap di Lainnya › Cabang.
  var CBT = {};
  function cabIsi(x) { return (x.cabangIsi || []).concat(((S.cabTambah || {})[x.row] || []).filter(function (e) { return !(x.cabangIsi || []).some(function (z) { return z.cid === e.cid; }); })); }
  function cabBawa(x) { return (x.cabangIsi || []).reduce(function (a, e) { return a + (e.bawa || 0); }, 0); }
  function cabSisaLengkap(x) { return (x.cabangIsi || []).every(function (e) { return e.terima || !e.bawa || e.sisa != null; }); }
  function kirimCab(x, e, aksi, isi, label) {
    var k = aksi + "|" + x.row + "|" + e.cid;
    clearTimeout(CBT[k]);
    CBT[k] = setTimeout(function () {
      delete CBT[k];
      isi.cabang = e.cid; isi.tanggal = S.data.tanggal; isi.gid = x.row; isi.langsung = true;   // langsung masuk setoran mitra (server 18)
      api(aksi, isi).then(function (res) {
        if (sesiHabis(res)) return;
        toast(res.ok ? label : res.pesan); muatHari();
      }).catch(function () { toast("Tidak ada sinyal, angka cabang belum tersimpan. Coba lagi."); muatHari(); });
    }, 600);
  }
  function pagiCabang(d, x) {
    // Tombol "+ Cabang" cuma muncul waktu tombol Cabang (sebelah kotak cari) menyala, supaya daftar mitra pendek
    var L = cabIsi(x), aktif = (S.modeCab ? S.data.cabangAktif || [] : []).filter(function (c) { return !c.terima && !L.some(function (e) { return e.cid === c.id; }); });
    if (!L.length && !aktif.length) return;
    var w = document.createElement("div"); w.className = "cb-l";
    var cb = L.reduce(function (a, e) { return a + (e.bawa || 0); }, 0);
    if (cb) {
      var t = document.createElement("div"); t.className = "cb-tot";
      t.innerHTML = 'Nota master: ' + PUSAT + ' ' + (x.kirim || 0) + L.filter(function (e) { return e.bawa; }).map(function (e) { return ' + ' + esc(namaCab(e.nama)) + ' ' + e.bawa; }).join("") + ' = <b>' + ((x.kirim || 0) + cb) + '</b>';
      w.appendChild(t);
    }
    L.forEach(function (e) {
      var r = document.createElement("div"); r.className = "cb-r";
      r.innerHTML = '<span>' + esc(namaCab(e.nama)) + (e.terima ? ' <small>· sudah diterima</small>' : '') + '</span>' +
        (e.terima ? '<b>' + (e.bawa || 0) + '</b>' : '<div class="step"><button type="button" aria-label="Kurangi">−</button>' + kotak(e.bawa, "Bawa " + namaCab(e.nama) + " " + x.nama) + '<button type="button" aria-label="Tambah">+</button></div>');
      if (!e.terima) {
        var set = function (n) {
          n = Math.max(0, Math.min(500, n)); e.bawa = n;
          if (!(x.cabangIsi || []).some(function (z) { return z.cid === e.cid; })) { x.cabangIsi = (x.cabangIsi || []).concat([e]); }
          kirimCab(x, e, "cabangBawa", { bawa: n }, x.nama + " ke " + namaCab(e.nama) + ": " + n); render();
        };
        var bt = r.querySelectorAll("button"), v = function () { return e.bawa || 0; };
        bt[0].onclick = function () { if (v() > 0) set(v() - 1); };
        bt[1].onclick = function () { set(v() + 1); };
        ketik(r, set);
      }
      w.appendChild(r);
    });
    aktif.forEach(function (c) {
      var b = document.createElement("button"); b.type = "button"; b.className = "cb-add"; b.textContent = "+ " + namaCab(c.nama);
      b.onclick = function () { S.cabTambah = S.cabTambah || {}; (S.cabTambah[x.row] = S.cabTambah[x.row] || []).push({ cid: c.id, nama: c.nama, bawa: null, sisa: null, basi: 0, terima: false }); render(); };
      w.appendChild(b);
    });
    var gc = golCabang(x), sc = statusCabang(gc);
    if (L.length && sc !== "ok") { var ket = document.createElement("small"); ket.className = "cb-no"; ket.innerHTML = titikCabang(sc) + (sc === "nomor" ? "Belum ada nomor" : "Setornya masih " + rp(gc.mitra)); w.appendChild(ket); }
    d.appendChild(w);
  }
  function sisaCabang(x) {
    var h = "", L = (x.cabangIsi || []).filter(function (e) { return e.bawa > 0; });
    L.forEach(function (e, i) {
      h += e.terima
        ? '<div class="step on1 cb-s"><span>' + esc(namaCab(e.nama)) + ' (bawa ' + e.bawa + ')</span><small>sisa ' + (e.sisa == null ? "–" : e.sisa) + ' · diterima</small></div>'
        : '<div class="step cb-s" data-cbi="' + i + '"><span>Sisa ' + esc(namaCab(e.nama)) + ' (bawa ' + e.bawa + ')</span><button type="button" aria-label="Kurangi">−</button>' + kotak(e.sisa, "Sisa " + namaCab(e.nama) + " " + x.nama) + '<button type="button" aria-label="Tambah">+</button></div>';
    });
    if (L.some(function (e) { return !e.terima && e.sisa == null; })) h += '<p class="hint">Isi sisa cabang, nanti bagian cabang langsung ikut dihitung di bawah.</p>';
    return { h: h, L: L };
  }
  function ikatSisaCabang(d, x, L) {
    d.querySelectorAll("[data-cbi]").forEach(function (r) {
      var e = L[+r.dataset.cbi];
      var set = function (n) { n = Math.max(0, Math.min(e.bawa - (e.basi || 0), n)); e.sisa = n; kirimCab(x, e, "cabangSisa", { sisa: n }, x.nama + " sisa " + namaCab(e.nama) + ": " + n); render(); };
      var bt = r.querySelectorAll("button");
      bt[0].onclick = function () { set(e.sisa == null ? 0 : e.sisa - 1); };
      bt[1].onclick = function () { set((e.sisa || 0) + 1); };
      ketik(r, set);
    });
  }
  // Tombol kresek minggu ini (owner, hari Jumat, sebelum ditandai bayar)
  function tombolKr(x, c) {
    if (!S.sesi || S.sesi.peran !== "owner" || x.status || !c.kr) return "";
    if (S.data.tanggal !== (S.data.hariIni || S.data.tanggal)) return "";
    return c.kr.lewati ? '<button type="button" class="btn-s" data-krl="0">Potong lagi</button>' : '<button type="button" class="btn-s" data-krl="1">Jangan potong kresek minggu ini</button>';
  }
  function ikatKr(d, x) {
    var b = d.querySelector("[data-krl]"); if (!b) return;
    b.onclick = function () {
      var v = b.dataset.krl === "1"; b.disabled = true;
      api("kelolaKresekLewati", { nama: x.nama, lewati: v }).then(function (res) {
        if (sesiHabis(res)) return;
        toast(res.ok ? (v ? "Kresek " + x.nama + " minggu ini tidak dipotong" : "Kresek " + x.nama + " dipotong lagi") : res.pesan);
        muatHari();
      }).catch(function () { b.disabled = false; toast("Tidak ada sinyal. Coba lagi."); });
    };
  }
  // Kresek minggu lalu yang belum pernah ikut dibayar. Server: rp ada di dalam x.saldo, kecuali yang tunda (tidak dipotong hari ini).
  function krLama(x) {
    var L = x.kresekLama || [], r = { L: L, potong: 0, tunda: 0 };
    L.forEach(function (w) { if (w.tunda) r.tunda += w.rp; else r.potong += w.rp; });
    if (L.length) r.nama = "Kresek " + (L.length > 1 ? L.length + " minggu, " : "") + tglR(geserHari(L[0].jumat, -6), L[L.length - 1].jumat).replace(/ \d{4}$/, "");
    return r;
  }
  function rowKrLama(x, c) {
    var k = krLama(x); if (!k.L.length) return "";
    var bisa = !/^(Lunas|Belum Bayar|Dicicil)/.test(x.status || "") && S.data.tanggal === S.data.hariIni && (k.tunda || c.bayar + k.potong > 0);   // tidak ada yang dibayar = tidak ada yang bisa ditunda
    if (!bisa) return (k.potong ? '<div class="r"><span>' + k.nama + '</span><span>' + rp(-k.potong) + '</span></div>' : '') + (k.tunda ? '<div class="r"><span>' + k.nama + ' belum dipotong</span><span>' + rp(0) + '</span></div>' : '');
    return '<label class="tf"><input type="checkbox" data-krt' + (k.potong ? " checked" : "") + (S.krSibuk != null ? " disabled" : "") + '><span class="nm"><b>Potong ' + k.nama.replace("K", "k") + '</b><small>' +
      (k.potong ? "Lepas centang kalau belum mau dipotong" : rp(k.tunda) + " dipotong di pembayaran berikutnya") + '</small></span><span class="amt">' + rp(-k.potong) + '</span></label>';
  }
  function ikatKrLama(d, x) {
    var b = d.querySelector("[data-krt]"); if (!b) return;
    b.onchange = function () {
      if (S.antre.length) { toast("Tunggu sebentar, data sebelumnya masih dikirim."); return render(); }
      var tunda = !b.checked; S.krSibuk = x.row; render();
      api("kelolaKresekTunda", { row: x.row, nama: x.nama, tanggal: S.data.tanggal, tunda: tunda }).then(function (res) {
        S.krSibuk = null; if (sesiHabis(res)) return;
        if (res.ok) S.data.mitra.forEach(function (m) { if (m.row === x.row) { m.saldo = res.saldo; m.tagihan = res.tagihan; m.kresekLama = res.kresekLama; } });
        toast(res.ok ? "Kresek " + x.nama + (tunda ? " belum dipotong" : " dipotong") : res.pesan);
        render(); muatHari(true);
      }).catch(function () { S.krSibuk = null; toast("Tidak ada sinyal. Coba lagi."); render(); muatHari(true); });   // jawaban hilang di jalan: ambil angka server
    };
  }
  // Nama tempat untuk rincian setoran: pusat = "Pusat Bandung", cabang = "Cabang <nama>"
  var PUSAT = "Pusat Bandung";
  function namaCab(n) { n = String(n || "").trim(); return /^cabang\b/i.test(n) ? n : "Cabang " + n; }
  function tglDM(t) { var p = String(t).split("-"); return +p[2] + "/" + +p[1]; }
  // Bagian cabang di kartu Sisa (dari server): yang sudah diterima pusat ikut dibayar, yang belum hanya diberi tahu
  function rinciCab(x) {
    var L = x.cabangRinci || [], ok = L.filter(function (r) { return !r.belum; });
    return { ok: ok, belum: L.filter(function (r) { return r.belum; }), rp: ok.reduce(function (a, r) { return a + (r.rp || 0); }, 0) };
  }
  function labelCab(r) { return namaCab(r.cabang) + (S.data && r.tgl && r.tgl !== S.data.tanggal ? " (" + tglDM(r.tgl) + ")" : "") + (r.laku != null && r.harga ? " · laku " + r.laku + " × " + rp(r.harga) : ""); }
  function rowSisa(x, sendiri) {
    var c = hitung(x), d = document.createElement("div"), st = x.status, ps = psnDi(x), rc = rinciCab(x), tp = rc.ok.length ? PUSAT + " · " : "";
    var bayar = st === "Lunas Cash", tahan = st === "Belum Bayar", sc = sisaCabang(x), tanpaPusat = !x.kirim && sc.L.length, cabSaja = tanpaPusat && !x.saldo;
    d.className = "m" + (bayar || tahan ? " done" : "") + (GERAK.kartu[x.row] ? " " + GERAK.kartu[x.row] : "");
    var tag = x.tipe === "transfer" ? '<span class="tag tr">Transfer</span>' : bayar ? '<span class="tag ok">' + (c.bayar < 0 ? "Lunas ✓" : "Dibayar ✓") + '</span>' : tahan ? '<span class="tag wt">' + (c.bayar < 0 ? "Potong besok" : "Ditahan ke besok") + '</span>' : st ? '<span class="tag wt">' + esc(st) + '</span>' : '';
    var pn = pecah(x.nama), polos = c.laku != null && !((x.saldo || 0) - (x.cabang || 0) - ps.sel + krLama(x).potong) && !x.cabang && !ps.qty && !rc.ok.length && !rc.belum.length && !c.pk && !c.kr && !krLama(x).L.length && !sc.L.length && !potongHariIni(x.nama, "potong") && c.bayar > 0;   // hitungannya cuma laku × harga
    var kunci = S.data.tanggal + "|" + x.row;
    // Yang sudah beres dan hitungannya biasa jadi satu baris. Dipencet = terbuka (Batalkan, Laporan).
    var tutup = polos && (bayar || tahan) && !(S.buka || {})[S.data.tanggal + "|" + x.row] && !ketemu(x.nama, S.q);
    d.className = "m br sr " + (bayar || tahan ? "beres" : c.laku == null ? "kosong" : "bayar") + (tutup ? " tutup" : "") + (GERAK.kartu[x.row] ? " " + GERAK.kartu[x.row] : "");
    if (tutup) {
      d.innerHTML = noK(x.nomor) + '<button type="button" class="bn" aria-expanded="false"><b>' + esc(pn[0]) + '</b><small>' + (pn[1] ? '<span class="ut">' + esc(pn[1]) + ' ·</span> ' : '') + '<span class="ut">laku ' + c.laku + ' dari ' + x.kirim + '</span></small></button><div class="ba"><b>' + rp(c.bayar) + '</b><small class="' + (bayar ? "st-ok" : "st-wt") + '">' + (bayar ? "✓ Dibayar" : "Ditahan") + '</small></div>';
      d.onclick = function () { S.buka = S.buka || {}; S.buka[kunci] = 1; daftar(); }; return d;
    }
    var lap = S.sesi && S.sesi.peran !== "cabang", kos = x.kirim && x.sisa == null;   // belum diisi: tombol kurang jadi "Habis"
    var h = noK(x.nomor) + (lap ? '<button type="button" class="bn ke-lap" aria-label="Laporan dan bayar ' + esc(x.nama) + '">' : '<div class="bn">') + '<b>' + esc(pn[0]) + (x.tipe === "transfer" ? ' <span class="tx" title="Transfer" aria-label="Transfer">TF</span>' : '') + (lap ? '\u00a0<i class="ke">›</i>' : '') + '</b><small>' + (pn[1] ? '<span class="ut">' + esc(pn[1]) + ' ·</span> ' : "") + '<span class="ut">' + (!x.kirim ? "tidak setor hari ini" : c.laku == null ? "masuk " + x.kirim : "laku " + c.laku + "/" + x.kirim) + '</span></small>' + ketemu(x.nama, S.q) + (lap ? '</button>' : '</div>') +
      (tanpaPusat ? '' : '<div class="step' + (kos ? " kos" : "") + '"><button type="button" aria-label="' + (kos ? "Habis, sisa 0" : "Kurangi") + '">' + (kos ? "Habis" : "−") + '</button>' + kotak(x.sisa, "Sisa " + x.nama) + '<button type="button" aria-label="Tambah">+</button></div>') + '<div class="sb">' + (st && !polos && x.tipe !== "transfer" ? '<div class="sa">' + tag + '</div>' : '') + sc.h;
    if (polos) h += x.tipe === "transfer" ? '<div class="rh"><span>' + c.laku + ' × ' + rp(x.harga) + '</span><span class="tx">Transfer <b>' + rp(c.bayar) + '</b></span></div>' : '';
    if (cabSaja) { /* hanya dibawa ke cabang hari ini */ }
    else if (c.laku != null || (!x.kirim && x.saldo)) {
      h += polos ? '<div hidden>' : '<div class="calc">';
      var lama = (x.saldo || 0) - (x.cabang || 0) - ps.sel + krLama(x).potong;
      if (lama) h += '<div class="r"><span>' + (x.ikut ? "Setoran hari lalu" : lama > 0 ? "Belum diambil sebelumnya" : "Potongan packaging") + '</span><span>' + rp(lama) + '</span></div>';
      if (x.cabang && !rc.ok.length) h += '<div class="r"><span>Laku di cabang</span><span>' + rp(x.cabang) + '</span></div>';
      if (c.laku != null && ps.qty && c.laku >= ps.qty) {
        if (c.laku > ps.qty) h += '<div class="r"><span>' + tp + 'Titipan laku ' + (c.laku - ps.qty) + ' × ' + rp(x.harga) + '</span><span>' + rp((c.laku - ps.qty) * x.harga) + '</span></div>';
        ps.L.forEach(function (p) { h += '<div class="r"><span>Pesanan ' + esc(p.o.nama) + ' ' + p.qty + ' × ' + rp(p.satuan) + (p.sel ? '<small class="hint"> · harga pesanan</small>' : '') + '</span><span>' + rp(p.rp) + '</span></div>'; });
      } else if (c.laku != null) h += '<div class="r"><span>' + tp + 'Laku ' + c.laku + ' × ' + rp(x.harga) + '</span><span>' + rp(c.hak) + '</span></div>';
      else if (rc.ok.length && x.kirim == null) h += '<div class="r"><span>' + PUSAT + ' · tidak setor</span><span>' + rp(0) + '</span></div>';
      rc.ok.forEach(function (r) { h += '<div class="r"><span>' + esc(labelCab(r)) + '</span><span>' + rp(r.rp) + '</span></div>'; });
      h += rowKrLama(x, c);
      if (c.pk) h += '<div class="r minus"><span>Packaging diambil pagi</span><span>' + rp(-c.pk) + '</span></div>';
      if (c.kr && c.kr.lewati) h += '<div class="fribox"><div class="r"><span>Kresek minggu ini tidak dipotong</span><span>' + rp(0) + '</span></div><small>Ukuran ' + c.kr.uk + ' · ' + c.kr.laku + ' pcs × Rp' + c.kr.harga + ' = Rp' + c.kr.mentah.toLocaleString("id-ID") + ', minggu ini tidak dipotong dari mitra</small>' + tombolKr(x, c) + '</div>';
      else if (c.kr) h += '<div class="fribox"><div class="r minus"><span>Kresek minggu ini</span><span>' + rp(-c.kres) + '</span></div><small>Ukuran ' + c.kr.uk + ' · ' + c.kr.laku + ' pcs × Rp' + c.kr.harga + ' = Rp' + c.kr.mentah.toLocaleString("id-ID") + ' → ' + rp(c.kres) + '</small>' + tombolKr(x, c) + '</div>';
      h += x.tipe === "transfer"
        ? '<div class="r tot"><span>Saldo transfer s.d. hari ini</span><span>' + rp(c.bayar) + '</span></div>'
        : c.bayar < 0 ? '<div class="r tot minus"><span>' + esc(x.nama.replace(/\s*\(.*\)\s*$/, "")) + ' kurang</span><span>' + rp(-c.bayar) + '</span></div>'
        : '<div class="r tot"><span>' + (rc.ok.length ? "Total bayar (pusat + cabang)" : "Bayar") + '</span><span>' + rp(Math.max(c.bayar, 0)) + '</span></div>';
      h += '</div>';
      rc.belum.filter(function (r) { return !(r.tgl === S.data.tanggal || !r.tgl) || !sc.L.some(function (e) { return e.nama === r.cabang; }); }).forEach(function (r) { h += '<p class="hint">' + esc(namaCab(r.cabang)) + ': bawa ' + (r.bawa || 0) + (r.laku != null ? ', laku ' + r.laku : '') + ', belum diterima pusat, jadi belum masuk hitungan di atas.</p>'; });
      if (x.tipe === "cash" && !st) {
        if ((x.lama || x.ikut) && S.data.tanggal === S.data.hariIni) h += '<label class="tf lm-c"><input type="checkbox" data-ikut' + (x.ikut ? " checked" : "") + '><span class="nm"><b>Sekalian yang kemarin</b><small>' + (x.ikut ? "diambil dari uang hari ini" : "nggak ikut dibayar") + '</small></span><span class="amt">' + rp(x.ikut || x.lama) + '</span></label>';
        h += c.bayar > 0
          ? tombolBayar(c.bayar)
          : c.bayar < 0
            // Mitra kurang bayar (packaging/kresek > penjualan): bisa dilunasi cash, atau dipotong dari setoran besok
            ? '<button type="button" class="pay"' + (S.data.tanggal < S.data.hariIni ? " data-kini" : "") + '>' + esc(x.nama.replace(/\s*\(.*\)\s*$/, "")) + ' bayar kurangnya ' + rp(-c.bayar) + ' (cash)</button><button type="button" class="hold">Potong dari setoran besok</button>'
            : '<button type="button" class="pay" disabled>Tidak ada yang dibayar</button>';
      }
      if (x.tipe === "cash" && st === "Belum Bayar" && c.bayar < 0) h += '<p class="hint">' + rp(-c.bayar) + ' dipotong dari setoran berikutnya.</p>';
      if (x.tipe === "cash" && st === "Lunas Cash" && c.bayar < 0) h += '<p class="hint">Kekurangan ' + rp(-c.bayar) + ' sudah dibayar cash.</p>';
      if (x.tipe === "cash" && st) h += polos ? '<div class="acts"><span class="sd ' + (bayar ? "st-ok" : "st-wt") + '">' + (bayar ? "✓ Dibayar " : "Ditahan ") + rp(c.bayar) + '</span><button type="button" class="hold" data-batal>Batalkan</button></div>' : '<button type="button" class="hold" data-batal>Batalkan</button>';
      var pk = potongHariIni(x.nama, "potong");
      if (pk) h += '<p class="hint">Packaging ' + rp(pk) + ' (ambil sore) dipotong dari setoran besok.</p>';
      if (sendiri && ((ps.qty && c.laku != null) || (rc.ok.length && (c.laku != null || !x.kirim)))) h += tombolChat(x.nama, chatSetoran([x]), ps.qty ? "chat setoran + pesanan" : "rincian setoran");
    }
    if ((x.lama || x.ikut) && c.laku != null && S.data.tanggal === S.data.hariIni) h += st
      ? (x.lama ? '<button type="button" class="btn-s lm-k" data-lama="' + x.row + '">Hari lalu belum dibayar ' + rp(x.lama) + ' ›</button>' : '')
      : (x.ikut ? '' : '<button type="button" class="btn-s lm-k" data-lama="' + x.row + '">Yang kemarin sudah dibayar? Catat ›</button>');
    d.innerHTML = h + '</div>'; ikatLama(d);
    var ik = d.querySelector("[data-ikut]"); if (ik) ik.onchange = function () { S.ikut[S.data.tanggal + "|" + x.row] = ik.checked; ikutLama(x, ik.checked); tulis(K_HARI, S.data); render(); };
    if (!tanpaPusat) {
      var b = d.querySelectorAll(".step button");
      b[0].onclick = function () { catat(x, "sisa", x.sisa == null ? 0 : Math.max(0, x.sisa - 1), x.sisa == null ? x.nama + " habis" : undefined); };
      b[1].onclick = function () { if (x.sisa != null && x.sisa >= (x.kirim || 0)) GERAK.kartu[x.row] = "tolak"; catat(x, "sisa", Math.min(x.kirim || 0, (x.sisa || 0) + 1)); };
      ketik(d, function (n) { if (n > (x.kirim || 0)) GERAK.kartu[x.row] = "tolak"; catat(x, "sisa", Math.min(n, x.kirim || 0), x.nama + " sisa " + Math.min(n, x.kirim || 0)); });
      // Selama diketik, jumlah dan tombol Bayar di bawahnya langsung ikut. Angkanya baru dicatat waktu selesai mengetik atau waktu tombolnya dipencet.
      var ki = d.querySelector(".step input");
      ki.oninput = function () {
        var n = parseInt(ki.value.replace(/\D/g, ""), 10), dulu = x.sisa, sb = d.querySelector(".sb"), baru;
        x.sisa = isNaN(n) ? dulu : Math.min(n, x.kirim || 0); baru = rowSisa(x, sendiri).querySelector(".sb"); x.sisa = dulu;
        if (sb && baru) d.replaceChild(baru, sb);
      };
    }
    // Dipencet waktu masih mengetik: angka sisanya dicatat dulu, baru dibayar
    var isiSisa = x.sisa, catatSisa = function () { var e = document.activeElement; if (e && e.tagName === "INPUT") e.blur(); if (x.sisa !== isiSisa) catat(x, "sisa", isiSisa); };
    var tetapBuka = function () { S.buka = S.buka || {}; S.buka[kunci] = 1; };   // tinggi kartu tidak berubah sesudah dipencet, supaya pencetan berikutnya tidak kena mitra lain
    ikatSisaCabang(d, x, sc.L);
    ikatKr(d, x);
    ikatKrLama(d, x);
    d.querySelectorAll(".pay:not([disabled]),.pay-kini").forEach(function (p) { p.onclick = function () { if ("kini" in p.dataset && !setujuUang(x.nama, c.bayar) || !setujuIkut(x.nama, c.bayar, x.ikut)) return; tetapBuka(); catatSisa(); catat(x, "bayar", null, c.bayar < 0 ? x.nama + " bayar kurangnya " + rp(-c.bayar) : x.nama + " dibayar " + rp(c.bayar), "kini" in p.dataset); }; });
    var t = d.querySelector(".hold:not([data-batal]):not(.pay-kini)"); if (t) t.onclick = function () { tetapBuka(); catatSisa(); catat(x, "tahan", null, c.bayar < 0 ? rp(-c.bayar) + " dipotong dari setoran besok" : x.nama + " ditahan ke besok"); };
    var u = d.querySelector("[data-batal]"); if (u) u.onclick = function () {
      if (confirm(bayar ? "Yakin batalkan pembayaran " + x.nama + " " + rp(Math.abs(c.bayar)) + "?\n\nKartunya balik jadi belum dibayar." : "Yakin batalkan \"Belum diambil\" " + x.nama + "?")) catat(x, "batal", null, x.nama + " dibatalkan");
    };
    ikatSalinChat(d);
    ikatLaporan(d, x);
    return d;
  }
  // Uang hari ini cuma boleh berkurang karena setoran hari lalu kalau orangnya menyetujui
  function setujuUang(siapa, n) { return confirm((n < 0 ? "Uang dari " + siapa + " " + rp(-n) + " masuk ke uang hari ini?" : "Bayar " + siapa + " " + rp(n) + " pakai uang hari ini?") + "\n\nUang yang harus ada hari ini " + (n < 0 ? "bertambah " : "berkurang ") + rp(Math.abs(n)) + "." + (n < 0 ? "" : " Kalau uangnya sudah dikasih sebelumnya, pilih Batal lalu pencet \"Sudah dibayar\".")); }
  // Centang "Sekalian yang kemarin" rawan kepencet, jadi ditanya sekali lagi waktu dibayar
  function setujuIkut(siapa, n, ikut) { return !ikut || confirm("Yakin bayar " + siapa + " " + rp(n) + ", termasuk yang kemarin " + rp(ikut) + "?\n\nYang kemarin ikut diambil dari uang hari ini. Kalau mau bayar yang hari ini saja, pencet Batal lalu lepas centangnya."); }
  // Tombol bayar tunai. Kartu hari lalu punya dua: sudah dikasih dulu dan baru dicatat sekarang, atau pakai uang hari ini.
  function tombolBayar(rpB) {
    if (S.data.tanggal >= (S.data.hariIni || S.data.tanggal)) return '<div class="acts"><button type="button" class="pay">Bayar ' + rp(rpB) + '</button><button type="button" class="hold">Belum diambil</button></div>';
    return '<button type="button" class="pay">Sudah dibayar ' + rp(rpB) + '</button><button type="button" class="hold pay-kini" data-kini>Bayar pakai uang hari ini</button><button type="button" class="hold">Belum diambil</button>';
  }
  // Pesanan pembeli yang masuk setoran baris ini di tanggal yang dibuka (dari data menu Pesanan)
  function psnDi(x) {
    var t = S.data && S.data.tanggal, L = [];
    ((PS.data || {}).pesanan || []).forEach(function (o) {
      if (o.status === "Batal") return;
      (o.masuk || []).forEach(function (m) {
        if (+m.row !== +x.row || String(m.tgl).slice(0, 10) !== t) return;
        var sel = +m.selisih || 0, jml = m.qty * x.harga + sel;
        L.push({ o: o, qty: m.qty, sel: sel, rp: jml, satuan: m.qty ? Math.round(jml / m.qty) : 0 });
      });
    });
    return { L: L, qty: L.reduce(function (a, p) { return a + p.qty; }, 0), sel: L.reduce(function (a, p) { return a + p.sel; }, 0), rp: L.reduce(function (a, p) { return a + p.rp; }, 0) };
  }
  // Data pesanan untuk kartu Sisa: dimuat diam-diam sekali per tanggal (tanpa pesan error)
  function muatPsnSisa() {
    if (PS.busy || PS.sisaT === S.data.tanggal) return;
    PS.sisaT = S.data.tanggal;
    if (!PS.data) { var c = baca(P_SIMPAN + "c.pesanan"); if (c) PS.data = c; }
    api("pesanan", {}).then(function (res) { if (res && res.ok) { PS.data = res; tulis(P_SIMPAN + "c.pesanan", res); renderLatar(); } }).catch(function () { PS.sisaT = null; });
  }
  // No WA mitra (nama orang, tanpa "(produk)"): dari katalog produk (semua petugas) atau data Kelola (owner). Kosong = belum ada nomor.
  function waOrang(nama) {
    nama = String(nama || "").replace(/\s*\(.*\)\s*$/, "").trim();
    if (!PR.data) { var c = baca(P_SIMPAN + "c.produk"); if (c) PR.data = c; else if (!PR.busy && !waOrang.coba && S.sesi && S.sesi.peran !== "cabang") { waOrang.coba = true; muatProduk(); } }
    var m = ((PR.data && PR.data.mitra) || []).filter(function (x) { return x.nama === nama && x.wa; })[0];
    if (!m && K.data) m = (K.data.mitra || []).filter(function (x) { return x.nama.replace(/\s*\(.*\)\s*$/, "").trim() === nama && x.wa; })[0];
    return m ? linkWa(m.wa) : "";
  }
  // Tombol chat ke mitra: ada nomor WA = langsung buka WA dengan pesan terisi; belum ada nomor = salin teks
  function tombolChat(nama, teks, label) {
    var u = waOrang(nama), nm = String(nama || "").replace(/\s*\(.*\)\s*$/, "").trim();
    return u ? '<a class="wa-btn" style="text-align:center" target="_blank" rel="noopener" href="' + esc(waTeks(u, teks)) + '">Kirim ' + label + ' ke WA ' + esc(nm) + '</a>'
             : '<button type="button" class="wa-btn" data-cm="' + encodeURIComponent(teks) + '" data-ke="' + esc(nm) + '">Salin ' + label + ' ke ' + esc(nm) + '</button>';
  }
  function ikatSalinChat(box) {
    box.querySelectorAll("[data-cm]").forEach(function (b) { b.onclick = function () { salinTeks(decodeURIComponent(b.dataset.cm), "Pesan tersalin. Tempel di chat WA " + b.dataset.ke + " (no WA-nya belum ada di data mitra)."); }; });
  }
  function sapaMitra(m) { return /^(bu|ibu|pa|pak|teh|aa|a|mas|mbak|kak|om|neng|kang|mang|bi|ceu)\b/i.test(m) ? m : "Kak " + m; }
  // Chat WA ke mitra: setoran titipan + pesanan hari itu dalam satu pesan (L = produk-produk satu mitra)
  function chatSetoran(L) {
    var nama = L[0].nama.replace(/\s*\(.*\)\s*$/, "").trim(), banyak = L.length > 1, baris = [], total = 0, st = [];
    L.forEach(function (x) {
      var c = hitung(x), ps = psnDi(x), kl = krLama(x), lama = (x.saldo || 0) - (x.cabang || 0) - ps.sel + kl.potong, pr = banyak ? (x.nama.match(/\(([^)]*)\)\s*$/) || [0, x.nama])[1] + ": " : "";
      var rc = rinciCab(x), tp = rc.ok.length ? PUSAT + " · " : "";
      if (c.laku == null && !rc.ok.length) return;
      var titip = c.laku == null ? 0 : c.laku - (c.laku >= ps.qty ? ps.qty : 0);
      if (titip) baris.push("• " + pr + tp + "Setoran titipan laku " + titip + " × " + rp(x.harga) + " = " + rp(titip * x.harga));
      if (c.laku != null && c.laku >= ps.qty) ps.L.forEach(function (p) { baris.push("• " + pr + "Pesanan " + p.o.nama + " " + p.qty + " × " + rp(p.satuan) + " = " + rp(p.rp)); });
      if (rc.ok.length) rc.ok.forEach(function (r) { baris.push("• " + pr + labelCab(r) + " = " + rp(r.rp)); });
      else if (x.cabang) baris.push("• " + pr + "Laku di cabang = " + rp(x.cabang));
      if (lama) baris.push("• " + pr + (lama > 0 ? "Belum diambil sebelumnya" : "Potongan packaging sebelumnya") + " = " + rp(lama));
      if (kl.potong) baris.push("• " + pr + kl.nama + " = " + rp(-kl.potong));
      if (kl.tunda) baris.push("• " + pr + kl.nama + " " + rp(kl.tunda) + " belum dipotong, ikut pembayaran berikutnya");
      if (c.pk) baris.push("• " + pr + "Packaging diambil pagi = " + rp(-c.pk));
      if (c.kres) baris.push("• " + pr + "Kresek minggu ini = " + rp(-c.kres));
      total += c.bayar; st.push(x.status);
    });
    var ket = L[0].tipe === "transfer" ? "Ditransfer ya." : st.every(function (s) { return s === "Lunas Cash"; }) ? "Sudah dibayar cash ✓" : "Bisa diambil di lapak ya.";
    return "Halo " + sapaMitra(nama) + ", punten 🙏\nRincian " + tglPanjang(S.data.tanggal) + " dari *Pusat Jajanan Aa Jidun*:\n\n" + baris.join("\n") +
      "\n\n*Total " + (total < 0 ? "kurang " + rp(-total) : rp(total)) + "*\n" + ket + "\n\nKalau ada yang beda dengan catatan, kabari ya. Hatur nuhun 🙏";
  }
  // Jalan pintas (owner & petugas): dari kartu mitra langsung ke Laporan mitra (minggu ini) dengan kartu Bayar terbuka
  function tombolLaporan(x) {
    if (!S.sesi || S.sesi.peran === "cabang") return "";
    return '<button type="button" class="btn-s ke-lap" aria-label="Laporan dan bayar ' + esc(x.nama) + '">' + (x.tipe === "transfer" ? "Bayar" : "Laporan") + ' ›</button>';
  }
  function ikatLaporan(d, x) {
    var b = d.querySelector(".ke-lap"); if (!b) return;
    b.onclick = function () { U.nama = x.nama.replace(/\s*\(.*\)\s*$/, "").trim(); U.mode = "minggu"; U.dari = ""; U.sampai = ""; U.q = ""; S.tab = "ubah"; keAtas(); muatUbah(); };
  }
  function rowGrup(L) {
    var d = document.createElement("div"), nama = L[0].nama.replace(/\s*\(.*\)\s*$/, "");
    var c = L.map(function (x) { return hitung(x); }), tot = c.reduce(function (a, k) { return a + k.bayar; }, 0);
    var belumIsi = L.some(function (x, i) { return x.kirim && c[i].laku == null; });
    var tf = L[0].tipe === "transfer", buka = tf ? [] : L.filter(function (x, i) { return !x.status && c[i].bayar > 0; });
    d.className = "m grup" + (buka.length ? "" : " done");
    var h = '<div class="mh"><b>' + noTag(L[0].nomor) + 'Total ' + esc(nama) + '</b><span class="tag">' + L.length + ' produk</span>' + tombolLaporan(L[0]) + '</div><div class="calc">';
    L.forEach(function (x, i) { h += '<div class="r"><span>' + esc(x.nama) + (x.status ? ' · ' + esc(x.status === "Lunas Cash" ? "dibayar" : x.status === "Belum Bayar" ? "ditahan" : x.status) : '') + '</span><span>' + (c[i].laku == null && x.kirim ? "–" : rp(c[i].bayar)) + '</span></div>'; });
    var perCab = {}; L.forEach(function (x) { rinciCab(x).ok.forEach(function (r) { var n = namaCab(r.cabang); perCab[n] = (perCab[n] || 0) + (r.rp || 0); }); });
    Object.keys(perCab).forEach(function (n) { h += '<div class="r"><span class="hint">termasuk ' + esc(n) + '</span><span class="hint">' + rp(perCab[n]) + '</span></div>'; });
    h += '<div class="r tot"><span>' + (tf ? "Total transfer" : "Bayar semua") + '</span><span>' + rp(Math.max(tot, 0)) + '</span></div></div>';
    if (belumIsi) h += '<p class="hint">Isi sisa semua produk dulu, baru totalnya lengkap.</p>';
    else if (tf) h += '<p class="hint">Ditransfer sekaligus. Centang di daftar Transfer di atas.</p>';
    else if (buka.length) {
      var jml = buka.reduce(function (a, x) { return a + hitung(x).bayar; }, 0);
      h += tombolBayar(jml);
    } else h += '<p class="hint">Semua produk sudah diproses.</p>';
    var adaPsn = L.some(function (x) { return psnDi(x).qty; });
    if (!belumIsi && (adaPsn || Object.keys(perCab).length)) h += tombolChat(nama, chatSetoran(L), adaPsn ? "chat setoran + pesanan" : "rincian setoran");
    d.innerHTML = h;
    d.querySelectorAll(".pay,.pay-kini").forEach(function (p) { p.onclick = function () { if ("kini" in p.dataset && !setujuUang(nama, jml) || !setujuIkut(nama, jml, buka.reduce(function (a, x) { return a + (x.ikut || 0); }, 0))) return; buka.forEach(function (x, i) { catat(x, "bayar", null, i === buka.length - 1 ? nama + " dibayar semua " + rp(jml) : null, "kini" in p.dataset); }); }; });
    var t = d.querySelector(".hold:not(.pay-kini)"); if (t) t.onclick = function () { buka.forEach(function (x, i) { catat(x, "tahan", null, i === buka.length - 1 ? nama + " ditahan ke besok" : null); }); };
    ikatSalinChat(d);
    ikatLaporan(d, L[0]);
    return d;
  }
  function potongHariIni(nama, cara) {
    return (((S.data || {}).pkg || {}).hariIni || []).filter(function (e) { return e.nama === nama && e.cara === cara; })
      .reduce(function (a, e) { return a + e.total; }, 0);
  }
  function kotak(v, label) { return '<input type="text" inputmode="numeric" pattern="[0-9]*" placeholder="–" aria-label="' + esc(label) + '" value="' + (v == null ? "" : v) + '">'; }
  function ketik(d, set, lanjut) {   // lanjut: dijalankan setelah Enter
    var inp = d.querySelector(".step input") || d.querySelector("input");
    inp.onfocus = function () { inp.select(); };
    inp.onkeydown = function (e) { if (e.key !== "Enter") return; e.preventDefault(); inp.blur(); if (lanjut) lanjut(); };
    // change terjadi di tengah pindah fokus: gambar ulangnya ditunda sebentar (focusout), supaya tombol atau kotak yang sedang dipencet tidak keburu hilang
    inp.onchange = function () { var n = parseInt(inp.value.replace(/\D/g, ""), 10); S.pindah = true; setTimeout(function () { S.pindah = false; }, 0); setTimeout(function () { if (S.tunda && !sedangKetik()) render(); }, 320); if (isNaN(n)) { S.tunda = true; } else set(n); };
  }

  // Harga setor turun ke 8.000: owner yang memutuskan kreseknya dibebasin atau nggak (server 33)
  function kartuTanyaKresek(L) {
    if (!L || !L.length) return "";
    var t = L[0];
    return '<div class="banner kr-tanya" role="group" aria-label="Pertanyaan kresek"><b>' + (t.pusat ? "Kresek " + esc(t.nama) + " dipotong lagi?" : "Bebasin " + esc(t.nama) + " dari kresek?") + '</b>' +
      '<p style="margin:4px 0 10px">Setornya ' + (t.pusat ? "naik" : "turun") + ' dari ' + rp(t.dari) + ' ke ' + rp(t.ke) + '.' + (L.length > 1 ? ' Masih ada ' + (L.length - 1) + ' pertanyaan lagi.' : '') + '</p>' +
      (!t.pusat && t.lama > 0 ? '<label class="sepakat" style="padding:0 0 12px;background:none"><input type="checkbox" id="kt-lama"' + (S.ktLama === t.nama ? " checked" : "") + '> Hapus juga kresek lama yang belum dipotong, ' + rp(t.lama) + '</label>' : '') +
      '<div class="ps-act"><button type="button" class="btn-s" data-kt="1">' + (t.pusat ? "Tetap bebas" : "Bebasin") + '</button><button type="button" class="btn-s" data-kt="0">' + (t.pusat ? "Potong lagi" : "Tetap dipotong") + '</button></div></div>';
  }
  function ikatTanyaKresek() {
    var cb = document.getElementById("kt-lama"); if (cb) cb.onchange = function () { S.ktLama = cb.checked ? S.data.kresekTanya[0].nama : null; };   // tahan gambar ulang
    document.querySelectorAll("[data-kt]").forEach(function (b) { b.onclick = function () {
      var t = S.data.kresekTanya[0], ya = b.dataset.kt === "1", c = document.getElementById("kt-lama"), lama = ya && !!c && c.checked;
      if (lama && !confirm("Yakin hapus kresek lama " + t.nama + " " + rp(t.lama) + "? Nggak akan dipotong dari mitranya.")) return;
      kirimKelola("kelolaKresekPusat", { nama: t.nama, pusat: ya, hapusLama: lama }, ya ? t.nama + " bebas kresek" : "Kresek " + t.nama + " tetap dipotong");
      document.querySelectorAll("[data-kt]").forEach(function (x) { x.disabled = true; });
    }; });
  }

  function viewApp(a) {
    var D = S.data, owner = S.sesi.peran === "owner";
    var n = S.antre.length;
    // Kepala: judul layar, tanggal (dipencet = ganti), status kirim, ringkasan. Navigasi 5 tombol di bawah; menu lain, akun, dan Keluar di lembar "Lainnya"
    var ic = function (n) { return '<svg aria-hidden="true"><use href="#i-' + n + '"/></svg>'; };
    var JUDUL = { pagi: "Barang masuk", sisa: "Sisa & bayar", rekap: "Rekap", kas: "Kas", tugas: "Tugas", ubah: "Laporan mitra", pkg: "Packaging", buku: "Buku packaging", produk: "Produk", psn: "Pesanan", absen: "Absen", cabang: "Cabang", lap: "Laporan", kelola: "Kelola" };
    var h = '<header class="kp"><div class="kp1"><div class="kp-j"><h1>' + (JUDUL[S.tab] || "Lapak") + '</h1><div class="kp-l">' + (D ? '<label class="kp-t">' + tglPanjang(D.tanggal) + (D.kresek ? " · tutup buku" : "") + '<span aria-hidden="true">▾</span><input type="date" id="tgl" value="' + D.tanggal + '" aria-label="Tanggal"></label>' : '') +
      '<span role="status" class="kp-s' + (S.offline ? " wait" : "") + '"><i></i><span>' + (n ? (S.offline ? n + " tertunda" : "Mengirim…") : S.offline ? "Tanpa sinyal" : S.muat ? "Memuat…" : "Terkirim") + '</span></span></div></div>' + tombolHariIni() +
      '<button type="button" class="kp-b" id="muat" aria-label="Muat ulang">' + ic("refresh") + '</button></div><div class="kp2" id="ringkas"></div></header><div class="isi">';
    var akun = '<div class="akun"><span><b>' + esc(S.sesi.nama) + '</b><small>Lapak Aa Jidun · v' + VERSI_NO + '</small></span><button type="button" class="btn-s" id="keluar">' + ic("logout") + 'Keluar</button></div>';
    h += bannerVersi();
    if (S.offline) h += '<div class="banner">Sinyal putus. Input tetap bisa' + (n ? ", " + n + " data terkirim sendiri waktu sinyal kembali." : ".") + '</div>';
    if (D && D.tanggal !== D.hariIni) h += '<div class="banner">Kamu sedang membuka tanggal ' + esc(D.sheet) + ', bukan hari ini.</div>';
    if (S.pesan) h += '<div class="banner">' + esc(S.pesan) + '</div>';
    if (owner && D) h += kartuTanyaKresek(D.kresekTanya);
    if (!D) { a.innerHTML = h + (S.offline ? '<p class="hint">Belum ada data tersimpan di HP ini. Sambungkan internet dulu.</p>' : '<div class="list">' + kerangka(4) + '</div>') + akun; ikatAtas(); return; }
    var UTAMA = [["pagi", "Masuk", "sun"], ["sisa", "Sisa", "coins"], ["rekap", "Rekap", "table"], ["kas", "Kas", "wallet"]];
    var LAIN = [["tugas", "Tugas", "clip", "catatan & tugas"], ["ubah", "Laporan mitra", "table", "lihat, ubah & bayar"], ["pkg", "Packaging", "box", "stok · kresek"], ["buku", "Buku packaging", "wallet", "cash · rekening · tukar"], ["produk", "Produk", "tag", "katalog · WA"], ["psn", "Pesanan", "bag", "pembeli"], ["absen", "Absen", "cal", "gaji"], ["cabang", "Cabang", "store", "setor & terima"]]
      .concat(owner ? [["lap", "Laporan", "chart", "khusus owner"]] : []).concat([["kelola", "Kelola", "gear", "mitra · harga"], ["link", "Link", "link", "laporan mitra"]]);
    if (!T.data && !T.busy && !T.pesan) setTimeout(muatTugas, 0);
    var diLain = !UTAMA.some(function (u) { return u[0] === S.tab; }), belum = S.data.mitra.filter(function (x) { return x.kirim && x.sisa == null; }).length;
    h += '<nav class="bnav" aria-label="Menu utama">' + UTAMA.map(function (u) { return '<button type="button" id="t-' + u[0] + '" class="' + (S.tab === u[0] && !S.lainnya ? "on" : "") + '"' + (S.tab === u[0] ? ' aria-current="page"' : '') + '>' + ic(u[2]) + u[1] + (u[0] === "rekap" && belum ? '<span class="nb">' + belum + '</span>' : u[0] === "kas" && kasTelat() ? '<span class="nb">' + kasTelat() + '</span>' : '') + '</button>'; }).join("") +
      '<button type="button" id="t-lain" class="' + (diLain || S.lainnya ? "on" : "") + '" aria-expanded="' + !!S.lainnya + '">' + ic("grid") + 'Lainnya' + (tugasBelum() ? '<span class="nb">' + tugasBelum() + '</span>' : '') + '</button></nav>' +
      '<div class="lain' + (S.lainnya ? " buka" : "") + '"><div class="scrim" id="lain-tutup"></div><div class="sheet" role="dialog" aria-label="Menu lainnya"><div class="grab"></div><b>Menu lainnya</b><div class="mgrid">' +
      LAIN.map(function (l) { return '<button type="button" id="t-' + l[0] + '" class="mi' + ((S.tab === l[0] && !(l[0] === "kelola" && K.sub === "link")) || l[0] === "link" && S.tab === "kelola" && K.sub === "link" ? " on" : "") + '">' + ic(l[2]) + l[1] + (l[0] === "tugas" && tugasBelum() ? ' <span class="nb">' + tugasBelum() + '</span>' : '') + '<small>' + l[3] + '</small></button>'; }).join("") +
      // Brosur: halaman terpisah (brosur.html), dibuka di tab baru supaya aplikasi tetap terbuka
      '<a class="mi" href="brosur.html" target="_blank" rel="noopener" style="text-decoration:none">' + ic("img") + 'Brosur<small>kirim ke WA</small></a></div>' + akun + '</div></div>';
    var baruKas = S.tab === "kas" && S.tabLalu !== "kas", baruBuku = S.tab === "buku" && S.tabLalu !== "buku"; S.tabLalu = S.tab;
    if (baruBuku && PK.data && !PK.busy) setTimeout(muatBuku, S.antre.length ? 1500 : 0);   // penjualan yang baru dicatat dikirim dulu
    if (S.tab === "buku") { a.innerHTML = h + '<div id="buku" class="list"></div>'; ikatTab(); ikatAtas(); viewBuku(document.getElementById("buku")); return; }
    if (S.tab === "pkg") { a.innerHTML = h + '<div id="pkg" class="list"></div>'; ikatTab(); ikatAtas(); viewPkg(document.getElementById("pkg")); return; }
    if (S.tab === "tugas") { a.innerHTML = h + '<div id="tugas" class="list"></div>'; ikatTab(); ikatAtas(); viewTugas(document.getElementById("tugas")); return; }
    if (S.tab === "ubah") { a.innerHTML = h + '<div id="ubah" class="list"></div>'; ikatTab(); ikatAtas(); viewUbah(document.getElementById("ubah")); return; }
    if (S.tab === "rekap") { a.innerHTML = h + '<div id="rekap" class="list"></div>'; ikatTab(); ikatAtas(); viewRekap(document.getElementById("rekap")); return; }
    if (S.tab === "psn") { a.innerHTML = h + '<div id="psn" class="list"></div>'; ikatTab(); ikatAtas(); viewPesanan(document.getElementById("psn")); return; }
    if (baruKas && KS.data && !KS.busy && KS.tgl === S.data.tanggal) setTimeout(muatKas, 0);   // baru dibuka: bayaran dan sisa yang dicatat di menu lain ikut dihitung
    if (S.tab === "kas") { a.innerHTML = h + '<div id="kas" class="list"></div>'; ikatTab(); ikatAtas(); viewKas(document.getElementById("kas")); return; }
    if (S.tab === "lap" && owner) {
      // Laporan: Pusat dan Cabang dipisah, satu menu
      a.innerHTML = h + '<div class="who-k lp-bag">' + [["pusat", "Pusat"], ["cabang", "Cabang"]].map(function (x) { return '<button type="button" data-lpb="' + x[0] + '" class="' + ((LP.bagian || "pusat") === x[0] ? "on" : "") + '">' + x[1] + '</button>'; }).join("") + '</div><div id="lap" class="list"></div>';
      ikatTab(); ikatAtas();
      a.querySelectorAll("[data-lpb]").forEach(function (b) { b.onclick = function () { LP.bagian = b.dataset.lpb; render(); }; });
      if (LP.bagian === "cabang" && window.LapakCabang && LapakCabang.laporan) LapakCabang.laporan(document.getElementById("lap"), alat());
      else viewLaporan(document.getElementById("lap"));
      return;
    }
    if (S.tab === "produk") { a.innerHTML = h + '<div id="produk" class="list"></div>'; ikatTab(); ikatAtas(); viewProduk(document.getElementById("produk")); return; }
    if (S.tab === "absen") { a.innerHTML = h + '<div id="absen" class="list"></div>'; ikatTab(); ikatAtas(); viewAbsen(document.getElementById("absen")); return; }
    if (S.tab === "kelola") { a.innerHTML = h + '<div id="kelola" class="list"></div>'; ikatTab(); ikatAtas(); viewKelola(document.getElementById("kelola")); return; }
    if (S.tab === "cabang") { a.innerHTML = h + '<div id="cabang" class="list"></div>'; ikatTab(); ikatAtas(); if (window.LapakCabang) LapakCabang.pusat(document.getElementById("cabang"), alat()); return; }
    if (S.tab === "sisa") h += '<div id="tf"></div><div id="lm"></div>';
    h += '<div class="prog" id="prog"></div><div class="qbox"><div class="qb">' + ic("cari") + '<input type="search" id="q" placeholder="' + (S.tab === "pagi" ? "Cari mitra" : "Cari mitra atau produk") + '" aria-label="Cari mitra pakai nama, nomor, atau produk" value="' + esc(S.q) + '"><button type="button" id="q-hapus" aria-label="Hapus pencarian">✕</button></div>' +
      (S.tab === "pagi" && (D.cabangAktif || []).some(function (c) { return !c.terima; }) ? '<button type="button" id="cab-mode" class="' + (S.modeCab ? "on" : "") + '" aria-pressed="' + !!S.modeCab + '" aria-label="Isi barang untuk cabang">' + ic("store") + 'Cabang</button>' : '') + '</div>' + '<div class="who-k rk-f sar" id="saring"></div>' + '<div class="list" id="list"></div>';
    a.innerHTML = h;
    ikatAtas(); ikatTab();
    var q = document.getElementById("q"); q.oninput = function () { S.q = q.value; daftar(); };
    q.setAttribute("enterkeyhint", "go");
    q.onkeydown = function (e) {   // Enter di kotak cari: langsung ke kotak angka mitra yang ketemu
      if (e.key !== "Enter" || !S.q.trim()) return; e.preventDefault();
      var L = [].slice.call(document.querySelectorAll("#list .br .step input")), i = L.filter(function (z) { return !z.value; })[0] || L[0]; if (i) i.focus();
    };
    var mc = document.getElementById("cab-mode"); if (mc) mc.onclick = function () { S.modeCab = !S.modeCab; render(); };
    document.getElementById("q-hapus").onclick = function () { S.q = q.value = ""; daftar(); q.focus(); };
    daftar();
    if (S.tab === "sisa") { viewTransfer(document.getElementById("tf")); var lm = document.getElementById("lm"); lm.innerHTML = tombolLama(); ikatLama(lm); }
  }
  // Owner: daftar mitra transfer + jumlah + rekening, tinggal centang kalau sudah ditransfer
  function viewTransfer(box) {
    // Satu mitra beberapa produk (kode sama) = satu transfer: jumlahnya digabung, sekali centang untuk semua
    var G = {}, L = [];
    S.data.mitra.filter(function (x) { return x.tipe === "transfer"; }).forEach(function (x) {
      var c = hitung(x), rpx = c.laku != null ? c.bayar : x.tagihan, ok = x.status === "Lunas Transfer";
      if (!ok && !(rpx > 0)) return;
      var g = x.grup || x.nama, t = G[g];
      if (!t) { t = G[g] = { xs: [], rp: 0, ok: true, nama: x.nama.replace(/\s*\(.*\)\s*$/, "") }; L.push(t); }
      t.xs.push(x); t.rp += rpx; if (!ok) t.ok = false; if (!t.x || (!t.x.rek && x.rek)) t.x = x;
    });
    if (!L.length) { box.innerHTML = ""; return; }
    var sudah = L.filter(function (t) { return t.ok; }), sisa = L.filter(function (t) { return !t.ok; }).reduce(function (a, t) { return a + t.rp; }, 0);
    // Selama sisa belum lengkap, daftar transfer tertutup dulu supaya yang harus diisi langsung kelihatan. Sekali dipencet, ikut pilihan petugas.
    var tutup = S.tfTutup == null ? S.data.mitra.some(function (x) { return x.kirim && x.sisa == null; }) : S.tfTutup;
    var h = '<button type="button" class="tf-drop" id="tf-drop" aria-expanded="' + !tutup + '"><span class="tfj"><b>Transfer</b><small>' + (sudah.length < L.length ? (L.length - sudah.length) + " mitra lagi" : "semua sudah ✓") + '</small></span><b>' + rp(sisa) + '</b><span class="ar">▾</span></button>';
    if (!tutup) {
      h += '<div class="m tf-box"><div class="tf-bar"><i style="' + lebarGerak("tf", sudah.length / L.length * 100) + '"></i></div>';
      L.forEach(function (t, i) {
        var r = t.x.rek;
        h += '<label class="tf' + (t.ok ? " done" : "") + '"><input type="checkbox" data-tf="' + i + '"' + (t.ok ? " checked" : "") + '><span class="nm"><b>' + esc(t.xs.length > 1 ? t.nama : t.x.nama) + '</b>' +
          (t.xs.length > 1 ? '<small>' + t.xs.map(function (x) { return esc((x.nama.match(/\(([^)]*)\)\s*$/) || [0, x.nama])[1]); }).join(" + ") + '</small>' : '') + '<small>' +
          (r && r.no ? esc(r.bank) + " " + esc(r.no) + (r.an ? " a.n. " + esc(r.an) : "") + ' <button type="button" class="btn-s" data-salin="' + esc(r.no) + '">Salin</button>' : S.sesi.peran === "owner" ? "No rekening belum diisi di Kelola" : "No rekening cuma tampil di HP owner") +
          '</small></span><span class="amt">' + rp(t.rp) + '</span></label>';
      });
      h += '</div>';
    }
    box.innerHTML = h;
    box.querySelector("#tf-drop").onclick = function () { S.tfTutup = !tutup; viewTransfer(box); var b = box.querySelector(".tf-box"); if (b) b.classList.add("muncul"); };
    box.querySelectorAll("[data-tf]").forEach(function (c) {
      c.onchange = function () {
        var t = L[c.dataset.tf], ya = c.checked, xs = t.xs.filter(function (x) { return ya ? x.status !== "Lunas Transfer" : x.status === "Lunas Transfer"; });
        if (!ya && !confirm("Yakin batalkan transfer " + (t.xs.length > 1 ? t.nama : t.x.nama) + " " + rp(t.rp) + "?\n\nJadi belum ditransfer lagi.")) { c.checked = true; return; }
        xs.forEach(function (x, i) { catat(x, ya ? "transfer" : "batal", null, i === xs.length - 1 ? (t.xs.length > 1 ? t.nama : t.x.nama) + (ya ? " sudah ditransfer " + rp(t.rp) : " batal transfer") : null); });
      };
    });
    box.querySelectorAll("[data-salin]").forEach(function (b) {
      b.onclick = function (e) {
        e.preventDefault();
        var no = b.dataset.salin.replace(/\D/g, "");
        (navigator.clipboard ? navigator.clipboard.writeText(no) : Promise.reject()).then(function () { toast("No rekening " + no + " tersalin"); }, function () { toast("No rekening: " + no); });
      };
    });
  }
  function kerangka(n) {
    var h = ""; for (var i = 0; i < n; i++) h += '<div class="sk-card"><div class="sk" style="height:18px;width:55%"></div><div style="display:grid;grid-template-columns:1fr 52px 72px 52px;gap:8px"><div class="sk" style="height:14px;width:70%;align-self:center"></div><div class="sk" style="height:48px"></div><div class="sk" style="height:48px"></div><div class="sk" style="height:48px"></div></div></div>';
    return h;
  }
  function ikatTab() {
    ["pagi", "sisa", "rekap", "tugas", "ubah", "pkg", "buku", "produk", "psn", "kas", "absen", "cabang", "lap", "kelola", "link"].forEach(function (t) {
      var b = document.getElementById("t-" + t);
      if (b) b.onclick = function () {
        S.lainnya = false;
        if (t === "link") { K.sub = "link"; K.form = null; K.orang = null; t = "kelola"; } else if (t === "kelola" && K.sub === "link") K.sub = "mitra";
        if (S.tab !== t) { S.tab = t; S.urut = null; S.saring = null; S.buka = null; animasi(); keAtas(); }
        render();
      };
    });
    var l = document.getElementById("t-lain"); if (l) l.onclick = function () { S.lainnya = !S.lainnya; render(); };
    var c = document.getElementById("lain-tutup"); if (c) c.onclick = function () { S.lainnya = false; render(); };
  }

  /* ---------- Tugas karyawan: dari owner atau catatan sesama petugas; belum beres terbawa ke besok ---------- */
  var T = { data: null, busy: false, pesan: "", f: { untuk: "Semua", kapan: "hari", ulang: "Sekali" }, buka: false };
  function tugasBelum() { return T.data ? T.data.tugas.filter(function (t) { return !t.beres; }).length : 0; }
  function muatTugas() {
    muatCepat(T, "tugas", "tugas", {}, "Tidak ada sinyal untuk memuat tugas.", function (res) {
      // Pop-up sekali sehari waktu aplikasi pertama dibuka, kalau ada tugas yang belum beres
      var pertama = !T.sudahCek; T.sudahCek = true;
      if (pertama && baca(P_SIMPAN + "tugasPop") !== res.hariIni && (res.tugas.some(function (t) { return !t.beres; }) || rutin().some(function (r) { return r.telat; }))) { tulis(P_SIMPAN + "tugasPop", res.hariIni); setTimeout(popTugas, 300); }
    });
  }
  function centangTugas(t, ya) {
    if (!ya && !confirm("Yakin batalkan centang \"" + t.tugas + "\"?")) { render(); var pb = document.getElementById("tugasPop"); if (pb) isiPop(pb); return; }
    var lama = [t.beres, t.beresOleh, t.beresJam], jam = new Date(); t.beres = ya; t.beresOleh = ya ? S.sesi.nama : ""; t.beresJam = ya ? ("0" + jam.getHours()).slice(-2) + ":" + ("0" + jam.getMinutes()).slice(-2) : "";
    tulis(P_SIMPAN + "c.tugas", T.data); render(); var pp = document.getElementById("tugasPop"); if (pp) isiPop(pp);
    api("tugasSet", { op: ya ? "centang" : "batal", id: t.id }).then(function (res) {
      if (sesiHabis(res)) return;
      if (!res.ok) { t.beres = lama[0]; t.beresOleh = lama[1]; t.beresJam = lama[2]; toast(res.pesan); render(); } else toast(ya ? "Beres: " + t.tugas : "Centang dibatalkan");
    }).catch(function () { t.beres = lama[0]; t.beresOleh = lama[1]; t.beresJam = lama[2]; toast("Tidak ada sinyal, centang belum tersimpan."); render(); });
  }
  function barisTugas(t, kecil) {
    var dulu = t.jatuh < T.data.hariIni;
    return '<label class="tg' + (t.beres ? " done" : "") + '"><input type="checkbox" data-tc="' + t.id + '"' + (t.beres ? " checked" : "") + '><span><b>' + esc(t.tugas) + '</b>' +
      (t.untuk !== "Semua" ? ' <span class="tag">khusus ' + esc(t.untuk) + '</span>' : '') + (dulu && !t.beres ? ' <span class="tag rk-bad">dari ' + tglPendek(t.jatuh) + '</span>' : '') +
      '<small class="hint">' + (t.ket ? esc(t.ket) + " · " : "") + (t.ulang === "Harian" ? "setiap hari · " : t.ulang === "Mingguan" ? "setiap minggu · " : "") + 'dari ' + esc(t.oleh) +
      (t.beres ? ' · beres oleh ' + esc(t.beresOleh) + (t.beresJam ? " " + esc(t.beresJam) : "") : '') + '</small></span>' +
      (!kecil && t.bisaHapus ? '<button type="button" class="btn-s" data-th="' + t.id + '" aria-label="Hapus tugas ' + esc(t.tugas) + '">✕</button>' : '') + '</label>';
  }
  function ikatCentang(box) {
    box.querySelectorAll("[data-tc]").forEach(function (c) { c.onchange = function () { var t = T.data.tugas.filter(function (x) { return x.id === c.dataset.tc; })[0]; if (t) centangTugas(t, c.checked); }; });
  }
  function isiPop(d) {
    var L = T.data ? T.data.tugas.filter(function (t) { return !t.beres || t.beresOleh === S.sesi.nama; }) : [];
    d.querySelector(".tg-list").innerHTML = rutin().map(barisRutin).join("") + L.map(function (t) { return barisTugas(t, true); }).join("") || '<p class="hint">Semua tugas sudah beres 👍</p>';
    ikatCentang(d); ikatRutin(d);
  }
  /* ---------- Hari ini: kerjaan rutin, tercentang sendiri dari isian aplikasi. Barisnya dipencet = ke tempat ngisinya. ---------- */
  // jam = mulai jam berapa ditandai kalau masih kosong (sebelum itu wajar kosong)
  function rutin() {
    var D = S.data; if (!D || D.tanggal !== D.hariIni || !S.sesi) return [];
    var M = D.mitra, setor = M.filter(function (x) { return x.kirim; }), belumSisa = setor.filter(function (x) { return x.sisa == null; }), nanti = M.filter(function (x) { return !x.kirim && !cabBawa(x) && x.kemarin; });
    var tk = T.data && T.data.hariIni === D.hariIni ? T.data : null, kt = KS.data && KS.tgl === D.tanggal ? kasTampil().kas : null, kas = function (f) { return kt ? kt[f] != null : !!(tk && tk.kas[f]); };
    var orang = A.data ? A.data.karyawan.filter(function (k) { return k.status !== "Nonaktif"; }) : [], hadir = orang.filter(function (k) { return (A.data.absen[k.nama] || {})[D.hariIni]; }).length, jam = new Date().getHours();
    var R = [
      { id: "absen", nama: "Absen tim", ok: orang.length > 0 && hadir === orang.length, ket: A.data ? hadir + " dari " + orang.length + " orang" : "", jam: 0, tab: "absen" },
      { id: "m", nama: "Modal pagi", ok: kas("m"), jam: 0, tab: "kas", ke: "ks-m" },
      { id: "masuk", nama: "Barang masuk", ok: setor.length > 0 && (!nanti.length || jam >= 12), ket: setor.length + " mitra" + (nanti.length ? ", " + nanti.length + " belum datang" : ""), jam: 0, tab: "pagi", f: nanti.length ? "belum" : "" },
      { id: "c1", nama: "Batch 1", ok: kas("c1"), jam: 12, tab: "kas", ke: "ks-c1" },
      { id: "sisa", nama: "Isi sisa semua mitra", ok: setor.length > 0 && !belumSisa.length, ket: belumSisa.length ? "Belum: " + belumSisa.slice(0, 3).map(function (x) { return x.nama; }).join(", ") + (belumSisa.length > 3 ? " +" + (belumSisa.length - 3) : "") : "", jam: 12, tab: "sisa", f: belumSisa.length ? "isi" : "" },
      { id: "c2", nama: "Batch 2", ok: kas("c2"), jam: 15, tab: "kas", ke: "ks-c2" },
      { id: "q", nama: "Total QRIS", ok: kas("q"), jam: 15, tab: "kas", ke: "ks-q" },
      { id: "tas", nama: "Hitung uang hari ini", ok: kas("tas"), jam: 15, tab: "kas", ke: "ks-tas" }];
    if (tk) R.push({ id: "psn", nama: "Pesanan besok dikonfirmasi mitra", ok: !tk.psnBaru, ket: tk.psnBaru ? tk.psnBaru + " pesanan masih Baru" : "", jam: 0, tab: "psn" });
    R.forEach(function (r) { r.telat = !r.ok && jam >= r.jam && (r.tab === "kas" ? !!(kt || tk && r.id !== "q") : r.tab !== "absen" || !!A.data); });   // belum termuat = belum tahu, jangan ditandai
    return R;
  }
  function kasTelat() { return rutin().filter(function (r) { return r.tab === "kas" && r.telat; }).length; }
  function barisRutin(r) {
    return '<button type="button" class="tg rt' + (r.ok ? " done" : "") + '" data-rt="' + r.id + '"><i class="rt-c" aria-hidden="true">' + (r.ok ? "✓" : "") + '</i><span><b>' + esc(r.nama) + '</b>' + (r.ket ? '<small class="hint">' + esc(r.ket) + '</small>' : '') + '</span><em class="' + (r.ok ? "st-ok" : r.telat ? "st-wt" : "") + '">' + (r.ok ? "Beres" : r.telat ? "Belum" : "Nanti") + '</em><i class="ke" aria-hidden="true">›</i></button>';
  }
  function ikatRutin(box) {
    box.querySelectorAll("[data-rt]").forEach(function (b) { b.onclick = function () {
      var r = rutin().filter(function (z) { return z.id === b.dataset.rt; })[0], p = document.getElementById("tugasPop"); if (p) p.remove(); if (!r) return;
      S.tab = r.tab; S.lainnya = false; S.urut = null; S.saring = null; S.buka = null; S.q = ""; animasi(); keAtas(); render();
      var f = r.f && document.querySelector('[data-sf="' + r.f + '"]'); if (f) f.click();
      if (r.ke) keIsian(r.ke, 12);
    }; });
  }
  function keIsian(id, n) {   // Kas mungkin masih dimuat: dicoba sebentar-sebentar, paling lama 3 detik
    var e = document.getElementById(id); if (S.tab !== "kas" || !n) return;
    if (!e) return void setTimeout(function () { keIsian(id, n - 1); }, 250);
    var k = e.closest(".kas-k"); if (k && k.scrollIntoView) k.scrollIntoView({ block: "center" }); if (!e.value) e.focus();
  }
  // Isian Kas dan absen dibaca diam-diam supaya daftar Hari ini benar di semua layar. Gagal = pakai yang terakhir.
  function muatRutin() {
    var t = S.data && S.data.tanggal; if (!t || t !== S.data.hariIni || !S.sesi || S.sesi.peran === "cabang") return;
    if (!KS.busy) api("kas", { tanggal: t }).then(function (res) { if (res && res.ok && !KS.busy && S.data && S.data.tanggal === t) { KS.data = res; KS.tgl = t; KS.pesan = ""; tulis(P_SIMPAN + "c.kas." + t, res); renderLatar(); } }).catch(function () {});
    if (!A.busy) api("kelolaAbsen").then(function (res) { if (res && res.ok && !A.busy) { A.data = res; A.pesan = ""; renderLatar(); } }).catch(function () {});
  }
  function tombolHariIni() {
    var R = rutin(); if (!R.length) return "";
    var L = T.data ? T.data.tugas : [], ok = R.filter(function (r) { return r.ok; }).length + L.filter(function (t) { return t.beres; }).length;
    return '<button type="button" id="hari-ini" class="kp-h' + (R.some(function (r) { return r.telat; }) ? " ada" : "") + '" aria-label="Kerjaan hari ini, ' + ok + ' dari ' + (R.length + L.length) + ' beres"><span>Hari ini </span><b>' + ok + '/' + (R.length + L.length) + '</b></button>';
  }
  function popTugas() {
    if (document.getElementById("tugasPop")) return;
    var d = document.createElement("div"); d.id = "tugasPop"; d.className = "lain buka";
    d.innerHTML = '<div class="scrim" data-tt></div><div class="sheet" role="dialog" aria-label="Hari ini"><div class="grab"></div><b>Hari ini</b><div class="tg-list"></div>' +
      '<div class="acts"><button type="button" class="pay" data-tt>Tutup</button><button type="button" class="hold" id="tp-semua">Tambah tugas</button></div></div>';
    document.body.appendChild(d); isiPop(d);
    d.querySelectorAll("[data-tt]").forEach(function (b) { b.onclick = function () { d.remove(); }; });
    d.querySelector("#tp-semua").onclick = function () { d.remove(); S.tab = "tugas"; S.lainnya = false; keAtas(); render(); };
  }
  function viewTugas(box) {
    if (!T.data && !T.busy && !T.pesan) muatTugas();
    if (T.pesan) { box.innerHTML = '<div class="banner">' + esc(T.pesan) + ' <button type="button" class="btn-s" id="tg-ulang">Coba lagi</button></div>'; box.querySelector("#tg-ulang").onclick = muatTugas; return; }
    if (!T.data) { box.innerHTML = kerangka(2); return; }
    var D = T.data, L = D.tugas.slice().sort(function (a, b) { return (a.beres - b.beres) || (a.jatuh < b.jatuh ? -1 : 1); }), beres = L.filter(function (t) { return t.beres; }).length;
    var R = rutin(), rb = R.filter(function (r) { return r.ok; }).length, tot = L.length + R.length, ok = beres + rb;
    var h = '<div class="m"><div class="mh"><b class="big">Tugas hari ini</b><b>' + ok + '/' + tot + '</b></div><span class="tf-bar"><i style="width:' + (tot ? ok / tot * 100 : 0) + '%"></i></span></div>';
    h += '<div class="m"><div class="mh"><b>Tugas & catatan</b><small class="hint">centang kalau beres</small></div>' + (L.length ? L.map(function (t) { return barisTugas(t); }).join("") : '<p class="hint">Belum ada tugas. Tambah di bawah.</p>') + '</div>';
    h += '<div class="m"><div class="mh"><b>Rutin harian</b><small class="hint">tercentang sendiri</small></div>' + (R.map(barisRutin).join("") || '<p class="hint">Buka tanggal hari ini untuk melihatnya.</p>') + '</div>';
    var F = T.f, besok = geserHari(D.hariIni, 1);
    h += '<div class="m"><b>Tambah tugas / catatan untuk besok</b>' +
      '<input type="text" id="tg-teks" placeholder="mis. Belanja kresek ukuran 24, 2 pak" maxlength="120" aria-label="Tugas">' +
      '<input type="text" id="tg-ket" placeholder="Keterangan (boleh kosong)" maxlength="160" aria-label="Keterangan">' +
      '<div class="who-k"><span class="hint" style="align-self:center">Untuk</span>' + ["Semua"].concat(D.orang || []).map(function (n) { return '<button type="button" data-tu="' + esc(n) + '" class="' + (F.untuk === n ? "on" : "") + '">' + esc(n) + '</button>'; }).join("") + '</div>' +
      '<div class="who-k"><span class="hint" style="align-self:center">Kapan</span>' + [["hari", "Hari ini"], ["besok", "Besok"], ["tgl", "Pilih tanggal"]].map(function (x) { return '<button type="button" data-tk="' + x[0] + '" class="' + (F.kapan === x[0] ? "on" : "") + '">' + x[1] + '</button>'; }).join("") + '</div>' +
      (F.kapan === "tgl" ? '<label class="datepick">Tanggal<input type="date" id="tg-tgl" min="' + D.hariIni + '" value="' + (F.tgl || besok) + '"></label>' : '') +
      '<div class="who-k"><span class="hint" style="align-self:center">Diulang</span>' + [["Sekali", "Sekali"], ["Harian", "Setiap hari"], ["Mingguan", "Setiap minggu"]].map(function (x) { return '<button type="button" data-tl="' + x[0] + '" class="' + (F.ulang === x[0] ? "on" : "") + '">' + x[1] + '</button>'; }).join("") + '</div>' +
      '<button type="button" class="pay" id="tg-simpan"' + (T.simpan ? " disabled" : "") + '>Simpan tugas</button></div>';
    box.innerHTML = h;
    ikatCentang(box); ikatRutin(box);
    box.querySelectorAll("[data-tu]").forEach(function (b) { b.onclick = function () { F.untuk = b.dataset.tu; render(); }; });
    box.querySelectorAll("[data-tk]").forEach(function (b) { b.onclick = function () { F.kapan = b.dataset.tk; render(); }; });
    box.querySelectorAll("[data-tl]").forEach(function (b) { b.onclick = function () { F.ulang = b.dataset.tl; render(); }; });
    var tt = box.querySelector("#tg-tgl"); if (tt) tt.onchange = function () { F.tgl = tt.value; };
    ["tg-teks", "tg-ket"].forEach(function (id) { var e = box.querySelector("#" + id); e.value = F[id] || ""; e.oninput = function () { F[id] = e.value; }; });
    box.querySelector("#tg-simpan").onclick = function () {
      var teks = (F["tg-teks"] || "").trim(); if (!teks) { toast("Isi tugasnya dulu."); return; }
      var mulai = F.kapan === "besok" ? besok : F.kapan === "tgl" ? (F.tgl || besok) : D.hariIni;
      T.simpan = true; render();
      api("tugasSet", { op: "tambah", tugas: teks, ket: (F["tg-ket"] || "").trim(), untuk: F.untuk, mulai: mulai, ulang: F.ulang }).then(function (res) {
        T.simpan = false; if (sesiHabis(res)) return;
        if (!res.ok) { toast(res.pesan); render(); return; }
        toast(mulai > D.hariIni ? "Tugas disimpan, muncul mulai " + tglPendek(mulai) : "Tugas disimpan"); F["tg-teks"] = ""; F["tg-ket"] = ""; muatTugas();
      }).catch(function () { T.simpan = false; toast("Tidak ada sinyal. Coba lagi."); render(); });
    };
    box.querySelectorAll("[data-th]").forEach(function (b) {
      b.onclick = function (e) {
        e.preventDefault(); var t = D.tugas.filter(function (x) { return x.id === b.dataset.th; })[0];
        if (!t || !confirm("Hapus tugas \"" + t.tugas + "\"" + (t.ulang !== "Sekali" ? " (berulang, tidak akan muncul lagi)" : "") + "?")) return;
        api("tugasSet", { op: "hapus", id: t.id }).then(function (res) { if (sesiHabis(res)) return; toast(res.ok ? "Tugas dihapus" : res.pesan); if (res.ok) muatTugas(); }).catch(function () { toast("Tidak ada sinyal. Coba lagi."); });
      };
    });
  }

  /* ---------- Ubah data satu mitra di beberapa hari ---------- */
  var U = { nama: "", q: "", dari: "", sampai: "", data: null, busy: false, pesan: "" };
  function muatUbah() {
    U.busy = true; U.pesan = ""; U.data = null; render();
    bayarBaru();
    if (!K.data && S.sesi && S.sesi.peran === "owner") muatKelola();   // untuk no WA di nota
    api("riwayat", { nama: U.nama, dari: U.dari, sampai: U.sampai }).then(function (res) {
      U.busy = false; if (sesiHabis(res)) return;
      if (!res.ok) U.pesan = res.pesan; else U.data = res; render();
    }).catch(function () { U.busy = false; U.pesan = "Tidak ada sinyal untuk memuat data."; render(); });
  }
  /* ---------- Bayar mitra per rentang tanggal (pilih kresek per minggu, sudah dibayar, nota) ---------- */
  function muatBayar() {
    if (!U.nama || !U.dari || !U.sampai) return;
    var kunci = U.nama + "|" + U.dari + "|" + U.sampai; U.bKunci = kunci; U.bBusy = true; U.bPesan = ""; render();
    api("bayarCek", { nama: U.nama, dari: U.dari, sampai: U.sampai, pilih: U.bPilih, pkg: U.bPkg !== false }).then(function (res) {
      if (U.bKunci !== kunci) return;
      U.bBusy = false; if (sesiHabis(res)) return;
      if (!res.ok) U.bPesan = res.pesan; else { U.bayar = res; U.bPilih = res.minggu.filter(function (w) { return w.pilih; }).map(function (w) { return w.jumat; }); }
      render();
    }).catch(function () { if (U.bKunci !== kunci) return; U.bBusy = false; U.bPesan = "Tidak ada sinyal untuk menghitung pembayaran."; render(); });
  }
  function bayarBaru() { U.bayar = null; U.bPilih = null; U.bPkg = true; U.nota = null; U.bLewat = null; U.bKas = false; muatBayar(); }
  // Cara bayar awal ikut cara bayar mitranya (mitra cash = Cash, mitra transfer = Transfer); tetap bisa diganti
  function lewatU() {
    if (U.bLewat) return U.bLewat;
    var m = ((S.data || {}).mitra || []).filter(function (x) { return x.nama.replace(/\s*\(.*\)\s*$/, "") === U.nama; })[0];
    return m && m.tipe === "cash" ? "Cash" : "Transfer";
  }
  function tglR(a, b) {   // "2–11 Des 2026" / "28 Nov–4 Des 2026"
    var x = String(a).split("-"), y = String(b).split("-"), BL = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    if (a === b) return +y[2] + " " + BL[+y[1] - 1] + " " + y[0];
    return +x[2] + (x[1] !== y[1] || x[0] !== y[0] ? " " + BL[+x[1] - 1] + (x[0] !== y[0] ? " " + x[0] : "") : "") + "–" + +y[2] + " " + BL[+y[1] - 1] + " " + y[0];
  }
  function produkPendek(n, banyak) { var p = (String(n).match(/\(([^)]*)\)\s*$/) || [])[1]; return banyak && p ? p + " " : ""; }
  // Nota pembayaran untuk WA mitra (format Jidun, 2 Jan 2027). Tanpa tanda hubung, tanpa jam, tanpa nomor rekening.
  // Tebal cuma judul, kepala produk (kalau produknya lebih dari satu), dan baris Dibayar. Angkanya dari rincian nota yang tersimpan di server.
  function tglNota(iso) { return tglPendek(iso).replace(/ \d{4}$/, ""); }
  function rentangNota(a, b) { return a === b ? tglPendek(b) : (a.slice(0, 4) === b.slice(0, 4) ? tglNota(a) : tglPendek(a)) + " sampai " + tglPendek(b); }
  function bersihNota(t) { return String(t).replace(/\s*\)\s*\(\s*/g, ", ").replace(/\s*[-\u2010-\u2015\u2212]\s*/g, " ").trim(); }
  // Nama produk satu golongan harga: dari katalog, kalau belum ada dari kurung di namanya
  function produkNota(nama) {
    var L = (katalog().produk || []).filter(function (x) { return x.golongan === nama && x.status !== "Berhenti"; }).map(function (x) { return x.produk; });
    var p = bersihNota(L.length > 2 ? L.slice(0, 2).join(", ") + ", dan " + (L.length - 2) + " lainnya" : L.join(", ") || (String(nama).match(/\(([^)]*)\)\s*$/) || [])[1] || "Titipan");
    return p.charAt(0).toUpperCase() + p.slice(1);
  }
  // Satu bagian nota = satu golongan harga: kepala (produk + setoran), satu baris tiap tanggal di periodenya, jumlah pcs dan rupiah
  function bagianNota(H, tgl) {
    var per = {}, HR = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"], dibayar = H.filter(function (h) { return !h.ket || h.ket === "sebagian"; });
    H.forEach(function (h) { per[h.tanggal] = h; });
    var jual = dibayar.filter(function (h) { return h.laku > 0; }), p0 = jual.length ? jual[0].hak / jual[0].laku : 0;
    var rata = jual.length > 1 && p0 % 500 === 0 && jual.every(function (h) { return h.hak === h.laku * p0; });
    function harga(h) {   // harga setor hari itu: yang dipakai nota ini, lalu catatan harian (kalau hari itu ada pesanan atau cabang)
      if (rata) return p0;
      var hr = ((U.data && U.data.hari) || []).filter(function (x) { return x.tanggal === h.tanggal; })[0], r = hr && (hr.rows || []).filter(function (x) { return x.row === h.gid; })[0];
      var p = h.laku ? h.hak / h.laku : 0; return r && r.harga ? r.harga : p % 500 ? 0 : p;
    }
    var P = [], tambah = {};
    dibayar.forEach(function (h) {
      var p = harga(h); if (h.hak !== (h.laku || 0) * p) tambah[h.tanggal] = 1;
      if (h.kirim && p && (!P.length || P[P.length - 1].p !== p)) P.push({ p: p, t: h.tanggal });
    });
    var rupiah = P.length > 1 || Object.keys(tambah).length > 0, pjg = function (k, min) { return dibayar.reduce(function (a, h) { return Math.max(a, String(h[k] || 0).length); }, min); }, wk = pjg("kirim", 2), ws = pjg("sisa", 1);
    function kiri(n, w) { n = String(n); while (n.length < w) n = " " + n; return n; }
    var baris = tgl.map(function (d) {
      var h = per[d], lab = HR[dOf(d).getDay()] + " " + tglNota(d), t; while (lab.length < 12) lab += " ";
      if (h && h.ket && h.ket !== "sebagian") t = kiri("", wk - 1) + "sudah dibayar" + (h.bayarId ? " di nota #" + h.bayarId : "");
      else if (!h || !h.kirim) t = kiri("", wk - 1) + "tidak kirim" + (h && h.hak ? ", " + rp(h.hak) + " dari pesanan atau cabang" : "");
      else if (h.sisa == null) t = kiri(h.kirim, wk) + " kirim, sisa belum dicatat";
      else t = kiri(h.kirim, wk) + " kirim, " + kiri(h.sisa, ws) + " sisa, " + (h.laku || 0) + " laku" + (rupiah ? ", " + rp(h.hak) + (tambah[d] ? " termasuk pesanan atau cabang" : "") : "");
      return lab + t;
    });
    return {
      ada: dibayar.some(function (h) { return h.kirim || h.hak; }), baris: baris.join("\n"),
      kepala: produkNota(H[0].nama) + (P.length ? ", setoran " + P.map(function (x, i) { return (i ? "sejak " + tglNota(x.t) + " " : "") + rp(x.p); }).join(", ") : ""),
      pcs: dibayar.reduce(function (a, h) { return a + (h.laku || 0); }, 0), rp: dibayar.reduce(function (a, h) { return a + h.hak; }, 0)
    };
  }
  function notaBayar(b) {
    var R = b.rincian || b, tgl = [], gol = {}, urut = [], d;
    for (d = b.dari; d <= b.sampai; d = geserHari(d, 1)) tgl.push(d);
    (R.hari || []).forEach(function (h) { if (!gol[h.gid]) { gol[h.gid] = []; urut.push(h.gid); } gol[h.gid].push(h); });
    var B = urut.map(function (g) { return bagianNota(gol[g], tgl); }).filter(function (x) { return x.ada; }), satu = B.length === 1, M = R.minggu || [];
    var periodeKr = function (w) { return rentangNota(w.mulai, w.jumat > b.sampai ? b.sampai : w.jumat); };
    var t = "*NOTA PEMBAYARAN*\nPusat Jajanan Aa Jidun\n\nUntuk   : " + bersihNota(R.nama || U.nama) + (satu ? "\nProduk  : " + B[0].kepala : "") + "\nPeriode : " + rentangNota(b.dari, b.sampai) +
      "\nNo nota : #" + b.id + (b.waktu ? ", " + tglPendek(b.waktu.slice(0, 10)) : "") + "\n\n";
    t += satu ? "Penjualan\n" + B[0].baris : B.map(function (x) { return "*" + x.kepala + "*\n" + x.baris + "\nSubtotal " + x.pcs + " pcs, " + rp(x.rp); }).join("\n\n");
    var pot = M.filter(function (w) { return w.pilih && w.sisa > 0; }).map(function (w) { return "Kresek " + periodeKr(w) + " dipotong " + rp(w.sisa); });
    if (b.packaging) pot.push("Packaging dipotong " + rp(b.packaging));
    if (b.sebagian) pot.push("Sudah dibayar sebelumnya " + rp(b.sebagian));
    t += "\n\nTotal laku " + B.reduce(function (a, x) { return a + x.pcs; }, 0) + " pcs" + (pot.length ? ", " + rp(b.penjualan) + "\n" + pot.join("\n") : "") + "\n*Dibayar " + rp(b.total) + " lewat " + String(b.lewat || "Transfer").toLowerCase() + "*\n\n";
    // Kresek yang belum dipotong selalu dengan jumlahnya. Mitra yang bebas kresek: yang masih perkiraan atau sudah dihapus tidak disebut.
    var bebas = {}; ((K.data && K.data.mitra) || []).forEach(function (m) { if (m.kresekPusat) bebas[m.nama] = m.kresekHapus || []; });
    var tunda = M.filter(function (w) { return !w.pilih; }).map(function (w) { return [w, (w.item || []).reduce(function (a, i) { return a + (bebas[i.nama] && (w.perkiraan || bebas[i.nama].indexOf(w.jumat) >= 0) ? 0 : i.sisa || 0); }, 0)]; }).filter(function (x) { return x[1] > 0; });
    if (tunda.length) t += "Kresek yang belum dipotong, ikut pembayaran berikutnya:\n" + tunda.map(function (x) { return periodeKr(x[0]) + ", " + rp(x[1]); }).join("\n") + "\n";
    var link = linkLaporan();
    return t + (link ? "Rincian lengkap: " + link + "\n" : "") + "Hatur nuhun, semoga makin laris 🙏";
  }
  function waMitra() {
    if (!K.data) return "";
    var m = (K.data.mitra || []).filter(function (x) { return x.nama.replace(/\s*\(.*\)\s*$/, "") === U.nama && x.wa; })[0];
    return m ? linkWa(m.wa) : "";
  }
  function linkLaporan() {
    var m = ((K.data && K.data.mitra) || []).filter(function (x) { return x.nama.replace(/\s*\(.*\)\s*$/, "") === U.nama && x.kode; })[0];
    return m ? linkMitra(m.kode) : "";
  }
  function salinTeks(t, pesan) { if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { toast(pesan); }, function () { toast("Gagal menyalin."); }); else toast("Gagal menyalin."); }
  function viewBayar(box) {
    if (!box) return;
    var B = U.bayar, h = '<div class="m"><div class="mh"><b>' + noTag(nomorOrang(U.nama)) + 'Bayar ' + esc(U.nama) + '</b><small class="hint">' + tglR(U.dari, U.sampai) + '</small></div>';
    if (U.nota) {
      var wa = waMitra(), link = linkLaporan(), teks = notaBayar(U.nota);
      h += '<div class="banner"><b>Tercatat sudah dibayar.</b> Kirim nota ini ke mitra:</div><p class="hint" style="white-space:pre-wrap;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:10px;color:var(--ink)">' + esc(teks) + '</p>' +
        '<div class="acts2">' + (wa ? '<a class="wa-btn" style="justify-content:center;padding:12px' + (link ? ';grid-column:1/-1' : '') + '" target="_blank" rel="noopener" href="' + waTeks(wa, teks) + '">Kirim ke WA</a>' : '') + '<button type="button" class="pay" id="b-salin">Salin nota</button>' + (link ? '<button type="button" class="pay" id="b-link">Salin pesan + link</button>' : '') + '</div>' +
        '<button type="button" class="hold" id="b-tutup">Tutup nota</button></div>';
      box.innerHTML = h + riwayatBayar();
      box.querySelector("#b-salin").onclick = function () { salinTeks(teks, "Nota tersalin. Tempel di chat WA mitra."); };
      if (link) box.querySelector("#b-link").onclick = function () { salinTeks(pesanLink(U.nama, link), "Pesan + link tersalin. Tempel di chat WA mitra."); };
      box.querySelector("#b-tutup").onclick = function () { U.nota = null; render(); };
      ikatRiwayat(box); return;
    }
    if (U.bPesan) { box.innerHTML = h + '<div class="banner">' + esc(U.bPesan) + ' <button type="button" class="btn-s" id="b-ulang">Coba lagi</button></div></div>'; box.querySelector("#b-ulang").onclick = muatBayar; return; }
    if (!B) { box.innerHTML = h + '<p class="hint">Menghitung…</p></div>'; return; }
    var lewatTgl = B.hari.filter(function (x) { return x.ket === "lunas" || x.ket === "rentang"; });
    h += '<div class="calc"><div class="r"><span>Penjualan' + (lewatTgl.length ? ' <small>yang belum dibayar</small>' : '') + '</span><span>' + rp(B.penjualan) + '</span></div>';
    if (B.sebagian) h += '<div class="r minus"><span>Sudah dibayar sebagian</span><span>' + rp(-B.sebagian) + '</span></div>';
    h += '</div>';
    if (lewatTgl.length) {
      var nota = {}; lewatTgl.forEach(function (x) { if (x.bayarId) nota[x.bayarId] = 1; });
      h += '<p class="hint">' + lewatTgl.length + ' baris tidak dihitung karena sudah dibayar' + (Object.keys(nota).length ? ' (nota ' + Object.keys(nota).map(function (n) { return "#" + n; }).join(", ") + ')' : ' lewat bayar harian') + '.</p>';
    }
    if (B.minggu.length) {
      h += '<p class="hint" style="margin-top:6px"><b>Kresek per minggu (Sabtu–Jumat)</b> · centang yang dipotong sekarang</p>';
      B.minggu.forEach(function (w) {
        var sudah = w.lunas || (w.sisa === 0 && w.sudah > 0), ket;
        if (w.lunas) ket = "sudah dipotong lewat bayar harian";
        else if (sudah) ket = "sudah dipotong " + rp(w.sudah);
        else if (w.tertunda) ket = "belum dipotong di pembayaran sebelumnya";
        else if (w.sebagian) ket = "minggu belum penuh: hitungan sampai " + tglPendek(B.sampai).replace(/ \d{4}$/, "") + (w.sudah ? ", sudah dipotong " + rp(w.sudah) : "") + ". Kalau tidak dicentang, dipotong nanti setelah Jumat.";
        else ket = w.item.map(function (i) { return produkPendek(i.nama, w.item.length > 1) + "uk " + i.uk + " · " + i.laku + " pcs × Rp" + i.harga; }).join(" + ") + (w.sudah ? " · sudah dipotong " + rp(w.sudah) : "");
        h += '<label class="tf' + (sudah ? " done" : "") + '"><input type="checkbox" data-bw="' + w.jumat + '"' + (w.pilih ? " checked" : "") + (sudah || U.bBusy ? " disabled" : "") + '><span class="nm"><b>Kresek ' + tglR(w.mulai, w.jumat).replace(/ \d{4}$/, "") + '</b><small>' + esc(ket) + '</small></span><span class="amt">' + (sudah ? "✓" : rp(-w.sisa)) + '</span></label>';
      });
    }
    var pkgAda = B.hari.some(function (x) { return (!x.ket || x.ket === "sebagian") && x.pkg; });
    if (pkgAda) {
      var pk = B.hari.filter(function (x) { return (!x.ket || x.ket === "sebagian") && x.pkg; }).reduce(function (a, x) { return a + x.pkg; }, 0);
      h += '<label class="tf"><input type="checkbox" id="b-pkg"' + (B.pkgIkut ? " checked" : "") + (U.bBusy ? " disabled" : "") + '><span class="nm"><b>Packaging yang diambil</b><small>dipotong dari pembayaran ini</small></span><span class="amt">' + rp(-pk) + '</span></label>';
    }
    h += '<div class="calc" style="margin-top:6px"><div class="r tot"><span>Yang dibayar</span><span>' + (U.bBusy ? "…" : rp(B.total)) + '</span></div></div>';
    if (B.blok) h += '<p class="hint">' + esc(B.blok) + '</p>';
    else if (B.bolehBayar) {
      h += '<div class="who-k"><span class="hint" style="align-self:center">Lewat</span>' + ["Transfer", "Cash"].map(function (x) { return '<button type="button" data-bl="' + x + '" class="' + (lewatU() === x ? "on" : "") + '">' + x + '</button>'; }).join("") + '</div>' +
        (lewatU() !== "Cash" ? '' : U.dari >= B.hariIni ? '<p class="hint">Uang hari ini berkurang sebesar jumlah yang dibayar.</p>'
          : '<label class="tf"><input type="checkbox" id="b-kas"' + (U.bKas ? " checked" : "") + '><span class="nm"><b>Ambil dari uang hari ini</b><small>' + (U.bKas ? "Uang yang harus ada hari ini berkurang " + rp(B.total) : "Nggak dicentang = uangnya sudah dikasih dulu, uang hari ini nggak berubah" + (U.sampai >= B.hariIni ? " kecuali buat jualan hari ini" : "")) + '</small></span></label>') +
        '<button type="button" class="pay" id="b-bayar"' + (U.bBusy ? " disabled" : "") + '>Sudah dibayar ' + rp(B.total) + '</button>' +
        '<p class="hint">Pencet setelah uangnya benar-benar dikirim. Hari-hari ini lalu ditandai lunas, jadi tidak bisa terbayar dua kali.</p>';
    } else h += '<p class="hint">Konfirmasi bayar hanya bisa dari akun owner.</p>';
    box.innerHTML = h + '</div>' + riwayatBayar();
    box.querySelectorAll("[data-bw]").forEach(function (c) {
      c.onchange = function () {
        var j = c.dataset.bw, L = (U.bPilih || []).filter(function (x) { return x !== j; }); if (c.checked) L.push(j);
        U.bPilih = L; muatBayar();
      };
    });
    var bp = box.querySelector("#b-pkg"); if (bp) bp.onchange = function () { U.bPkg = bp.checked; muatBayar(); };
    var bk = box.querySelector("#b-kas"); if (bk) bk.onchange = function () { U.bKas = bk.checked; render(); };
    box.querySelectorAll("[data-bl]").forEach(function (b) { b.onclick = function () { U.bLewat = b.dataset.bl; render(); }; });
    var bb = box.querySelector("#b-bayar");
    if (bb) bb.onclick = function () {
      if (!confirm("Catat " + U.nama + " sudah dibayar " + rp(B.total) + " (" + lewatU() + (lewatU() === "Cash" && U.dari < B.hariIni ? U.bKas ? ", dari uang hari ini" : ", sudah dikasih dulu" : "") + ") untuk " + tglR(U.dari, U.sampai) + "?")) return;
      U.bBusy = true; render();
      api("bayarSimpan", { nama: U.nama, dari: U.dari, sampai: U.sampai, pilih: U.bPilih || [], pkg: U.bPkg !== false, lewat: lewatU(), dulu: lewatU() === "Cash" && U.dari < B.hariIni && !U.bKas, total: B.total }).then(function (res) {
        U.bBusy = false; if (sesiHabis(res)) return;
        if (!res.ok) { toast(res.pesan); if (res.baru) { U.bayar = Object.assign(res.baru, { riwayat: B.riwayat, bolehBayar: B.bolehBayar }); } render(); return; }
        var b = res.riwayat.filter(function (x) { return x.id === res.id; })[0];
        U.bKas = false; U.nota = b || null; U.bayar.riwayat = res.riwayat; toast("Pembayaran " + U.nama + " tercatat");
        var kunci = U.bKunci; muatBayarDiam(kunci);
      }).catch(function () { U.bBusy = false; toast("Tidak ada sinyal. Cek riwayat pembayaran sebelum mencoba lagi."); muatBayar(); });
    };
    ikatRiwayat(box);
  }
  function muatBayarDiam(kunci) {   // hitung ulang di belakang tanpa menutup nota
    api("bayarCek", { nama: U.nama, dari: U.dari, sampai: U.sampai, pkg: true }).then(function (res) {
      if (U.bKunci !== kunci || !res.ok) { render(); return; } U.bayar = res; U.bPilih = res.minggu.filter(function (w) { return w.pilih; }).map(function (w) { return w.jumat; }); U.bPkg = true; render();
    }).catch(function () { render(); });
  }
  function riwayatBayar() {
    var L = (U.bayar && U.bayar.riwayat) || []; if (!L.length) return "";
    return '<div class="m"><div class="mh"><b>Riwayat pembayaran</b><small class="hint">' + L.filter(function (b) { return !b.batal; }).length + ' nota</small></div>' +
      L.map(function (b) {
        return '<div class="lp-r" style="grid-template-columns:minmax(0,1fr) auto"><span><b' + (b.batal ? ' style="text-decoration:line-through;color:var(--muted)"' : '') + '>#' + b.id + ' · ' + tglR(b.dari, b.sampai) + '</b><small class="hint" style="display:block">' + rp(b.total) + ' · ' + esc(b.lewat) + ' · ' + esc(b.waktu) + (b.batal ? ' · dibatalkan' : '') + '</small></span>' +
          (b.batal ? '' : '<span style="display:flex;gap:6px"><button type="button" class="btn-s" data-bn="' + b.id + '">Nota</button>' + (U.bayar.bolehBayar ? '<button type="button" class="btn-s" data-bx="' + b.id + '">Batalkan</button>' : '') + '</span>') + '</div>';
      }).join("") + '</div>';
  }
  function ikatRiwayat(box) {
    var L = (U.bayar && U.bayar.riwayat) || [], cari = function (id) { return L.filter(function (b) { return String(b.id) === String(id); })[0]; };
    box.querySelectorAll("[data-bn]").forEach(function (x) { x.onclick = function () { var b = cari(x.dataset.bn); if (b) { U.nota = b; render(); keAtas(); } }; });
    box.querySelectorAll("[data-bx]").forEach(function (x) {
      x.onclick = function () {
        var b = cari(x.dataset.bx); if (!b || !confirm("Batalkan nota #" + b.id + " (" + rp(b.total) + ")? Hari-harinya jadi belum dibayar lagi.")) return;
        U.bBusy = true; render();
        api("bayarBatal", { id: b.id }).then(function (res) { U.bBusy = false; if (sesiHabis(res)) return; toast(res.ok ? "Nota #" + b.id + " dibatalkan" : res.pesan); U.nota = null; muatBayar(); })
          .catch(function () { U.bBusy = false; toast("Tidak ada sinyal. Coba lagi."); render(); });
      };
    });
  }
  function ubahAngka(hr, x, jenis, n) {
    if (jenis === "sisa" && n != null && n > (x.kirim || 0)) { toast("Sisa tidak boleh lebih dari masuk (" + (x.kirim || 0) + ")."); render(); return; }
    var op = { id: uid(), tanggal: hr.tanggal, row: x.row, nama: x.nama, jenis: jenis, nilai: n };
    tandaiDari(op, x);
    S.antre = S.antre.filter(function (o) { return !(o.row === op.row && o.jenis === jenis && o.tanggal === op.tanggal && S.kirimId.indexOf(o.id) < 0); });
    S.antre.push(op); tulis(K_ANTRE, S.antre); terapkan(S.data, op); tulis(K_HARI, S.data);
    if (n == null) { if (jenis === "kirim") x.kirim = null; x.sisa = null; }
    else if (jenis === "kirim") { x.kirim = n; if (x.sisa != null && x.sisa > n) x.sisa = n; } else x.sisa = n;
    toast(x.nama + " " + tglPendek(hr.tanggal) + ": " + (jenis === "kirim" ? "masuk " : "sisa ") + (n == null ? "dikosongkan" : n) + (S.offline ? " · disimpan di HP" : ""));
    render(); clearTimeout(tunda); tunda = setTimeout(kirim, 700);
    clearTimeout(U.tBayar); U.tBayar = setTimeout(muatBayar, 2500);
  }
  function viewUbah(box) {
    var hi = S.data.hariIni || S.data.tanggal, h = "";
    if (!U.dari) { var d = dOf(hi); U.dari = geserHari(hi, -((d.getDay() + 1) % 7)); U.sampai = hi; }   // minggu buku mulai Sabtu
    if (!U.nama) {
      var orang = [], ada = {}, q = U.q.trim().toLowerCase();
      S.data.mitra.forEach(function (m) { var o = m.nama.replace(/\s*\(.*\)\s*$/, ""); if (!ada[o]) { ada[o] = 1; orang.push(o); } });
      h += '<div class="m"><b>Laporan mitra</b><p class="hint">Pilih mitra: laporannya per minggu atau per tanggal. Angka masuk/sisa bisa diubah, dan pembayaran bisa dicatat lengkap dengan notanya.</p>' +
        '<input type="search" id="u-q" placeholder="Cari nama, nomor, atau produk…" value="' + esc(U.q) + '" autocomplete="off"></div>';
      orang.filter(function (o) { return cocokMitra(o, nomorOrang(o), q, true); }).sort().forEach(function (o) { h += '<button type="button" class="pr-row u-pil" data-un="' + esc(o) + '"><span><b>' + noTag(nomorOrang(o)) + esc(o) + '</b>' + ketemu(o, q, true) + '</span><span class="hint">›</span></button>'; });
      box.innerHTML = h;
      var qi = box.querySelector("#u-q"); qi.oninput = function () { U.q = qi.value; var p = qi.selectionStart; render(); var n2 = document.getElementById("u-q"); if (n2) { n2.focus(); n2.setSelectionRange(p, p); } };
      box.querySelectorAll("[data-un]").forEach(function (b) { b.onclick = function () { U.nama = b.dataset.un; muatUbah(); }; });
      return;
    }
    var mInfo = (S.data.mitra || []).filter(function (m) { return m.nama.replace(/\s*\(.*\)\s*$/, "") === U.nama; })[0], awalIni = geserHari(hi, -((dOf(hi).getDay() + 1) % 7)), no = nomorOrang(U.nama);
    var d0 = dOf(U.dari), d1 = dOf(geserHari(U.dari, 6)), BLs = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    h += '<div class="lp-band"><div><b>' + esc(U.nama) + '</b>' + (no == null ? '' : '<span class="lp-no">Nomor mitra: ' + no + '</span>') + '<small>' + (mInfo && mInfo.tipe === "transfer" ? "dibayar transfer tiap Jumat" : "dibayar cash tiap hari") + '</small></div><button type="button" class="btn-s" id="u-ganti">Ganti mitra</button></div>' +
      '<div class="who-k"><button type="button" data-um="minggu" class="' + (U.mode !== "bebas" ? "on" : "") + '">Per minggu</button><button type="button" data-um="bebas" class="' + (U.mode === "bebas" ? "on" : "") + '">Pilih tanggal</button></div>' +
      (U.mode === "bebas" ? '<div class="frm"><label class="w15">Dari<input type="date" id="u-dari" value="' + U.dari + '" max="' + hi + '"></label><label class="w15">Sampai<input type="date" id="u-sampai" value="' + U.sampai + '" max="' + hi + '"></label></div>' :
      '<div class="lp-nav"><button type="button" class="btn-s" data-uw="-7" aria-label="Minggu sebelumnya">‹</button><span><b>' + d0.getDate() + (d0.getMonth() !== d1.getMonth() ? " " + BLs[d0.getMonth()] : "") + '–' + d1.getDate() + ' ' + BLs[d1.getMonth()] + '</b><small class="hint">' + (U.dari === awalIni ? "Minggu ini" : U.dari === geserHari(awalIni, -7) ? "Minggu lalu" : "") + '</small></span><button type="button" class="btn-s" data-uw="7" aria-label="Minggu berikutnya"' + (U.dari >= awalIni ? " disabled" : "") + '>›</button></div>');
    if (U.pesan) h += '<div class="banner">' + esc(U.pesan) + ' <button type="button" class="btn-s" id="u-ulang">Coba lagi</button></div>';
    else if (!U.data) h += kerangka(3);
    else {
      var T = { kirim: 0, laku: 0, hak: 0 }, rows = "", HRs = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
      U.data.hari.forEach(function (hr, hi2) {
        var dd = dOf(hr.tanggal), label = '<b>' + HRs[dd.getDay()] + ' ' + dd.getDate() + '</b>' + (hr.tanggal === hi ? '<small class="hint">hari ini</small>' : '');
        if (hr.tanggal > hi) return;
        if (hr.kosong) { rows += '<div class="lp-r"><span class="lp-d">' + label + '</span><span class="hint lp-full">belum ada catatan</span></div>'; return; }
        if (!hr.rows.length) { rows += '<div class="lp-r"><span class="lp-d">' + label + '</span><span class="lp-full"><button type="button" class="btn-s" data-ut="' + hr.tanggal + '"' + (U.busy ? " disabled" : "") + '>+ Tambahkan ke tanggal ini</button></span></div>'; return; }
        hr.rows.forEach(function (x, j) {
          var laku = x.kirim != null && x.sisa != null ? Math.max(0, x.kirim - x.sisa) : null;
          if (x.kirim) T.kirim += x.kirim; if (laku) { T.laku += laku; T.hak += laku * x.harga; }
          rows += '<div class="lp-r"><span class="lp-d">' + (j ? "" : label) + (hr.rows.length > 1 ? '<small class="hint">' + esc((x.nama.match(/\(([^)]*)\)\s*$/) || [0, x.nama])[1]) + '</small>' : '') + '</span>' +
            '<input inputmode="numeric" data-uh="' + hi2 + '" data-ux="' + j + '" data-uj="kirim" value="' + (x.kirim == null ? "" : x.kirim) + '" placeholder="–" aria-label="Masuk ' + HRs[dd.getDay()] + ' ' + dd.getDate() + '">' +
            '<input inputmode="numeric" data-uh="' + hi2 + '" data-ux="' + j + '" data-uj="sisa" value="' + (x.sisa == null ? "" : x.sisa) + '" placeholder="–" aria-label="Sisa ' + HRs[dd.getDay()] + ' ' + dd.getDate() + '">' +
            '<span class="lp-v">' + (laku == null ? (x.kirim ? '<small class="hint">isi sisa</small>' : '<small class="hint">tidak setor</small>') : '<b>' + rp(laku * x.harga) + '</b><small class="hint">laku ' + laku + '</small>') + '</span></div>' +
            (/^Lunas/.test(x.status) && x.kirim ? '<p class="hint lp-note">' + esc(x.status) + ': kalau diubah, selisih uangnya diselesaikan manual.</p>' : '');
        });
      });
      // Potongan kresek, tombol sudah dibayar, dan nota ada di kotak Bayar (dihitung server, per minggu Sabtu–Jumat)
      h += '<div class="lp-sum"><small>' + (U.mode === "bebas" ? "Penjualan " + tglPendek(U.dari) + " – " + tglPendek(U.sampai) : "Penjualan minggu ini") + ' (sebelum potongan)</small><b>' + rp(T.hak) + '</b><span>' + T.kirim + ' pcs masuk · ' + T.laku + ' pcs laku</span></div>' +
        '<div id="u-bayar"></div>' +
        '<div class="m"><div class="lp-r lp-h"><span>Hari</span><span>Masuk</span><span>Sisa</span><span>Hasil</span></div>' + rows + '</div>' +
        '<p class="hint">Ketik angka, langsung tersimpan. Salah input atau dobel: kosongkan kotaknya. Potongan kresek dan packaging ada di kotak Bayar di atas.</p>' +
        (mInfo && K.data ? (function () { var kd = (K.data.mitra.filter(function (m) { return m.nama === mInfo.nama; })[0] || {}).kode; return kd ? '<a class="btn-s" style="text-align:center" target="_blank" rel="noopener" href="' + linkMitra(kd) + '">Lihat persis seperti yang dilihat mitra ›</a>' : ''; })() : '');
    }
    box.innerHTML = h;
    viewBayar(box.querySelector("#u-bayar"));
    box.querySelector("#u-ganti").onclick = function () { U.nama = ""; U.data = null; U.pesan = ""; render(); };
    var ul = box.querySelector("#u-ulang"); if (ul) ul.onclick = muatUbah;
    box.querySelectorAll("[data-um]").forEach(function (b) { b.onclick = function () { U.mode = b.dataset.um; if (U.mode === "minggu") { U.dari = geserHari(hi, -((dOf(hi).getDay() + 1) % 7)); U.sampai = hi; muatUbah(); } else render(); }; });
    var ud = box.querySelector("#u-dari"), us = box.querySelector("#u-sampai");
    if (ud) ud.onchange = us.onchange = function () { if (!ud.value || !us.value) return; if (ud.value > us.value) { toast("Tanggal 'dari' harus sebelum 'sampai'."); return; } U.dari = ud.value; U.sampai = us.value; muatUbah(); };
    box.querySelectorAll("[data-uw]").forEach(function (b) {
      b.onclick = function () { U.dari = geserHari(U.dari, +b.dataset.uw); var akhir = geserHari(U.dari, 6); U.sampai = akhir > hi ? hi : akhir; muatUbah(); };
    });
    box.querySelectorAll("[data-ut]").forEach(function (b) {
      b.onclick = function () {
        U.busy = true; render();
        api("kelolaTambahLama", { nama: U.nama, tanggal: b.dataset.ut }).then(function (res) {
          U.busy = false; if (sesiHabis(res)) return;
          toast(res.ok ? U.nama + " ditambahkan ke tanggal itu. Sekarang isi masuk dan sisanya." : res.pesan);
          if (res.ok) muatUbah(); else render();
        }).catch(function () { U.busy = false; toast("Tidak ada sinyal. Coba lagi."); render(); });
      };
    });
    box.querySelectorAll("[data-uh]").forEach(function (inp) {
      inp.onfocus = function () { inp.select(); };
      inp.onkeydown = function (e) { if (e.key === "Enter") inp.blur(); };
      inp.onchange = function () {
        var hr = U.data.hari[+inp.dataset.uh], x = hr.rows[+inp.dataset.ux], n = parseInt(inp.value.replace(/\D/g, ""), 10);
        if (!inp.value.trim()) n = null;   // dikosongkan: untuk baris dobel/salah input
        else if (isNaN(n)) { render(); return; }
        ubahAngka(hr, x, inp.dataset.uj, n);
      };
    });
  }

  /* ---------- Packaging ---------- */
  var CARA_PKG = { hari: ["Potong setoran hari ini", "Ambil pagi, dipotong waktu sore setoran"], potong: ["Potong setoran besok", "Ambil sore, dipotong di setoran besok"], cash: ["Bayar cash sekarang", "Lunas di tempat"] };
  var F = { mitra: "", items: {}, cara: "hari", stokBarang: "", stokPack: 1, mode: "mitra", lNama: "", lItems: {}, lDus: {}, lewat: "Cash", lNota: "" };
  // Pembeli luar (usaha packaging): harus lunas; uang cash masuk dompet packaging, bukan laci/tas lapak
  function packLuar(b) { return F.lItems[b.nama] * (F.lDus[b.nama] && b.packDus ? b.packDus : 1); }
  function kartuLuar(P) {
    var pilih = P.barang.filter(function (b) { return F.lItems[b.nama]; }), total = pilih.reduce(function (a, b) { return a + b.harga * packLuar(b); }, 0);
    return '<div class="m"><div class="mh"><b>Jual ke pembeli luar</b><small class="hint">harus lunas</small></div>' +
      '<label class="datepick" style="flex-direction:column;align-items:stretch">Nama / toko (boleh kosong)<input id="pl-nama" value="' + esc(F.lNama) + '" placeholder="mis. Warung Bu Enok" maxlength="40"></label>' +
      '<div class="pk-grid">' + P.barang.map(function (b) {
        return '<button type="button" class="pk-b' + (F.lItems[b.nama] ? " on" : "") + '" data-lb="' + esc(b.nama) + '"><b>' + esc(b.nama) + '</b><small>' + rp(b.harga) + '/pack · sisa ' + b.sisa + '</small></button>';
      }).join("") + '</div>' +
      (pilih.length ? '' : '<p class="hint">Pencet barangnya. Bisa pilih lebih dari satu.</p>') +
      pilih.map(function (b) {
        var dus = F.lDus[b.nama] && b.packDus, n = F.lItems[b.nama], pk = packLuar(b);
        return '<div class="step pk-it" data-lit="' + esc(b.nama) + '"><span>' + esc(b.nama) + '<br><small class="hint">' + (dus ? n + " karton = " + pk + " pack · " : "") + rp(b.harga) + ' × ' + pk + ' = ' + rp(b.harga * pk) + '</small>' +
          (b.packDus ? '<br><span class="who-k" style="margin-top:4px"><button type="button" data-lu="p" class="' + (dus ? "" : "on") + '">Pack</button><button type="button" data-lu="d" class="' + (dus ? "on" : "") + '">Karton (' + b.packDus + ' pack)</button></span>' : '') +
          '</span><button type="button" aria-label="Kurangi">−</button>' + kotak(n, "Jumlah " + (dus ? "karton" : "pack")) + '<button type="button" aria-label="Tambah">+</button></div>';
      }).join("") +
      '<div class="who-k"><span class="hint" style="align-self:center">Bayar</span>' + ["Cash", "Transfer", "QRIS"].map(function (x) { return '<button type="button" data-lw2="' + x + '" class="' + (F.lewat === x ? "on" : "") + '">' + x + '</button>'; }).join("") + '</div>' +
      (F.lewat === "Cash" ? '<p class="hint">Uangnya masuk <b>cash packaging</b>, jangan dicampur ke laci atau tas lapak.</p>' : '<p class="hint">Masuk rekening BCA lapak. Cek dulu uangnya sudah masuk.</p>') +
      '<div class="calc"><div class="r tot"><span>Total</span><span>' + rp(total) + '</span></div></div>' +
      '<button type="button" class="pay" id="pl-simpan"' + (pilih.length ? "" : " disabled") + '>Simpan · lunas</button>' +
      (F.lNota ? '<div class="banner" style="margin-top:8px"><b>Nota untuk WA pembeli</b><p class="hint" style="white-space:pre-line;background:var(--card);border-radius:8px;padding:8px;margin-top:6px">' + esc(F.lNota) + '</p><div class="acts"><button type="button" class="pay" id="pl-salin">Salin nota</button><button type="button" class="hold" id="pl-tutup">Tutup</button></div></div>' : '') +
      '</div>';
  }
  function notaLuar(P, nama) {
    var pilih = P.barang.filter(function (b) { return F.lItems[b.nama]; }), total = 0;
    var baris = pilih.map(function (b) { var pk = packLuar(b), t = b.harga * pk; total += t; return "• " + b.nama + " × " + (F.lDus[b.nama] && b.packDus ? F.lItems[b.nama] + " karton (" + pk + " pack)" : pk + " pack") + " = " + rp(t); });
    return (nama ? "Halo " + nama + ", t" : "T") + "erima kasih sudah belanja packaging di *Pusat Jajanan Aa Jidun* 🙏\n\n" + baris.join("\n") +
      "\n\n*Total " + rp(total) + "*\nLUNAS (" + F.lewat + ") ✓\n" + tglPanjang(S.data.tanggal) + "\n\nMau pesan lagi? Chat nomor ini saja ya. Hatur nuhun 🙏";
  }
  function viewPkg(box) {
    var P = S.data.pkg || { barang: [], hariIni: [] }, h = '<button type="button" class="tf-drop" data-buku><span class="tfj"><b>Buku packaging</b><small>uang masuk, tukar QRIS</small></span><span class="ar">›</span></button>';
    var restock = P.barang.filter(function (b) { return b.restock; });
    if (restock.length) h += '<div class="banner"><b>Perlu restock:</b> ' + restock.map(function (b) { return esc(b.nama) + " (sisa " + b.sisa + " pack)"; }).join(", ") + '</div>';
    // Keranjang: beberapa barang sekaligus, masing-masing dengan jumlah pack sendiri
    var pilih = P.barang.filter(function (b) { return F.items[b.nama]; }), total = pilih.reduce(function (a, b) { return a + b.harga * F.items[b.nama]; }, 0);
    h += '<div class="seg3" style="grid-template-columns:1fr 1fr"><button type="button" data-pmode="mitra" class="' + (F.mode !== "luar" ? "on" : "") + '" aria-pressed="' + (F.mode !== "luar") + '">Ke mitra</button><button type="button" data-pmode="luar" class="' + (F.mode === "luar" ? "on" : "") + '" aria-pressed="' + (F.mode === "luar") + '">Pembeli luar</button></div>';
    if (F.mode === "luar") h += kartuLuar(P); else
    h += '<div class="m"><div class="mh"><b>Mitra ambil packaging</b></div>' +
      pilihMitra() +
      '<div class="pk-grid">' + P.barang.map(function (b) {
        return '<button type="button" class="pk-b' + (F.items[b.nama] ? " on" : "") + '" data-b="' + esc(b.nama) + '"><b>' + esc(b.nama) + '</b><small>' + rp(b.harga) + ' · sisa ' + b.sisa + (b.restock ? " ⚠" : "") + '</small></button>';
      }).join("") + '</div>' +
      (pilih.length ? '' : '<p class="hint">Pencet barangnya. Bisa pilih lebih dari satu.</p>') +
      pilih.map(function (b) { return '<div class="step pk-it" data-it="' + esc(b.nama) + '"><span>' + esc(b.nama) + '<br><small class="hint">' + rp(b.harga) + ' × ' + F.items[b.nama] + ' = ' + rp(b.harga * F.items[b.nama]) + '</small></span><button type="button" aria-label="Kurangi">−</button>' + kotak(F.items[b.nama], "Jumlah pack " + b.nama) + '<button type="button" aria-label="Tambah">+</button></div>'; }).join("") +
      '<div class="pk-cara">' + Object.keys(CARA_PKG).map(function (k) { return '<button type="button" class="pk-c' + (F.cara === k ? " on" : "") + '" data-c="' + k + '"><b>' + CARA_PKG[k][0] + '</b><small>' + CARA_PKG[k][1] + '</small></button>'; }).join("") + '</div>' +
      '<div class="calc"><div class="r tot"><span>Total' + (pilih.length > 1 ? " " + pilih.length + " barang" : "") + '</span><span>' + rp(total) + '</span></div></div>' +
      '<button type="button" class="pay" id="pk-simpan"' + (F.mitra && pilih.length ? "" : " disabled") + '>Simpan</button></div>';
    h += '<p class="prog"><span>Packaging hari ini</span><span>' + rp(P.hariIni.reduce(function (a, e) { return a + e.total; }, 0)) + '</span></p>';
    if (!P.hariIni.length) h += '<p class="hint">Belum ada packaging yang diambil hari ini.</p>';
    P.hariIni.slice().reverse().forEach(function (e) {
      h += '<div class="m"><div class="mh"><b>' + esc(e.nama) + '</b><span class="tag ' + (e.cara === "cash" ? "ok" : "wt") + '">' + ({ hari: "Potong hari ini", potong: "Potong besok", luarCash: "Luar · cash", luarBank: "Luar · transfer/QRIS" }[e.cara] || "Cash") + '</span></div>' +
        '<div class="calc"><div class="r"><span>' + esc(e.barang) + " · " + e.pack + ' pack</span><span>' + rp(e.total) + '</span></div></div>' +
        (e.id ? '<button type="button" class="hold" data-hapus="' + esc(e.id) + '">Batalkan</button>' : '') + '</div>';
    });
    if (S.data.stok) {
      h += '<div class="m"><div class="mh"><b>Barang datang (stok masuk)</b></div><label class="datepick" style="flex-direction:column;align-items:stretch">Barang<select id="st-barang"><option value="">Pilih barang…</option>' +
        P.barang.map(function (b) { return '<option' + (b.nama === F.stokBarang ? " selected" : "") + '>' + esc(b.nama) + '</option>'; }).join("") + '</select></label>' +
        (function () { var sb = P.barang.filter(function (b) { return b.nama === F.stokBarang; })[0], pd = sb && sb.packDus;
          var kt = !!sb && F.stokUnit === "dus", isi = pd || F.stokIsi || 0, jml = kt ? F.stokPack * isi : F.stokPack, own = S.sesi.peran === "owner";
          return (sb ? '<div class="who-k"><span class="hint" style="align-self:center">Hitungan</span><button type="button" data-su="pack" class="' + (kt ? "" : "on") + '">Per pack</button><button type="button" data-su="dus" class="' + (kt ? "on" : "") + '">Per karton' + (pd ? ' (' + pd + ' pack)' : '') + '</button></div>' : '') +
            (kt && !pd ? '<label class="datepick" style="flex-direction:column;align-items:stretch">1 karton isi berapa pack?<input type="text" inputmode="numeric" pattern="[0-9]*" id="st-isi" value="' + (F.stokIsi || "") + '" placeholder="mis. 20" aria-label="Pack per karton"></label>' +
              '<p class="hint">' + (own ? 'Isi karton ' + esc(sb.nama) + ' belum tercatat. Angka ini sekalian disimpan, jadi lain kali tidak perlu diisi lagi.' : 'Isi karton ' + esc(sb.nama) + ' belum tercatat. Angka ini hanya untuk catatan ini. Minta owner mengisinya di Barang & harga packaging.') + '</p>' : '') +
            '<div class="step" id="st-step"><span>Jumlah ' + (kt ? "karton" : "pack") + ' datang' + (kt ? '<br><small class="hint" id="st-jml">' + (isi ? '= ' + jml + ' pack' : 'isi per karton belum diisi') + '</small>' : '') + '</span><button type="button" aria-label="Kurangi">−</button>' + kotak(F.stokPack, "Jumlah " + (kt ? "karton" : "pack") + " datang") + '<button type="button" aria-label="Tambah">+</button></div>' +
            '<button type="button" class="pay" id="st-simpan"' + (F.stokBarang && F.stokPack > 0 && (!kt || isi > 0) ? "" : " disabled") + '>Tambah stok</button></div>'; })();
      h += '<div class="m" id="opname"><div class="mh"><b>Hitung stok (sisa fisik)</b></div><p class="hint">Isi jumlah pack yang benar-benar ada di rak. Barang yang dikosongkan tidak berubah. Barang yang sudah habis isi 0.</p>' +
        P.barang.map(function (b) { return '<div class="step on1"><span>' + esc(b.nama) + '<br><small>tercatat ' + b.sisa + ' pack</small></span><input type="text" inputmode="numeric" pattern="[0-9]*" placeholder="–" data-op="' + esc(b.nama) + '" aria-label="Sisa fisik ' + esc(b.nama) + '"></div>'; }).join("") +
        '<button type="button" class="pay" id="op-simpan">Simpan hitungan</button></div>';
    }
    if (S.sesi.peran === "owner") h += kartuBarangPkg(P);
    h += '<div id="kr-box"></div>';
    box.innerHTML = h;
    ikatBuku(box); ikatBarangPkg(box, P);
    viewKresek(box.querySelector("#kr-box"));
    var cq = box.querySelector("#pk-q");
    if (cq) cq.oninput = function () { F.q = cq.value; var pos = cq.selectionStart; render(); var n = document.getElementById("pk-q"); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
    box.querySelectorAll("[data-pm]").forEach(function (b) { b.onclick = function () { F.mitra = b.dataset.pm; F.q = ""; render(); }; });
    var gm = box.querySelector("#pk-ganti"); if (gm) gm.onclick = function () { F.mitra = ""; render(); };
    box.querySelectorAll("[data-b]").forEach(function (b) { b.onclick = function () { var n = b.dataset.b; if (F.items[n]) delete F.items[n]; else F.items[n] = 1; render(); }; });
    box.querySelectorAll("[data-c]").forEach(function (b) { b.onclick = function () { F.cara = b.dataset.c; render(); }; });
    box.querySelectorAll("[data-it]").forEach(function (row) {
      var n = row.dataset.it, sb = row.querySelectorAll("button");
      sb[0].onclick = function () { if (F.items[n] > 1) F.items[n]--; else delete F.items[n]; render(); };
      sb[1].onclick = function () { F.items[n]++; render(); };
      ketik(row, function (v) { if (v > 0) F.items[n] = v; else delete F.items[n]; render(); });
    });
    box.querySelectorAll("[data-pmode]").forEach(function (b) { b.onclick = function () { F.mode = b.dataset.pmode; render(); }; });
    var pln = box.querySelector("#pl-nama"); if (pln) pln.oninput = function () { F.lNama = pln.value; };
    box.querySelectorAll("[data-lb]").forEach(function (b) { b.onclick = function () { var n = b.dataset.lb; if (F.lItems[n]) delete F.lItems[n]; else F.lItems[n] = 1; F.lNota = ""; render(); }; });
    box.querySelectorAll("[data-lw2]").forEach(function (b) { b.onclick = function () { F.lewat = b.dataset.lw2; render(); }; });
    box.querySelectorAll("[data-lit]").forEach(function (row) {
      var n = row.dataset.lit, sb = row.querySelectorAll(":scope > button");
      sb[0].onclick = function () { if (F.lItems[n] > 1) F.lItems[n]--; else delete F.lItems[n]; render(); };
      sb[1].onclick = function () { F.lItems[n]++; render(); };
      row.querySelectorAll("[data-lu]").forEach(function (u) { u.onclick = function () { F.lDus[n] = u.dataset.lu === "d"; render(); }; });
      ketik(row, function (v) { if (v > 0) F.lItems[n] = v; else delete F.lItems[n]; render(); });
    });
    var pls = box.querySelector("#pl-simpan");
    if (pls) pls.onclick = function () {
      var nama = F.lNama.trim(), nota = notaLuar(P, nama), L = P.barang.filter(function (b) { return F.lItems[b.nama]; });
      L.forEach(function (b, i) { catatOp({ jenis: "pkgLuar", pembeli: nama, barang: b.nama, pack: packLuar(b), lewat: F.lewat }, i === L.length - 1 ? "Penjualan packaging tersimpan (" + F.lewat + ")" : null); });
      F.lItems = {}; F.lDus = {}; F.lNama = ""; F.lNota = nota; render();
    };
    var plc = box.querySelector("#pl-salin");
    if (plc) plc.onclick = function () { if (navigator.clipboard) navigator.clipboard.writeText(F.lNota).then(function () { toast("Nota tersalin. Tempel di chat WA pembeli."); }, function () { toast("Gagal menyalin."); }); else toast("Gagal menyalin."); };
    var plt = box.querySelector("#pl-tutup"); if (plt) plt.onclick = function () { F.lNota = ""; render(); };
    var pks = box.querySelector("#pk-simpan");
    if (pks) pks.onclick = function () {
      var btn = this; btn.classList.add("done"); btn.innerHTML = "<span>✓ Tersimpan</span>"; btn.disabled = true;
      setTimeout(simpanPkg, 650);
    };
    function simpanPkg() {
      var x = S.data.mitra.filter(function (m) { return String(m.row) === F.mitra; })[0];
      var L = Object.keys(F.items);
      L.forEach(function (n, i) { catatOp({ row: x.row, nama: x.nama, jenis: "packaging", barang: n, pack: F.items[n], cara: F.cara }, i === L.length - 1 ? x.nama + " ambil " + L.map(function (k) { return F.items[k] + " " + k; }).join(", ") : null); });
      F.mitra = ""; F.items = {}; F.cara = "hari"; render();
    }
    box.querySelectorAll("[data-hapus]").forEach(function (b) { b.onclick = function () {
      var e = S.data.pkg.hariIni.filter(function (z) { return String(z.id) === b.dataset.hapus; })[0];
      if (e && confirm("Yakin batalkan " + e.barang + " " + e.pack + " pack, " + rp(e.total) + " (" + e.nama + ")?")) catatOp({ jenis: "hapusPackaging", ref: b.dataset.hapus }, "Catatan packaging dibatalkan"); }; });
    if (S.data.stok) {
      box.querySelector("#st-barang").onchange = function (e) { F.stokBarang = e.target.value; F.stokIsi = 0; render(); };
      var sti = box.querySelector("#st-isi");
      if (sti) sti.oninput = function () {   // tanpa render, supaya kotak tidak hilang waktu diketik
        F.stokIsi = Math.min(200, parseInt(sti.value.replace(/\D/g, ""), 10) || 0);
        var j = box.querySelector("#st-jml"), sbt = box.querySelector("#st-simpan");
        if (j) j.textContent = F.stokIsi ? "= " + F.stokPack * F.stokIsi + " pack" : "isi per karton belum diisi";
        if (sbt) sbt.disabled = !(F.stokBarang && F.stokPack > 0 && F.stokIsi > 0);
      };
      var st = box.querySelector("#st-step"), stb = st.querySelectorAll("button");
      stb[0].onclick = function () { if (F.stokPack > 1) { F.stokPack--; render(); } };
      stb[1].onclick = function () { F.stokPack++; render(); };
      ketik(st, function (n) { F.stokPack = Math.max(1, n); render(); });
      box.querySelector("#op-simpan").onclick = function () {
        var n = 0;
        box.querySelectorAll("[data-op]").forEach(function (inp) {
          var v = inp.value.replace(/\D/g, ""); if (v === "") return;
          catatOp({ jenis: "opname", barang: inp.dataset.op, sisa: parseInt(v, 10) }); n++;
        });
        toast(n ? "Hitungan " + n + " barang disimpan" : "Isi dulu sisa fisiknya");
      };
      box.querySelectorAll("[data-su]").forEach(function (b) { b.onclick = function () { F.stokUnit = b.dataset.su; render(); }; });
      box.querySelector("#st-simpan").onclick = function () {
        var sb = P.barang.filter(function (b) { return b.nama === F.stokBarang; })[0]; if (!sb) return;
        var kt = F.stokUnit === "dus", isi = sb.packDus || F.stokIsi || 0, pack = kt ? F.stokPack * isi : F.stokPack;
        if (kt && !isi) { toast("Isi dulu 1 karton berapa pack."); return; }
        if (pack > 1000) { toast("Terlalu banyak untuk sekali catat (" + pack + " pack). Cek lagi jumlahnya."); return; }
        if (kt && !sb.packDus && S.sesi.peran === "owner") {   // owner: isi karton sekalian disimpan ke data barang
          sb.packDus = isi;
          api("kelolaPkg", { rows: [[sb.nama, sb.modal, sb.harga, sb.batas, sb.isi, isi, sb.jualDus || 0]] }).then(function (res) {
            if (sesiHabis(res)) return; if (!res.ok) toast(res.pesan || "Isi karton belum tersimpan.");
          }).catch(function () { toast("Isi karton belum tersimpan (tidak ada sinyal). Stoknya tetap tercatat."); });
        }
        catatOp({ jenis: "stokMasuk", barang: sb.nama, pack: pack }, sb.nama + " +" + (kt ? F.stokPack + " karton (" + pack + " pack)" : pack + " pack"));
        F.stokBarang = ""; F.stokPack = 1; F.stokUnit = "pack"; F.stokIsi = 0; render();
      };
    }
  }
  // Barang & harga packaging (khusus owner): tambah/ubah barang, harga per pack & per karton, price list untuk WA
  var PB = { edit: null, busy: false };
  function jualDus(b) { return b.jualDus || (b.packDus ? b.harga * b.packDus : 0); }
  function kartuBarangPkg(P) {
    var h = '<div class="m"><div class="mh"><b>Barang & harga packaging</b><small class="hint">khusus owner</small></div>';
    P.barang.forEach(function (b) {
      if (PB.edit === b.nama) { h += formBarangPkg(b); return; }
      h += '<div class="pr-row"><span><b>' + esc(b.nama) + '</b><small class="hint">' + (b.isi ? b.isi + " pcs/pack · " : "") + rp(b.harga) + '/pack' + (b.packDus ? ' · ' + rp(jualDus(b)) + '/karton (' + b.packDus + ' pack)' : ' · isi per karton belum diisi') + ' · modal ' + rp(b.modal) + '</small></span><span class="pr-act"><button type="button" class="btn-s" data-pe2="' + esc(b.nama) + '">Ubah</button></span></div>';
    });
    h += PB.edit === "baru" ? formBarangPkg({ nama: "", isi: "", packDus: "", modal: "", harga: "", jualDus: "", batas: 5 }) : '<button type="button" class="pay" id="pb-baru">+ Barang baru</button>';
    return h + '<button type="button" class="btn-s" id="pb-salin" style="align-self:stretch">Salin price list (untuk WA)</button></div>';
  }
  function formBarangPkg(b) {
    var baru = !b.nama, f = function (id, label, v, ph) { return '<label class="w15">' + label + '<input inputmode="numeric" id="' + id + '" value="' + (v || "") + '" placeholder="' + (ph || "") + '"></label>'; };
    return '<div class="banner"><b>' + (baru ? "Barang baru" : "Ubah " + esc(b.nama)) + '</b><div class="frm">' +
      (baru ? '<label class="w3">Nama barang<input id="pb-nm" placeholder="mis. Sumo Rectangle 650 ml"></label>' : '') +
      f("pb-isi", "Isi per pack (pcs)", b.isi, "25") + f("pb-pd", "Pack per karton", b.packDus, "20") +
      f("pb-md", "Modal per pack", b.modal, "Rp") + f("pb-jl", "Jual per pack", b.harga, "Rp") +
      f("pb-jd", "Jual per karton", b.jualDus, "otomatis") + f("pb-bt", "Batas restock (pack)", b.batas, "5") +
      '</div><p class="hint">Jual per karton kosong = jual per pack × pack per karton. Harga baru berlaku untuk catatan mulai sekarang.</p>' +
      '<div class="acts"><button type="button" class="pay" id="pb-simpan"' + (PB.busy ? " disabled" : "") + '>Simpan barang</button><button type="button" class="hold" id="pb-batal">Batal</button></div></div>';
  }
  function ikatBarangPkg(box, P) {
    var el = function (id) { return box.querySelector("#" + id); }, n = function (id) { var e = el(id); return e ? +String(e.value).replace(/\D/g, "") || 0 : 0; };
    box.querySelectorAll("[data-pe2]").forEach(function (b) { b.onclick = function () { PB.edit = b.dataset.pe2; render(); }; });
    if (el("pb-baru")) el("pb-baru").onclick = function () { PB.edit = "baru"; render(); };
    if (el("pb-batal")) el("pb-batal").onclick = function () { PB.edit = null; render(); };
    if (el("pb-salin")) el("pb-salin").onclick = function () {
      var t = "*Price List Packaging · Pusat Jajanan Aa Jidun*\n\n" + P.barang.map(function (b) { return "• " + b.nama + ": " + rp(b.harga) + "/pack" + (b.packDus ? " · " + rp(jualDus(b)) + "/karton (" + b.packDus + " pack)" : ""); }).join("\n") +
        "\n\nBisa diambil bareng setoran pagi. Bayar cash, QRIS, atau potong setoran.";
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { toast("Price list tersalin. Tempel di WA."); }, function () { toast("Gagal menyalin."); }); else toast("Gagal menyalin.");
    };
    if (el("pb-simpan")) el("pb-simpan").onclick = function () {
      var nama = PB.edit === "baru" ? (el("pb-nm").value || "").trim() : PB.edit;
      if (!nama) { toast("Isi nama barangnya dulu."); return; }
      if (!n("pb-md") || !n("pb-jl")) { toast("Isi modal dan harga jual per pack."); return; }
      if (n("pb-jl") < n("pb-md")) { toast("Harga jual lebih kecil dari modal. Cek lagi."); return; }
      PB.busy = true; render();
      api("kelolaPkg", { rows: [[nama, n("pb-md"), n("pb-jl"), n("pb-bt"), n("pb-isi"), n("pb-pd"), n("pb-jd")]] }).then(function (res) {
        PB.busy = false; if (sesiHabis(res)) return;
        toast(res.ok ? nama + " disimpan" : res.pesan); if (res.ok) { PB.edit = null; muatHari(); } else render();
      }).catch(function () { PB.busy = false; toast("Tidak ada sinyal. Coba lagi."); render(); });
    };
  }
  // Cari mitra: ketik sebagian nama, mitra yang setor hari ini tampil paling atas
  function pilihMitra() {
    if (F.mitra) {
      var x = S.data.mitra.filter(function (m) { return String(m.row) === F.mitra; })[0];
      return '<div class="pk-pilih"><b>' + esc(x ? x.nama : "") + '</b><button type="button" class="btn-s" id="pk-ganti">Ganti</button></div>';
    }
    var q = (F.q || "").trim().toLowerCase();
    var hasil = S.data.mitra.filter(function (m) { return cocokMitra(m.nama, m.nomor, q); })
      .sort(function (a, b) { return (b.kirim ? 1 : 0) - (a.kirim ? 1 : 0) || a.nama.localeCompare(b.nama); }).slice(0, q ? 8 : 5);
    return '<label class="datepick" style="flex-direction:column;align-items:stretch">Siapa yang ambil?<input type="search" id="pk-q" placeholder="Ketik nama, nomor, atau produk" value="' + esc(F.q || "") + '" autocomplete="off"></label>' +
      '<div class="pk-hasil">' + (hasil.length ? hasil.map(function (m) { return '<button type="button" data-pm="' + m.row + '"><span>' + noTag(m.nomor) + esc(m.nama) + ketemu(m.nama, q) + '</span>' + (m.kirim ? '<span class="tag ok">Setor hari ini</span>' : '') + '</button>'; }).join("")
        : '<p class="hint">Tidak ketemu. Coba nomor, nama mitra, atau produknya.</p>') + '</div>';
  }

  /* ---------- Buku packaging: uang packaging di satu tempat (dipisah dari tas lapak) ---------- */
  // Semua angka dari server (_pkg_buku), di sini cuma ditampilkan. kid dipakai lagi kalau kiriman gagal, supaya tidak tercatat dua kali.
  var PK = { data: null, busy: false, pesan: "", tgl: null, isi: "", kid: null };
  function muatBuku() { muatCepat(PK, "buku", "pkgBuku", {}, "Tidak ada sinyal. Buku packaging butuh internet."); }
  function bukaBuku() { S.tab = "buku"; animasi(); keAtas(); render(); }
  function hariBuku(iso) { var hi = PK.data.buku.hariIni; return iso === hi ? "Hari ini" : iso === geserHari(hi, -1) ? "Kemarin" : tglPanjang(iso); }
  function kirimBuku(aksi, isi, pesan, sesudah) {
    PK.busy = true; render();
    api(aksi, isi).then(function (res) {
      PK.busy = false; if (sesiHabis(res)) return;
      if (!res.ok) toast(res.pesan); else { PK.data = res; tulis(P_SIMPAN + "c.buku", res); if (sesudah) sesudah(); toast(pesan); }
      render();
    }).catch(function () { PK.busy = false; toast("Belum ada sinyal, jadi belum tercatat. Coba lagi."); render(); });
  }
  function viewBuku(box) {
    if (!PK.data && !PK.busy && !PK.pesan) muatBuku();
    if (PK.pesan) { box.innerHTML = '<div class="banner">' + (/tidak dikenal/i.test(PK.pesan) ? "Buku packaging belum dipasang di server." : esc(PK.pesan)) + ' <button type="button" class="btn-s" id="bk-ulang">Coba lagi</button></div>'; box.querySelector("#bk-ulang").onclick = muatBuku; return; }
    if (!PK.data) { box.innerHTML = kerangka(3); return; }
    var B = PK.data.buku, hi = B.hariIni, buka = S.data.tanggal, r = function (nama, v, ket) { return '<div class="r' + (v < 0 ? " minus" : "") + '"><span>' + nama + (ket ? '<br><small>' + ket + '</small>' : '') + '</span><span>' + rp(v) + '</span></div>'; };
    var pil = [hi, geserHari(hi, -1)].concat(buka < geserHari(hi, -1) ? [buka] : []).filter(function (t) { return t >= B.mulai; });
    if (pil.indexOf(PK.tgl) < 0) PK.tgl = hi;
    var T = B.hari.filter(function (x) { return x.tgl === PK.tgl; })[0] || { tukar: 0, sisaQris: null }, H = B.hari[0] || { pindah: 0 };
    var h = '<div class="m kas-hr"><div class="mh"><b>Total uang packaging</b></div><div class="hr-b">' + rp(B.cash + B.bank + B.tunggu) + '</div>' +
      '<div class="lp-tiles bk-t"><div><small>Cash packaging</small><b>' + rp(B.cash) + '</b></div><div><small>Di rekening</small><b>' + rp(B.bank) + '</b></div></div>' +
      (B.tunggu ? '<div class="calc">' + r("Nunggu dipotong", B.tunggu, "dari setoran mitra berikutnya") + '</div>' : '') +
      (H.pindah ? '<div class="banner">Potongan setoran hari ini <b>' + rp(H.pindah) + '</b>: pindahkan dari tas lapak ke packaging.</div>' : '') + '</div>';
    h += '<div class="m"><div class="mh"><b>Tukar packaging dengan QRIS</b></div><p class="hint">Tas lapak kurang buat bayar mitra? Ambil cash packaging, lalu catat di sini. Total packaging tetap.</p>' +
      '<div class="who-k">' + pil.map(function (t) { return '<button type="button" data-bt="' + t + '" class="' + (t === PK.tgl ? "on" : "") + '" aria-pressed="' + (t === PK.tgl) + '">' + hariBuku(t) + '</button>'; }).join("") + '</div>' +
      '<div class="step on1"><span>Cash packaging yang diambil</span><input type="text" inputmode="numeric" id="bk-j" class="uang" placeholder="Rp" aria-label="Cash packaging yang diambil" value="' + esc(PK.isi) + '"></div>' +
      '<p class="hint">' + (T.sisaQris == null ? 'Sisa QRIS belum ketahuan: total QRIS di Kas atau sisa mitra transfer belum diisi.' : 'Paling banyak <b>' + rp(Math.max(0, T.sisaQris)) + '</b>, sisa QRIS sesudah bayar mitra transfer' + (T.tukar ? ' dan yang sudah ditukar' : '') + '.') + '</p>' +
      '<button type="button" class="pay" id="bk-ok"' + (PK.busy ? " disabled" : "") + '>Catat tukar</button></div>';
    B.hari.forEach(function (x) {
      var dari = [[x.jcash, "cash"], [x.jpotong, "potong setoran"], [x.jbesok, "potong setoran berikutnya"], [x.jbank, "rekening"]].filter(function (z) { return z[0]; }).map(function (z) { return z[1] + " " + Math.round(z[0]).toLocaleString("id-ID"); }).join("<br>");
      h += '<div class="m bk-h"><div class="mh"><b>' + hariBuku(x.tgl) + '</b><small class="hint">' + tglPendek(x.tgl) + '</small></div><div class="calc">' + r("Packaging terjual", x.jual, dari) +
        x.items.map(function (i) { return '<div class="r ks-r"><span>Ditukar dengan QRIS<br><small>' + esc(i.oleh) + ", " + esc(i.jam) + '</small></span><span>' + rp(i.rp) + (S.sesi.peran === "owner" || i.dicatat === hi ? ' <button type="button" class="btn-s" data-bx="' + i.id + '" aria-label="Batalkan tukar ' + rp(i.rp) + '">✕</button>' : '') + '</span></div>'; }).join("") +
        (x.belanja ? r("Dipakai belanja", -x.belanja) : "") +
        '<div class="r tot"><span>Total sampai ' + (x.tgl === hi ? "sekarang" : "hari itu") + '<br><small>cash ' + Math.round(x.cash).toLocaleString("id-ID") + '<br>rekening ' + Math.round(x.bank).toLocaleString("id-ID") + '</small></span><span>' + rp(x.cash + x.bank) + '</span></div></div></div>';
    });
    h += '<p class="hint">Dihitung mulai ' + tglPendek(B.mulai) + '. Belanja stok dicatat di Kas, bagian Pengeluaran.</p>';
    box.innerHTML = h;
    var inp = box.querySelector("#bk-j");
    inp.onfocus = function () { inp.select(); }; inp.oninput = function () { var v = inp.value.replace(/\D/g, ""); PK.isi = inp.value = v ? (+v).toLocaleString("id-ID") : ""; PK.kid = null; };
    box.querySelectorAll("[data-bt]").forEach(function (b) { b.onclick = function () { PK.tgl = b.dataset.bt; PK.kid = null; render(); }; });
    box.querySelector("#bk-ok").onclick = function () {
      var j = +PK.isi.replace(/\D/g, ""); if (!j) { toast("Isi jumlahnya dulu."); return; }
      if (T.sisaQris != null && j > T.sisaQris && !confirm("Yang ditukar " + rp(j) + ", lebih dari sisa QRIS " + rp(Math.max(0, T.sisaQris)) + ".\n\nYakin tetap dicatat?")) return;
      PK.kid = PK.kid || uid();
      kirimBuku("pkgTukar", { tanggal: PK.tgl, jumlah: j, kid: PK.kid }, rp(j) + " ditukar dengan QRIS", function () { PK.isi = ""; PK.kid = null; KS.data = null; });
    };
    box.querySelectorAll("[data-bx]").forEach(function (b) { b.onclick = function () {
      var i = [].concat.apply([], B.hari.map(function (x) { return x.items; })).filter(function (z) { return String(z.id) === b.dataset.bx; })[0];
      if (i && confirm("Yakin batalkan tukar " + rp(i.rp) + "?\n\nCash packaging balik lagi, yang di rekening berkurang.")) kirimBuku("pkgTukarBatal", { id: i.id }, "Tukar dibatalkan", function () { KS.data = null; });
    }; });
  }
  function ikatBuku(box) { box.querySelectorAll("[data-buku]").forEach(function (b) { b.onclick = bukaBuku; }); }

  /* ---------- Kas harian & pengeluaran (semua petugas) ---------- */
  var KS = { data: null, busy: false, pesan: "", dari: "Laci kasir", tgl: null };
  // Data menu langsung tampil dari simpanan HP (kunjungan terakhir), lalu diperbarui dari server di belakang
  function muatCepat(X, kunci, aksi, isi, pesanGagal, sesudah) {
    var k = P_SIMPAN + "c." + kunci;
    if (!X.data) { var c = baca(k); if (c) X.data = c; }
    X.busy = true; X.pesan = ""; renderLatar();
    api(aksi, isi).then(function (res) {
      X.busy = false; if (sesiHabis(res)) return;
      if (!res.ok) { if (!X.data) X.pesan = res.pesan; else toast(res.pesan || "Gagal memperbarui data."); }
      else { X.data = res; tulis(k, res); if (sesudah) sesudah(res); }
      renderLatar();
    }).catch(function () { X.busy = false; if (!X.data) X.pesan = pesanGagal; else toast("Tidak ada sinyal. Data yang tampil dari kunjungan terakhir."); renderLatar(); });
  }
  var KAS_GAGAL = "Tidak ada sinyal. Kas butuh internet.";
  function muatKas() { KS.tgl = S.data.tanggal; kirimAntreKas(); muatCepat(KS, "kas." + S.data.tanggal, "kas", { tanggal: S.data.tanggal }, KAS_GAGAL); }
  // Kas tanpa sinyal: catatan disimpan dulu di HP (antrean kas), langsung tampil, lalu dikirim sendiri begitu ada sinyal.
  // Pengeluaran membawa kode unik (kid), jadi kalau terkirim dua kali tetap tercatat sekali.
  KS.antre = baca(K_ANTRE_KAS) || [];
  // Sebelum v123 antrean setoran ikut tersimpan di sini; yang masih tertinggal dikembalikan ke tempatnya
  S.antre = S.antre.concat(KS.antre.filter(function (o) { return !o.aksi; })); KS.antre = KS.antre.filter(function (o) { return o.aksi; });
  function simpanAntreKas() { tulis(K_ANTRE_KAS, KS.antre.length ? KS.antre : null); }
  function kirimAntreKas() {
    if (KS.kirimJalan || !KS.antre.length) return;
    var op = KS.antre[0]; KS.kirimJalan = true;
    api(op.aksi, op.isi).then(function (res) {
      KS.kirimJalan = false; if (sesiHabis(res)) return;
      if (!res.ok && !/tidak ditemukan/i.test(res.pesan || "")) toast("Catatan kas tanpa sinyal ditolak: " + (res.pesan || "gagal"));
      KS.antre.shift(); simpanAntreKas();
      if (KS.antre.length) kirimAntreKas(); else { toast("Catatan kas tanpa sinyal sudah terkirim ✓"); if (S.tab === "kas" && S.data) muatKas(); }
    }).catch(function () { KS.kirimJalan = false; });
  }
  function kirimKas(aksi, isi, pesan) {
    isi.tanggal = isi.tanggal || S.data.tanggal;
    if (aksi === "keluarHapus" && /^antre:/.test(String(isi.baris))) {
      var kid = String(isi.baris).slice(6);
      KS.antre = KS.antre.filter(function (o) { return !(o.aksi === "keluarSet" && o.isi.kid === kid); }); simpanAntreKas();
      toast(pesan); render(); return;
    }
    if (aksi === "keluarSet") isi.kid = uid();
    var simpanDiHP = function () { KS.antre.push({ aksi: aksi, isi: isi }); simpanAntreKas(); toast("Belum ada sinyal. Tersimpan di HP, nanti terkirim sendiri."); };
    if (KS.antre.length) { simpanDiHP(); render(); kirimAntreKas(); return; }   // jaga urutan: yang lama dikirim dulu
    KS.busy = true; render();
    api(aksi, isi).then(function (res) {
      KS.busy = false; if (sesiHabis(res)) return;
      if (!res.ok) { toast(res.pesan); render(); return; }
      toast(pesan); muatKas();
    }).catch(function () { KS.busy = false; simpanDiHP(); render(); });
  }
  // Data kas yang ditampilkan = data server + catatan yang masih antre di HP
  function kasTampil() {
    var t = S.data.tanggal, k = Object.assign({}, KS.data.kas || {}), L = (KS.data.keluar || []).slice(), n = 0;
    KS.antre.forEach(function (o) {
      if (o.isi.tanggal !== t) return; n++;
      if (o.aksi === "kasSet") ["m", "c1", "c2", "q", "tas"].forEach(function (f) { if (o.isi[f] != null) k[f] = o.isi[f]; });
      else if (o.aksi === "keluarSet") L.push({ ket: o.isi.ket, jumlah: o.isi.jumlah, dari: o.isi.dari, oleh: "belum terkirim", baris: "antre:" + o.isi.kid });
      else if (o.aksi === "keluarHapus") L = L.filter(function (x) { return String(x.baris) !== String(o.isi.baris); });
    });
    return { kas: k, keluar: L, antre: n };
  }
  function uangInput(id, v, label) { return '<input type="text" inputmode="numeric" id="' + id + '" class="uang" placeholder="Rp" aria-label="' + label + '" value="' + (v == null ? "" : v.toLocaleString("id-ID")) + '">'; }
  // Urutan kerja kasir: modal pagi → batch 1 (laci ke tas) → batch 2 + QRIS → hitung uang hari ini. Cocok/tidaknya di kartu "Uang yang harus ada".
  function kartuKas(no, id, judul, ket, isian, sudah, tombol) {
    return '<div class="m kas-k' + (sudah ? " done" : "") + '"><div class="kas-h"><span class="kas-n">' + (sudah ? "✓" : no) + '</span><span><b>' + judul + '</b><small>' + ket + '</small></span></div>' + isian +
      '<button type="button" class="' + (sudah ? "hold" : "pay") + '" id="' + id + '" data-kt="' + tombol + '"' + (KS.busy ? " disabled" : "") + '>' + (sudah ? "Tersimpan" : tombol) + '</button></div>';
  }
  function chipSelisih(sel) { var ok = Math.abs(sel) <= 5000; return '<span class="chip ' + (ok ? "ok" : "bad") + '">' + (ok ? "Cocok ✓" + (sel ? " (" + rp(sel) + ")" : "") : (sel > 0 ? "Lebih " : "Kurang ") + rp(Math.abs(sel))) + '</span>'; }
  // Mitra tunai yang sisanya sudah diisi tapi belum dibayar (angka yang sama dengan kepala menu Sisa)
  function tunaiBelum() {
    var L = S.data.mitra.filter(function (x) { return (x.kirim || x.saldo || cabBawa(x) > 0) && tahapSisa(x) === 1 && statusRekap(x)[0] !== "ok"; });
    return { L: L, rp: L.reduce(function (a, x) { return a + Math.max(0, hitung(x).bayar); }, 0) };
  }
  // Uang yang harus ada dari hari itu saja (laci + tas): mulai dari modal pagi, uang sisa hari sebelumnya tidak ikut.
  // Hitungannya di server (_kas_harus), di sini cuma ditampilkan. isi = kartu di menu Kas, bisa diisi.
  var HITUNG_SEHARI = "2026-12-30";   // sebelum tanggal ini "isi tas" masih campur dengan uang hari sebelumnya, jadi tidak dibandingkan
  function kartuHarus(H, tgl, isi) {
    if (!H) return "";
    var modal = isi ? kasTampil().kas.m : H.modal, lama = H.bayarLama || 0, kini = H.bayar - lama, total = (modal || 0) + H.arus - (H.qris || 0), kurang = [], hitungan = tgl >= HITUNG_SEHARI ? H.dihitung : null;
    var r = function (nama, v, ket) { return '<div class="r' + (v < 0 ? " minus" : "") + '"><span>' + nama + (ket ? '<br><small>' + ket + '</small>' : '') + '</span><span>' + (v < 0 ? rp(v) : "+ " + rp(v)) + '</span></div>'; };
    if (modal == null) kurang.push('<p><b>Modal pagi belum diisi.</b></p>');
    if (H.belumSisa.n) kurang.push('<p><b>' + H.belumSisa.n + ' mitra belum diisi sisanya</b>, bisa nambah paling banyak ' + rp(H.belumSisa.maks) + ': ' + esc(H.belumSisa.nama.slice(0, 4).join(", ")) + (H.belumSisa.n > 4 ? " +" + (H.belumSisa.n - 4) : "") + '</p>' + (isi ? '<button type="button" class="btn-s" id="ks-kesisa">Isi sisa ›</button>' : ''));
    if (H.qris == null) kurang.push('<p><b>Total QRIS belum diisi</b>, jadi belum dikurangi. Kalau nggak ada yang bayar QRIS, isi 0.</p>');
    var h = '<div class="m kas-hr"><div class="mh"><b>Uang yang harus ada' + (tgl === S.data.hariIni ? " hari ini" : "") + '</b><span class="tag ' + (kurang.length ? "wt" : "ok") + '">' + (kurang.length ? "Sementara" : "Lengkap ✓") + '</span></div>' +
      '<div class="hr-b">' + rp(total) + '</div><p class="hint">laci + tas, di luar uang sisa hari sebelumnya' + (H.pisah ? ' dan uang packaging' : '') + '</p><div class="calc">' +
      (modal ? r("Modal pagi", modal) : "") + r("Jajanan laku", H.jajan) +
      (H.pesanan ? r("Pesanan dibayar pembeli", H.pesanan) : "") + (H.cabang ? r("Setoran cabang", H.cabang) : "") + (H.pkg ? r("Packaging dibayar cash", H.pkg) : "") + (H.pkgQris ? r("Packaging dibayar QRIS", H.pkgQris) : "") +
      (H.tukar ? r("Tukar cash packaging dengan QRIS", H.tukar) : "") + (H.pkgPotong ? r("Potongan packaging", -H.pkgPotong, "dipindah ke uang packaging") : "") +
      (H.owner ? r(H.owner > 0 ? "Uang dari Aa Jidun" : "Diambil Aa Jidun", H.owner) : "") + (H.qris ? r("QRIS (masuk rekening)", -H.qris) : "") + (H.belanja ? r("Pengeluaran", -H.belanja) : "") +
      (kini ? r("Dibayar ke mitra", -kini) : "") + (lama ? r("Dipakai bayar setoran hari lalu", -lama, H.susulan.map(function (x) { return esc(x[0]); }).join(", ")) : "") +
      '<div class="r tot"><span>Harus ada</span><span>' + rp(total) + '</span></div>' +
      (hitungan != null ? '<div class="r"><span>Uang yang dihitung</span><span>' + rp(hitungan) + '</span></div><div class="r"><span>Hasil</span>' + chipSelisih(hitungan - total) + '</div>' : '') + '</div>';
    if (kurang.length) h += '<div class="banner hr-k"><b>Biar angkanya pas, lengkapi dulu:</b>' + kurang.join("") + '</div>';
    else if (hitungan != null && Math.abs(hitungan - total) > 5000) h += '<div class="banner">Belum cocok? Hitung ulang laci dan tas, lalu cek: uang sisa kemarin yang ikut kehitung, pengeluaran yang belum dicatat, DP pesanan batal yang dibalikin, total QRIS, dan mitra yang sudah dikasih uang tapi belum dipencet Bayar. Kalau tetap beda, kabari Aa Jidun.</div>';
    if (isi) {
      var B = tunaiBelum();
      if (B.rp) h += '<div class="calc hr-m"><div class="r"><span>Belum dibayar ke mitra' + (tgl === S.data.hariIni ? " hari ini" : "") + '<br><small>' + B.L.length + ' kartu di menu Sisa</small></span><span>' + rp(B.rp) + '</span></div><div class="r"><span>Sisa uang kalau semua sudah dibayar</span><span>' + rp(total - B.rp) + '</span></div></div>' +
        (!kurang.length && total < B.rp ? '<div class="banner">Uangnya kurang <b>' + rp(B.rp - total) + '</b> buat bayar semua mitra. ' + (H.pisah ? 'Ambil cash packaging, lalu catat tukarnya.<br><button type="button" class="btn-s" data-buku>Tukar packaging dengan QRIS ›</button>' : 'Kabari Aa Jidun dulu.') + '</div>' : '');
    }
    return h + '</div>';
  }
  // Uang packaging hari ini, otomatis dari menu Packaging (tidak perlu diisi): dipisah menurut uangnya ada di mana
  function kartuPkgKas(pisah) {
    var L = (((S.data || {}).pkg || {}).hariIni) || [], g = { tas: 0, dompet: 0, bank: 0 }, n = { tas: 0, dompet: 0, bank: 0 };
    L.forEach(function (e) { var k = e.cara === "luarCash" ? "dompet" : e.cara === "luarBank" ? "bank" : "tas"; g[k] += e.total || 0; n[k]++; });
    var tot = g.tas + g.dompet + g.bank, baris = function (k, label, ket) { return g[k] ? '<div class="r"><span>' + label + '<small class="hint"> · ' + ket + '</small></span><span>' + rp(g[k]) + '</span></div>' : ''; };
    var h = '<div class="m"><div class="mh"><b>Uang packaging ' + (!S.data.hariIni || S.data.tanggal === S.data.hariIni ? "hari ini" : tglPendek(S.data.tanggal)) + '</b><small class="hint">otomatis</small></div>';
    if (!tot) return h + '<p class="hint">Belum ada yang beli packaging. Begitu dicatat di menu Packaging, uangnya langsung muncul di sini.</p></div>';
    return h + '<div class="calc">' + baris("tas", "Dari mitra", pisah ? "cash atau potong setoran" : "potong setoran atau cash, dihitung ada di tas") + baris("dompet", "Pembeli luar cash", "masuk cash packaging") + baris("bank", "Pembeli luar transfer/QRIS", "masuk rekening") +
      '<div class="r tot"><span>Total packaging terjual</span><span>' + rp(tot) + '</span></div></div><p class="hint">' + L.length + ' catatan dari menu Packaging. ' + (pisah ? 'Simpan terpisah, jangan dicampur ke tas lapak.' : 'Uang ini bukan uang jajanan.') + '</p>' + (pisah ? '<button type="button" class="hold" data-buku>Buku packaging ›</button>' : '') + '</div>';
  }
  function viewKas(box) {
    if (KS.data && KS.tgl !== S.data.tanggal) KS.data = null;
    if (!KS.data && !KS.busy && !KS.pesan) muatKas();
    // Tanpa sinyal dan belum pernah buka kas hari ini: tetap bisa isi, angka dikirim nanti
    if (KS.pesan === KAS_GAGAL && !KS.data) { KS.pesan = ""; KS.data = { kas: {}, keluar: [], sheet: S.data.sheet, kosong: true }; }
    if (KS.pesan) { box.innerHTML = '<div class="banner">' + esc(KS.pesan) + ' <button type="button" class="btn-s" id="ks-ulang">Coba lagi</button></div>'; box.querySelector("#ks-ulang").onclick = muatKas; return; }
    if (!KS.data) { box.innerHTML = kerangka(2); return; }
    var KT = kasTampil(), k = KT.kas, pisah = !!(KS.data.harus || {}).pisah, L = KT.keluar, isi = function (id, v, label, ket) { return '<div class="step on1"><span>' + label + (ket ? '<br><small class="hint">' + ket + '</small>' : '') + '</span>' + uangInput(id, v, label) + '</div>'; };
    var h = (KS.data.kosong ? '<div class="banner">Belum ada sinyal, jadi angka yang sudah tersimpan sebelumnya belum tampil. Yang kamu isi sekarang disimpan di HP dan dikirim nanti.</div>' : '') +
      (KT.antre ? '<div class="banner">' + KT.antre + ' catatan kas belum terkirim karena belum ada sinyal. Nanti terkirim sendiri.</div>' : '') +
      kartuHarus(KS.data.harus, S.data.tanggal, true) + tombolLama() +
      kartuKas(1, "ks-bm", "Modal pagi", "Uang kembalian dari tas yang dimasukkan ke laci waktu buka", isi("ks-m", k.m, "Modal di laci"), k.m != null, "Simpan modal") +
      kartuKas(2, "ks-b1", "Batch 1 · sebelum mitra datang", "Hitung semua uang di laci, pindahkan semua ke tas", isi("ks-c1", k.c1, "Dipindah ke tas"), k.c1 != null, "Simpan batch 1") +
      kartuKas(3, "ks-b2", "Batch 2 · tutup", "Pindahkan semua uang laci ke tas, lalu lihat total QRIS", isi("ks-c2", k.c2, "Dipindah ke tas") + isi("ks-q", k.q, "QRIS", "total seharian di aplikasi QRIS"), k.c2 != null && k.q != null, "Simpan batch 2") +
      kartuKas(4, "ks-bt", "Hitung uang hari ini", "Sesudah tutup: uang laci + tas dari hari ini saja, " + (pisah ? "tanpa" : "termasuk") + " uang packaging. Uang sisa kemarin dipisah dulu, jangan ikut dihitung", isi("ks-tas", k.tas, "Uang hari ini"), k.tas != null, "Simpan hitungan") + kartuPkgKas(pisah);
    var nama = { "Laci kasir": "laci", "Uang kas": "tas", "Packaging": "tas · beli packaging", "Dompet packaging": "cash packaging", "Rekening packaging": "rekening packaging" };
    h += '<div class="m"><div class="mh"><b>Pengeluaran ' + (S.data.tanggal === S.data.hariIni ? "hari ini" : esc(KS.data.sheet)) + '</b></div><p class="hint">Uang buat mitra jangan ditulis di sini, nanti kehitung dua kali. Pencet <b>Bayar</b> di kartunya di menu Sisa.</p>' +
      '<input type="text" id="ks-ket" placeholder="Beli apa? mis. plastik 1/2 kg 2 pak" aria-label="Keterangan pengeluaran">' +
      '<div class="step on1"><span>Jumlah</span>' + uangInput("ks-j", null, "Jumlah pengeluaran") + '</div>' +
      '<div class="who-k"><span class="hint" style="align-self:center">Uang dari</span>' + [["Laci kasir", "Laci"], ["Uang kas", "Tas"], ["Dompet packaging", "Cash packaging"]].concat(pisah ? [["Rekening packaging", "Rekening packaging"]] : []).map(function (x) { return '<button type="button" data-kd="' + x[0] + '" class="' + (KS.dari === x[0] ? "on" : "") + '">' + x[1] + '</button>'; }).join("") + '</div>' +
      '<button type="button" class="pay" id="ks-k"' + (KS.busy ? " disabled" : "") + '>Catat pengeluaran</button>';
    if (L.length) h += '<div class="calc">' + L.map(function (x) { return '<div class="r ks-r"><span>' + esc(x.ket) + '<small class="hint"> · ' + esc(nama[x.dari] || x.dari) + (x.oleh ? " · " + esc(x.oleh) : "") + '</small></span><span>' + rp(x.jumlah) + ' <button type="button" class="btn-s" data-kh="' + x.baris + '" aria-label="Hapus ' + esc(x.ket) + '">✕</button></span></div>'; }).join("") +
      '<div class="r tot"><span>Total</span><span>' + rp(L.reduce(function (a, x) { return a + x.jumlah; }, 0)) + '</span></div></div>';
    h += '</div><p class="hint">Isi angka sesuai hitungan asli, jangan dikarang supaya cocok.</p>';
    box.innerHTML = h;
    ikatLama(box); ikatBuku(box);
    var kesisa = box.querySelector("#ks-kesisa"); if (kesisa) kesisa.onclick = function () { S.tab = "sisa"; S.urut = null; S.saring = null; animasi(); keAtas(); render(); var f = document.querySelector('[data-sf="isi"]'); if (f) f.click(); };
    var angka = function (id) { var v = box.querySelector("#" + id).value.replace(/\D/g, ""); return v === "" ? null : +v; };
    box.querySelectorAll("input.uang").forEach(function (i) { i.onfocus = function () { i.select(); }; i.oninput = function () {
      var v = i.value.replace(/\D/g, ""); i.value = v ? (+v).toLocaleString("id-ID") : "";
      var k = i.closest(".kas-k"), b = k && k.querySelector("[data-kt]"); if (b) { b.className = "pay"; b.textContent = b.dataset.kt; }
    }; });
    var simpan = function (btn, f, pesan) { box.querySelector("#" + btn).onclick = function () { var isi = {}, ada = false; f.forEach(function (x) { isi[x[0]] = angka(x[1]); if (isi[x[0]] != null) ada = true; }); if (!ada) { toast("Isi angkanya dulu."); return; } kirimKas("kasSet", isi, pesan); }; };
    simpan("ks-bm", [["m", "ks-m"]], "Modal pagi tersimpan");
    simpan("ks-b1", [["c1", "ks-c1"]], "Batch 1 tersimpan");
    simpan("ks-b2", [["c2", "ks-c2"], ["q", "ks-q"]], "Batch 2 tersimpan");
    simpan("ks-bt", [["tas", "ks-tas"]], "Hitungan uang hari ini tersimpan");
    box.querySelectorAll("[data-kd]").forEach(function (b) { b.onclick = function () { KS.dari = b.dataset.kd; box.querySelectorAll("[data-kd]").forEach(function (x) { x.classList.toggle("on", x === b); }); }; });
    box.querySelector("#ks-k").onclick = function () {
      var ket = box.querySelector("#ks-ket").value.trim(), j = angka("ks-j");
      if (!ket || !j) { toast("Isi keterangan dan jumlahnya."); return; }
      kirimKas("keluarSet", { ket: ket, jumlah: j, dari: KS.dari }, ket + " " + rp(j) + " dicatat");
    };
    box.querySelectorAll("[data-kh]").forEach(function (b) { b.onclick = function () { var kh = b.dataset.kh, e = L.filter(function (z) { return String(z.baris) === kh; })[0]; if (e && confirm("Yakin hapus pengeluaran " + e.ket + " " + rp(e.jumlah) + "?")) kirimKas("keluarHapus", { baris: /^antre:/.test(kh) ? kh : +kh }, "Pengeluaran dihapus"); }; });
  }

  /* ---------- Laporan owner ---------- */
  var LP = { data: null, busy: false, pesan: "", p: "h", tgl: null };
  // Tampilkan laporan terakhir yang tersimpan di HP dulu, lalu perbarui diam-diam (tidak menunggu layar kosong)
  function muatLaporan() {
    if (!LP.data) { var lama = baca("lapak-laporan", null); if (lama && lama.hari) { LP.data = lama; LP.tgl = LP.tgl || lama.hariIni; } }
    LP.busy = true; LP.pesan = ""; renderLatar();
    api("kelolaLaporan").then(function (res) {
      LP.busy = false; if (sesiHabis(res)) return;
      if (!res.ok) { if (!LP.data) LP.pesan = res.pesan; else toast(res.pesan); }
      else { LP.data = res; LP.tgl = LP.tgl || res.hariIni; tulis("lapak-laporan", res); }
      renderLatar();
    }).catch(function () { LP.busy = false; if (!LP.data) LP.pesan = "Tidak ada sinyal. Laporan butuh internet."; else toast("Tidak ada sinyal, menampilkan laporan terakhir."); renderLatar(); });
  }
  function isoOf(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function dOf(iso) { var p = iso.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function geserHari(iso, n) { var d = dOf(iso); d.setDate(d.getDate() + n); return isoOf(d); }
  function hariPeriode(p, iso) {
    var d = dOf(iso), out = [];
    if (p === "h") return [iso];
    if (p === "m") { var sab = geserHari(iso, -((d.getDay() + 1) % 7)); for (var i = 0; i < 7; i++) out.push(geserHari(sab, i)); return out; }
    var n = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    for (var t = 1; t <= n; t++) out.push(iso.slice(0, 8) + ("0" + t).slice(-2));
    return out;
  }
  function jumlahkan(days) {
    var H = LP.data.hari, r = { psn: 0, jual: 0, hak: 0, laku: 0, pkgJual: 0, pkgModal: 0, pkgCash: 0, bayarCash: 0, keluar: 0, keluarLaci: 0, gaji: 0, c: 0, q: 0, kasHari: 0, harus: 0, masuk: 0, top: {} };
    days.forEach(function (iso) {
      var d = H[iso]; if (!d) return;
      ["jual", "hak", "laku", "pkgJual", "pkgModal", "pkgCash", "pkgLuar", "pkgLuarBank", "keluarDompet", "bayarCash", "keluar", "keluarLaci", "keluarPkg", "gaji", "psn", "psnMasuk", "psnLain", "ongkir"].forEach(function (k) { r[k] = (r[k] || 0) + (d[k] || 0); });
      (d.keluarItem || []).forEach(function (x) { (r.item = r.item || []).push([iso].concat(x)); });
      // Cek penjualan: uang yang lewat laci (batch 1 + 2 − modal + belanja dari laci) + QRIS vs penjualan jajanan + uang pesanan
      if (d.kas && (d.kas.b1 || d.kas.b2)) { r.kasHari++; var cash = d.kas.b1 + d.kas.b2 - d.kas.m; r.c += cash; r.q += d.kas.q; r.masuk += cash + d.keluarLaci + d.kas.q; r.harus += d.jual - (d.psnMasuk || 0) + (d.psnKas || 0) + (d.cabangCash || 0); }
      Object.keys(d.top).forEach(function (n) { var t = r.top[n] || (r.top[n] = [0, 0]); t[0] += d.top[n][0]; t[1] += d.top[n][1]; });
    });
    r.psnMasuk = r.psnMasuk || 0; r.psnLain = r.psnLain || 0; r.omset = r.jual + r.psnLain; return r;   // packaging dihitung terpisah
  }
  // Catatan uang owner + buku isi tas (minggu/bulan). Angka per hari ada di kartuHarus.
  function kotakTas(hari) {
    var T = LP.data.tas;
    if (hari || !T) return '<div class="m"><b class="lbl-k">Uang kamu di lapak</b>' + (T ? '' : '<p class="hint">Mulai dicatat setelah petugas mengisi <b>Hitung isi tas</b> sekali (menu Kas, setelah tutup).</p>') + tombolOwner() + '</div>';
    return '<div class="m"><b class="lbl-k">Isi tas · terakhir ' + tglPendek(T.tanggal) + '</b><div class="calc"><div class="r"><span>Isi tas</span><span>' + rp(T.isi) + '</span></div>' + (T.jatah ? '<div class="r"><span>· jatah packaging (catatan)</span><span>' + rp(T.jatah) + '</span></div>' +
      '<div class="r tot"><span>Uang kas bebas</span><span>' + rp(T.bebas) + '</span></div>' : '') + '</div>' + tombolOwner() + '</div>';
  }
  // Laporan per hari memakai kartu yang sama dengan menu Kas petugas, supaya angkanya tidak pernah beda
  function kasLaporan(iso) {
    var U9 = LP.uang = LP.uang || {};
    if (!(iso in U9)) { U9[iso] = null; api("kas", { tanggal: iso }).then(function (res) { if (sesiHabis(res)) return; U9[iso] = res && res.ok && res.harus || false; renderLatar(); }).catch(function () { delete U9[iso]; }); }
    return U9[iso] ? kartuHarus(U9[iso], iso) : U9[iso] === false ? " " : "";
  }
  var LABEL_OJ = { "Transfer ke lapak": "+ Transfer ke lapak", "Ambil dari lapak": "− Ambil dari lapak", "Ambil jatah packaging": "Pindah dari tas ke dompet", "Hitung dompet packaging": "Hitung isi dompet" };
  function tombolOwner(daftar) {
    daftar = daftar || ["Transfer ke lapak", "Ambil dari lapak"];
    if (LP.owner && daftar.indexOf(LP.owner) >= 0) return '<div class="frm"><label class="w3">' + esc(LABEL_OJ[LP.owner] || LP.owner) + '<input type="text" inputmode="numeric" id="lp-oj" class="uang" placeholder="Rp" aria-label="Jumlah"></label></div><div class="acts"><button type="button" class="pay" id="lp-ook">Simpan</button><button type="button" class="hold" id="lp-obatal">Batal</button></div>';
    return '<div class="ps-act">' + daftar.map(function (j) { return '<button type="button" class="btn-s" data-oj="' + j + '">' + LABEL_OJ[j] + '</button>'; }).join("") + '</div>';
  }
  function viewLaporan(box) {
    if (!LP.data && !LP.busy && !LP.pesan) muatLaporan();
    if (LP.pesan) { box.innerHTML = '<div class="banner">' + esc(LP.pesan) + ' <button type="button" class="btn-s" id="lp-ulang">Coba lagi</button></div>'; box.querySelector("#lp-ulang").onclick = muatLaporan; return; }
    if (!LP.data) { box.innerHTML = '<p class="hint">Mengumpulkan data penjualan…</p>' + kerangka(3); return; }
    var hi = LP.data.hariIni, p = LP.p, iso = LP.tgl, days = hariPeriode(p, iso), r = jumlahkan(days.filter(function (x) { return x <= hi; }));
    var d0 = dOf(days[0]), d1 = dOf(days[days.length - 1]), BL3 = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    var HR = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
    var judul = p === "h" ? HR[d0.getDay()] + ", " + d0.getDate() + " " + BL3[d0.getMonth()] + " " + d0.getFullYear() : p === "m" ? d0.getDate() + " " + BL3[d0.getMonth()] + " – " + d1.getDate() + " " + BL3[d1.getMonth()] : BLN[d0.getMonth()] + " " + d0.getFullYear();
    // Laba usaha = jualan (sebelum operasional). Belanja stok packaging tidak dikurangkan lagi: sudah masuk lewat modal packaging terjual.
    var gaji = p === "b" ? r.gaji : 0, keluarPkg = (r.keluarPkg || 0) + (r.keluarDompet || 0), operasional = r.keluar - keluarPkg - (r.ongkir || 0);   // ongkir pesanan: uang pemesan yang diteruskan ke driver
    var labaUsaha = r.jual + r.psnLain - r.hak, profit = labaUsaha - operasional - gaji, untungPkg = r.pkgJual - r.pkgModal;   // packaging terpisah, tidak masuk laba jajanan
    // Banding dengan hari yang sama minggu lalu. Hari ini tidak ikut karena jualannya belum selesai.
    var lewat = p === "b" ? [] : days.filter(function (x) { return x < hi; }), dulu = lewat.map(function (x) { return geserHari(x, -7); }), banding = "";
    if (lewat.length && dulu.every(function (x) { return LP.data.hari[x]; })) {
      var beda = jumlahkan(lewat).omset - jumlahkan(dulu).omset;
      banding = '<span>' + (beda ? (beda > 0 ? "▲ naik " : "▼ turun ") + rp(Math.abs(beda)) : "sama") + (p === "m" && days[days.length - 1] >= hi ? " sampai kemarin" : "") + ' dibanding ' + (p === "h" ? HR[d0.getDay()] + " lalu" : "minggu sebelumnya") + '</span>';
    }
    var maju = days[days.length - 1] >= hi, mundur = days[0] <= Object.keys(LP.data.hari).sort()[0];
    var h = (LP.busy ? '<p class="sync wait lp-upd"><i></i><span>Memperbarui angka terbaru…</span></p>' : '') + '<div class="seg3">' + [["h", "Hari"], ["m", "Minggu"], ["b", "Bulan"]].map(function (x) { return '<button type="button" data-lp="' + x[0] + '" class="' + (p === x[0] ? "on" : "") + '">' + x[1] + '</button>'; }).join("") + '</div>' +
      '<div class="nav-k"><button type="button" class="btn-s" id="lp-prev" aria-label="Sebelumnya"' + (mundur ? " disabled" : "") + '>‹</button><b>' + judul + '</b><button type="button" class="btn-s" id="lp-next" aria-label="Berikutnya"' + (maju ? " disabled" : "") + '>›</button></div>' +
      '<div class="lp-hero"><small>Omset</small><b>' + rp(r.omset) + '</b><span>' + r.laku.toLocaleString("id-ID") + ' pcs jajanan laku' + (r.psn ? " · uang pesanan " + rp(r.psn) : "") + '</span>' + banding + '</div>' +
      '<div class="lp-tiles"><div><small>Laba usaha</small><b class="' + (labaUsaha < 0 ? "neg" : "") + '">' + rp(labaUsaha) + '</b>' + (r.omset ? '<em>margin ' + Math.round(labaUsaha / r.omset * 100) + '%</em>' : '') + '</div>' +
      '<div><small>Hak mitra</small><b>' + rp(r.hak) + '</b></div><div><small>Cash penjualan</small><b>' + rp(r.c) + '</b></div><div><small>QRIS</small><b>' + rp(r.q) + '</b></div></div>';
    // Grafik: hari -> 7 hari terakhir; minggu -> per hari; bulan -> per minggu (Sabtu-Jumat)
    var bars = [];
    if (p === "b") { var j = {}; days.forEach(function (x) { if (x > hi) return; var dd = dOf(x), jm = geserHari(x, (5 - dd.getDay() + 7) % 7); (j[jm] = j[jm] || []).push(x); }); Object.keys(j).sort().forEach(function (jm) { var dd = dOf(jm); bars.push(["s.d. " + dd.getDate(), jumlahkan(j[jm]).omset, jm === Object.keys(j).sort().pop()]); }); }
    else { var ds = p === "m" ? days : [6, 5, 4, 3, 2, 1, 0].map(function (n) { return geserHari(iso, -n); }); ds.forEach(function (x) { bars.push([HR[dOf(x).getDay()].slice(0, 3) + " " + dOf(x).getDate(), x > hi ? 0 : jumlahkan([x]).omset, x === iso]); }); }
    var mx = Math.max.apply(null, bars.map(function (b) { return b[1]; })) || 1, w = 320 / bars.length, svg = "";
    [0, 0.5, 1].forEach(function (g) { var y = 12 + 96 * (1 - g); svg += '<line x1="10" x2="330" y1="' + y + '" y2="' + y + '" class="gl"/>'; });
    bars.forEach(function (b, i) {
      var bh = 96 * b[1] / mx, x = 10 + i * w + w * 0.18, bw = w * 0.64, y = 108 - bh;
      svg += '<rect x="' + x + '" y="' + (b[1] ? y : 106) + '" width="' + bw + '" height="' + (b[1] ? bh : 2) + '" rx="3" class="' + (b[2] ? "b1" : "b2") + '"/>';
      if (b[1]) svg += '<text x="' + (x + bw / 2) + '" y="' + (y - 3) + '" text-anchor="middle">' + (b[1] >= 1e6 ? (b[1] / 1e6).toFixed(1) + "jt" : Math.round(b[1] / 1000) + "rb") + '</text>';
      svg += '<text x="' + (x + bw / 2) + '" y="124" text-anchor="middle">' + b[0] + '</text>';
    });
    h += '<div class="m"><b class="lbl-k">' + (p === "b" ? "Omset per minggu" : p === "m" ? "Omset per hari" : "Omset 7 hari terakhir") + '</b><svg viewBox="0 0 340 132" width="100%" role="img" aria-label="Grafik omset">' + svg + '</svg></div>';
    h += '<div class="m"><b class="lbl-k">Rincian laba usaha</b><div class="calc">' +
      '<div class="r"><span>Penjualan jajanan</span><span>' + rp(r.jual) + '</span></div>' + (r.psnLain ? '<div class="r"><span>Pesanan (di luar setoran harian)</span><span>' + rp(r.psnLain) + '</span></div>' : '') + '<div class="r minus"><span>Hak mitra</span><span>' + rp(-r.hak) + '</span></div>' +

      '<div class="r tot"><span>Laba usaha</span><span>' + rp(labaUsaha) + '</span></div></div></div>';
    var krT = LP.data.kresekTanggung;
    if (p === "m" && krT) h += '<div class="m"><b class="lbl-k">Kresek yang kamu tanggung</b><div class="calc"><div class="r"><span>' + judul + (days[6] > hi ? ' <small class="hint">sampai hari ini</small>' : '') + '</span><span>' + rp(krT[days[6]] || 0) + '</span></div></div><p class="hint">Kresek mitra yang bebas, jadi nggak dipotong dari mereka. Belum dikurangi dari laba di atas.</p></div>';
    // Keuangan packaging: terpisah dari laba jajanan
    var belanjaPkg = (r.item || []).filter(function (x) { return /packaging$/i.test(x[3]); }), Bk = LP.data.pkgBuku, Dp = LP.data.dompet, Tj = LP.data.tas;
    h += '<div class="m"><b class="lbl-k">Usaha packaging (terpisah)</b><div class="calc"><div class="r"><span>Jual ke mitra</span><span>' + rp(r.pkgJual - (r.pkgLuar || 0)) + '</span></div>' +
      '<div class="r"><span>Jual ke pembeli luar' + (r.pkgLuarBank ? '<small class="hint"> · ' + rp(r.pkgLuarBank) + ' lewat transfer/QRIS</small>' : '') + '</span><span>' + rp(r.pkgLuar || 0) + '</span></div><div class="r minus"><span>Modal yang terjual</span><span>' + rp(-r.pkgModal) + '</span></div>' +
      '<div class="r tot"><span>Untung packaging</span><span>' + rp(untungPkg) + '</span></div>' +
      (belanjaPkg.length ? belanjaPkg.map(function (x) { return '<div class="r"><span class="hint">Belanja stok: ' + esc(x[1]) + (p !== "h" ? " · " + tglPendek(x[0]) : "") + '</span><span class="hint">' + rp(x[2]) + '</span></div>'; }).join("") : '') + '</div>' +
      '<p class="hint">Tidak dihitung di laba jajanan. Belanja stok cuma catatan uang keluar.</p>' +
      '<b class="lbl-k" style="margin-top:10px;display:block">Uang packaging sekarang</b><div class="calc">' + (Bk ?
      '<div class="r"><span>Cash packaging</span><span>' + rp(Bk.cash) + '</span></div><div class="r"><span>Di rekening</span><span>' + rp(Bk.bank) + '</span></div>' + (Bk.tunggu ? '<div class="r"><span>Nunggu dipotong</span><span>' + rp(Bk.tunggu) + '</span></div>' : '') +
      '<div class="r tot"><span>Total</span><span>' + rp(Bk.cash + Bk.bank + Bk.tunggu) + '</span></div></div><button type="button" class="hold" data-buku>Buku packaging ›</button></div>' :
      '<div class="r"><span>Dompet packaging (cash)' + (Dp && !Dp.dariHitung ? '<small class="hint"> · dihitung dari ' + tglPendek(Dp.mulai) + '</small>' : '') + '</span><span>' + (Dp ? rp(Dp.isi) : "–") + '</span></div>' +
      '<div class="r"><span>Masih di tas lapak<small class="hint"> · dari mitra (potong setoran / cash)</small></span><span>' + (Tj ? rp(Tj.jatah) : "–") + '</span></div></div>' +
      tombolOwner(["Ambil jatah packaging", "Hitung dompet packaging"]) + '</div>');
    var items = (r.item || []).filter(function (x) { return !/packaging$/i.test(x[3]) && String(x[1]).indexOf("Ongkir pesanan ") !== 0; }), nama = { "Laci kasir": "laci", "Uang kas": "tas" };
    h += '<div class="m"><b class="lbl-k">Pengeluaran operasional</b>' + (items.length ? '<div class="calc">' + items.map(function (x) { return '<div class="r"><span>' + esc(x[1]) + '<small class="hint"> · ' + (p !== "h" ? tglPendek(x[0]) + " · " : "") + (nama[x[3]] || esc(x[3])) + '</small></span><span>' + rp(x[2]) + '</span></div>'; }).join("") +
      '<div class="r tot"><span>Total operasional</span><span>' + rp(operasional) + '</span></div></div>' : '<p class="hint">Tidak ada pengeluaran operasional.</p>') +
      (r.ongkir ? '<p class="hint">Ongkir pesanan ' + rp(r.ongkir) + ' dibayar ke driver dari laci. Itu uang dari pemesan, jadi tidak dihitung biaya.</p>' : '') +
 '</div>';
    h += '<div class="m"><b class="lbl-k">Laba bersih</b><div class="calc"><div class="r"><span>Laba usaha</span><span>' + rp(labaUsaha) + '</span></div><div class="r minus"><span>Operasional</span><span>' + rp(-operasional) + '</span></div>' +
      (p === "b" ? '<div class="r minus"><span>Gaji</span><span>' + rp(-gaji) + '</span></div>' : '') +
      '<div class="r tot"><span>Laba bersih</span><span class="' + (profit < 0 ? "neg" : "") + '">' + rp(profit) + '</span></div></div>' +
      '<p class="hint">Laba jajanan saja, packaging terpisah di atas. ' + (p === "h" ? "Harian bisa minus kalau hari itu ada belanja operasional besar. " : "") + (p !== "b" ? "Gaji dikurangi di laporan bulanan." : "") + '</p></div>';
    if (p === "h") h += kasLaporan(iso) || '<div class="m"><b class="lbl-k">Uang yang harus ada</b><p class="hint">Menghitung…</p></div>';
    else if (r.kasHari) {
      h += '<div class="m"><b class="lbl-k">Cek penjualan · ' + r.kasHari + ' hari yang diisi</b><div class="calc">' +
        '<div class="r"><span>Dari barang terjual (jajanan, pesanan, cabang)</span><span>' + rp(r.harus) + '</span></div><div class="r"><span>Uang masuk (laci + QRIS)</span><span>' + rp(r.masuk) + '</span></div>' +
        '<div class="r tot"><span>Selisih</span>' + chipSelisih(r.masuk - r.harus) + '</div></div>' +
        '<p class="hint">Uang masuk = batch 1 + batch 2 − modal pagi + belanja dari laci + QRIS. Bayar mitra tidak ikut, karena pakai uang tas.</p></div>';
    }
    h += kotakTas(p === "h");
    if (LP.data.belum.length && (p !== "h" || iso === hi)) {
      var tb = LP.data.belum.reduce(function (a, x) { return a + x[1]; }, 0);
      h += '<div class="m"><b class="lbl-k">Uang mitra belum diambil</b><div class="calc">' + LP.data.belum.map(function (x) { return '<div class="r"><span>' + esc(x[0]) + '<small class="hint"> · ' + esc(x[2]) + '</small></span><span>' + rp(x[1]) + '</span></div>'; }).join("") +
        '<div class="r tot"><span>Total titipan di kas</span><span>' + rp(tb) + '</span></div></div><p class="hint">Ini uang mitra, bukan profit.</p></div>';
    }
    var top = Object.keys(r.top).map(function (n) { return [n, r.top[n][0], r.top[n][1]]; }).sort(function (a, b) { return b[2] - a[2]; }).slice(0, 5);
    if (top.length) h += '<div class="m"><b class="lbl-k">Mitra terlaris</b><div class="calc">' + top.map(function (t, i) { return '<div class="r"><span>' + (i + 1) + ". " + esc(t[0]) + '<small class="hint"> · ' + t[1] + ' pcs</small></span><span>' + rp(t[2]) + '</span></div>'; }).join("") + '</div></div>';
    h += '<button type="button" class="hold" id="lp-muat">↻ Muat ulang laporan</button>';
    box.innerHTML = h; ikatBuku(box);
    var kunci = p + days[0];
    if (GERAK.omset && GERAK.omset.kunci !== kunci) angkaGerak(box.querySelector(".lp-hero b"), GERAK.omset.rp, r.omset);
    GERAK.omset = { kunci: kunci, rp: r.omset };
    box.querySelectorAll("[data-lp]").forEach(function (b) { b.onclick = function () { LP.p = b.dataset.lp; render(); }; });
    var lompat = function (arah) {
      if (p === "h") LP.tgl = geserHari(iso, arah); else if (p === "m") LP.tgl = geserHari(iso, 7 * arah);
      else { var dd = dOf(iso); LP.tgl = isoOf(new Date(dd.getFullYear(), dd.getMonth() + arah, 1)); }
      if (LP.tgl > hi) LP.tgl = hi; render();
    };
    box.querySelector("#lp-prev").onclick = function () { lompat(-1); }; box.querySelector("#lp-next").onclick = function () { lompat(1); };
    box.querySelector("#lp-muat").onclick = function () { LP.data = null; LP.uang = null; muatLaporan(); };
    box.querySelectorAll("[data-oj]").forEach(function (b) { b.onclick = function () { LP.owner = b.dataset.oj; render(); var i = document.getElementById("lp-oj"); if (i) i.focus(); }; });
    var ob = box.querySelector("#lp-obatal"); if (ob) ob.onclick = function () { LP.owner = null; render(); };
    var ok = box.querySelector("#lp-ook");
    if (ok) ok.onclick = function () {
      var j = +box.querySelector("#lp-oj").value.replace(/\D/g, ""), jenis = LP.owner, isiV = box.querySelector("#lp-oj").value.trim(); if (!j && !(jenis === "Hitung dompet packaging" && isiV !== "")) { toast("Isi jumlahnya dulu."); return; }
      api("kelolaKasOwner", { jenis: jenis, jumlah: j }).then(function (res) { if (sesiHabis(res)) return; toast(res.ok ? (LABEL_OJ[jenis] || jenis) + " " + rp(j) + " dicatat" : res.pesan); if (res.ok) { LP.owner = null; LP.data = null; LP.uang = null; muatLaporan(); } })
        .catch(function () { toast("Tidak ada sinyal. Coba lagi."); });
    };
  }

  /* ---------- Setoran hari lalu: utang mitra tunai dari hari-hari sebelumnya, dipisah dari uang hari ini ---------- */
  // Server memberi 'lalu' = utang sebelum hari ini. Dikeluarkan dari kartu hari ini, jadi semua hitungan di layar cuma hari ini.
  function pisahLama(m) {
    if (m.tipe !== "cash" || !(m.lalu > 0)) return;
    m.lama = m.lalu; m.saldo -= m.lalu; m.tagihan -= m.lalu; delete m.lalu; delete m.kresekLama;   // kresek minggu lalu sudah terhitung di utang lamanya
    if (S.ikut[S.tanggal + "|" + m.row]) ikutLama(m, true);
  }
  // Centang di kartu Sisa: utang lama ikut dibayar bareng kartu hari ini (ikut), atau tetap terpisah (lama)
  S.ikut = {};
  function ikutLama(m, ya) {
    var rpL = ya ? m.lama : -m.ikut; if (!rpL) return;
    m.saldo += rpL; m.tagihan += rpL; if (ya) { m.ikut = m.lama; delete m.lama; } else { m.lama = m.ikut; delete m.ikut; }
  }
  function mitraLama() { return S.data && S.data.tanggal === S.data.hariIni ? S.data.mitra.filter(function (x) { return x.lama; }) : []; }
  function tombolLama() {
    var L = mitraLama();
    return L.length ? '<button type="button" class="tf-drop" data-lama=""><span class="tfj"><b>Setoran hari lalu</b><small>' + L.length + ' mitra</small></span><b>' + rp(L.reduce(function (a, x) { return a + x.lama; }, 0)) + '</b><span class="ar">›</span></button>' : "";
  }
  function ikatLama(box) { box.querySelectorAll("[data-lama]").forEach(function (b) { b.onclick = function () { popLama(b.dataset.lama); }; }); }
  var LM = { data: null, pilih: {}, busy: false };   // pilih: { row: "" (semua hari) | tanggal (cuma sampai tanggal itu) }
  function popLama(row) {
    var d = document.createElement("div"); d.id = "lamaPop"; d.className = "lain buka";
    d.innerHTML = '<div class="scrim" data-tt></div><div class="sheet lm" role="dialog" aria-label="Setoran hari lalu"><div class="grab"></div><div class="mh"><b>Setoran hari lalu</b><button type="button" class="btn-s" data-tt>Tutup</button></div><div class="lm-i"><p class="hint">Memuat…</p></div></div>';
    document.body.appendChild(d); LM.data = null; LM.pilih = {}; if (row) LM.pilih[row] = "";
    d.querySelectorAll("[data-tt]").forEach(function (b) { b.onclick = function () { d.remove(); }; });
    muatLama(d);
  }
  function muatLama(d) {
    api("setoranLama").then(function (res) {
      LM.busy = false; if (sesiHabis(res)) return void d.remove();
      if (!res.ok) { d.querySelector(".lm-i").innerHTML = '<div class="banner">' + esc(res.pesan || "Gagal memuat.") + '</div>'; return; }
      LM.data = res; isiLama(d);
    }).catch(function () { LM.busy = false; d.querySelector(".lm-i").innerHTML = '<div class="banner">Tidak ada sinyal. Daftar ini butuh internet.</div>'; });
  }
  function rpLama(x) { var t = LM.pilih[x.row]; return t ? x.hari.filter(function (h) { return h[0] === t; })[0][2] : x.rp; }
  function isiLama(d) {
    var L = LM.data.mitra.filter(function (x) { return x.tipe === "cash"; }).sort(function (a, b) { return a.nama.localeCompare(b.nama); }), sheet = d.querySelector(".sheet"), gulir = sheet.scrollTop;
    L.forEach(function (x) { var t = LM.pilih[x.row]; if (t && !x.hari.some(function (h) { return h[0] === t; })) LM.pilih[x.row] = ""; });
    var P = L.filter(function (x) { return x.row in LM.pilih; }), tot = P.reduce(function (a, x) { return a + rpLama(x); }, 0), B = LM.data.baru, CARA = { dulu: "sudah dibayar", cash: "pakai uang hari ini", transfer: "ditransfer" };
    var h = !L.length ? '<p class="hint">Semua setoran hari lalu sudah lunas ✓</p>' : '<p class="hint">Yang belum tercatat dibayar sampai kemarin. Centang kalau uangnya sudah atau mau dikasih.</p><div>' +
      (L.length < 2 ? '' : '<label class="tf"><input type="checkbox" data-ls' + (P.length === L.length ? " checked" : "") + '><span class="nm"><b>Pilih semua</b><small>' + L.length + ' mitra</small></span><span class="amt">' + rp(L.reduce(function (a, x) { return a + x.rp; }, 0)) + '</span></label>') +
      L.map(function (x) {
        var H = x.hari, ada = x.row in LM.pilih, pilihan = H.slice(0, -1).filter(function (z) { return z[2] > 0; });
        return '<label class="tf"><input type="checkbox" data-l="' + x.row + '"' + (ada ? " checked" : "") + '><span class="nm"><b>' + esc(x.nama) + '</b><small>' +
          (H.length > 3 ? H.length + " hari, " + tglDM(H[0][0]) + " sampai " + tglDM(H[H.length - 1][0]) : H.map(function (z) { return '<span class="ut">' + tglDM(z[0]) + (H.length > 1 ? " " + rp(z[1]) : "") + '</span>'; }).join(" · ")) + '</small></span><span class="amt">' + rp(ada ? rpLama(x) : x.rp) + '</span></label>' +
          (ada && pilihan.length ? '<select data-lt="' + x.row + '" aria-label="Sampai tanggal berapa, ' + esc(x.nama) + '"><option value="">Semua hari · ' + rp(x.rp) + '</option>' + pilihan.reverse().map(function (z) { return '<option value="' + z[0] + '"' + (LM.pilih[x.row] === z[0] ? " selected" : "") + '>Cuma sampai ' + tglDM(z[0]) + ' · ' + rp(z[2]) + '</option>'; }).join("") + '</select>' : '');
      }).join("") + '</div>';
    if (B.length) h += '<div class="lm-r"><b class="lbl-k">Dicatat hari ini</b>' + B.map(function (b) { return '<div class="tf"><span class="nm"><b>' + esc(b.nama) + '</b><small>' + CARA[b.lewat] + ' · ' + esc(b.oleh) + '</small></span><span class="amt">' + rp(b.rp) + '</span>' + (b.bisa ? '<button type="button" class="btn-s" data-lx="' + b.id + '">Batalkan</button>' : '') + '</div>'; }).join("") + '</div>';
    if (P.length) h += '<div class="lm-b"><b>' + (P.length === 1 ? esc(P[0].nama) : P.length + " mitra") + ' · ' + rp(tot) + '</b><button type="button" class="pay" data-lw="dulu"' + (LM.busy ? " disabled" : "") + '>Sudah dibayar, cuma dicatat</button><div class="acts"><button type="button" class="hold" data-lw="cash"' + (LM.busy ? " disabled" : "") + '>Bayar pakai uang hari ini</button><button type="button" class="hold" data-lw="transfer"' + (LM.busy ? " disabled" : "") + '>Sudah ditransfer</button></div></div>';
    d.querySelector(".lm-i").innerHTML = h; sheet.scrollTop = gulir;
    var ls = d.querySelector("[data-ls]"); if (ls) ls.onchange = function () { LM.pilih = {}; if (ls.checked) L.forEach(function (x) { LM.pilih[x.row] = ""; }); isiLama(d); };
    d.querySelectorAll("[data-l]").forEach(function (c) { c.onchange = function () { if (c.checked) LM.pilih[c.dataset.l] = ""; else delete LM.pilih[c.dataset.l]; isiLama(d); }; });
    d.querySelectorAll("[data-lt]").forEach(function (s) { s.onchange = function () { LM.pilih[s.dataset.lt] = s.value; isiLama(d); }; });
    var kirimLama = function (aksi, isi, pesan) {
      LM.busy = true; isiLama(d);
      api(aksi, isi).then(function (res) {
        if (sesiHabis(res)) return void d.remove();
        var gagal = res.ok ? (res.hasil || []).filter(function (x) { return !x.ok; }) : [{ pesan: res.pesan }];
        if (gagal.length) alert("Belum bisa:\n" + gagal.map(function (x) { return "• " + x.pesan; }).join("\n")); else toast(pesan);
        LM.pilih = {}; muatLama(d); muatHari(true); if (S.tab === "kas") muatKas();
      }).catch(function () { LM.busy = false; toast("Tidak ada sinyal. Coba lagi."); LM.pilih = {}; muatLama(d); });   // jawaban hilang di jalan: ambil daftar terbaru dulu
    };
    d.querySelectorAll("[data-lw]").forEach(function (b) { b.onclick = function () {
      var w = b.dataset.lw, siapa = P.length === 1 ? P[0].nama : P.length + " mitra";
      if (!confirm((w === "cash" ? "Bayar " + siapa + " " + rp(tot) + " pakai uang hari ini?" : "Catat " + siapa + " sudah " + (w === "dulu" ? "dibayar " : "ditransfer ") + rp(tot) + "?") + "\n\n" + (w === "cash" ? "Uang yang harus ada hari ini berkurang " + rp(tot) + "." : "Uang hari ini tidak berkurang.") + " Kalau salah, bisa dibatalkan hari ini.")) return;
      kirimLama("lunasTandai", { lewat: w, rows: P.map(function (x) { return { row: x.row, tanggal: LM.pilih[x.row] || geserHari(LM.data.hariIni, -1), jumlah: rpLama(x) }; }) }, siapa + " dicatat " + rp(tot));
    }; });
    d.querySelectorAll("[data-lx]").forEach(function (b) { b.onclick = function () { if (confirm("Batalkan catatan ini? Setorannya balik ke daftar belum dibayar.")) kirimLama("lunasBatal", { id: +b.dataset.lx }, "Dibatalkan"); }; });
  }

  /* ---------- Rekap harian: semua mitra dalam satu tabel, untuk cek yang belum diinput ---------- */
  var RK = { f: "" };
  function statusRekap(x) {
    if (!x.kirim && !x.saldo) return ["off", "Tidak setor"];
    if (x.kirim && x.sisa == null) return ["bad", "Belum isi sisa"];
    var c = hitung(x);
    // Sudah beres lewat jalur lain: ditandai lunas di Rekap, nota Bayar, atau dibayar di hari sesudahnya
    if (x.tandaLunas) return ["ok", "Ditandai lunas ✓"];
    if (x.nota && !/^Lunas/.test(x.status || "")) return ["ok", "Nota #" + x.nota + " ✓"];
    if (x.lunasPada && !/^Lunas/.test(x.status || "")) return ["ok", "Lunas " + tglPendek(x.lunasPada).replace(/ \d{4}$/, "") + " ✓"];
    if (x.tipe === "transfer") return x.status === "Lunas Transfer" ? ["ok", "Ditransfer ✓"] : c.bayar > 0 ? ["tr", "Transfer"] : ["ok", "Tidak ada"];
    if (x.status === "Lunas Cash") return ["ok", c.bayar < 0 ? "Lunas kurang ✓" : "Dibayar ✓"];
    if (x.status === "Belum Bayar") return ["wt", c.bayar < 0 ? "Potong besok" : "Ditahan"];
    if (c.bayar < 0) return ["wt", "Kurang bayar"];
    if (c.bayar > 0) return ["wt", "Belum dibayar"];
    return ["ok", "Tidak ada"];
  }
  // Tandai lunas (owner): untuk yang sebenarnya sudah dibayar tapi tidak tercatat. Tidak mengurangi kas, bisa dibatalkan.
  function bisaLunas() { return S.sesi && S.sesi.peran === "owner" && !S.offline; }
  function bisaDitandai(L) { return L.filter(function (t) { return (t.s[0] === "wt" || t.s[0] === "tr") && t.c.bayar > 0 && !t.x.tandaLunas && !t.x.lama; }); }   // ada utang lama: ditandai dari daftar Setoran hari lalu
  function tombolLunas(t) {
    if (!bisaLunas()) return "";
    if (t.x.tandaLunas) return ' <button type="button" class="btn-s rk-lb" data-lb="' + t.x.tandaLunas + '">Batal</button>';
    return bisaDitandai([t]).length ? ' <button type="button" class="btn-s rk-lt" data-lt="' + t.x.row + '">Lunas</button>' : "";
  }
  function kirimLunas(L) {
    var tot = L.reduce(function (a, t) { return a + t.c.bayar; }, 0);
    var teks = L.length === 1 ? "Tandai " + L[0].x.nama + " sudah dibayar " + rp(tot) + "?" : "Tandai " + L.length + " mitra sudah dibayar, total " + rp(tot) + "?";
    if (!confirm(teks + "\n\nSemua utang sampai " + tglPendek(S.data.tanggal) + " dianggap lunas. Kas tidak berkurang (uangnya dianggap sudah keluar sebelumnya). Bisa dibatalkan.")) return;
    S.muat = true; renderLatar();
    api("lunasTandai", { tanggal: S.data.tanggal, rows: L.map(function (t) { return { row: t.x.row, jumlah: t.c.bayar }; }) }).then(function (res) {
      S.muat = false;
      if (sesiHabis(res)) return;
      if (!res.ok) { toast(res.pesan || "Gagal."); renderLatar(); return; }
      var gagal = (res.hasil || []).filter(function (h) { return !h.ok; }), ok = (res.hasil || []).length - gagal.length;
      if (gagal.length) alert((ok ? ok + " ditandai lunas.\n\n" : "") + "Belum bisa:\n" + gagal.map(function (h) { return "• " + h.pesan; }).join("\n"));
      else toast(ok === 1 ? "Ditandai lunas" : ok + " mitra ditandai lunas");
      muatHari();
    }).catch(function () { S.muat = false; toast("Tidak ada sinyal. Coba lagi."); renderLatar(); });
  }
  function ikatLunas(box, tampil) {
    box.querySelectorAll("[data-lt]").forEach(function (b) { b.onclick = function () {
      var t = tampil.filter(function (z) { return String(z.x.row) === b.dataset.lt; })[0]; if (t) kirimLunas([t]); }; });
    var sm = box.querySelector(".rk-semua"); if (sm) sm.onclick = function () { kirimLunas(bisaDitandai(tampil)); };
    box.querySelectorAll("[data-lb]").forEach(function (b) { b.onclick = function () {
      var t = tampil.filter(function (z) { return String(z.x.tandaLunas) === b.dataset.lb; })[0];
      if (!t || !confirm("Batalkan tanda lunas " + t.x.nama + "? Utangnya muncul lagi seperti sebelumnya.")) return;
      S.muat = true; renderLatar();
      api("lunasBatal", { id: +b.dataset.lb }).then(function (res) {
        S.muat = false;
        if (sesiHabis(res)) return;
        if (!res.ok) { alert(res.pesan || "Gagal."); renderLatar(); return; }
        toast("Tanda lunas dibatalkan"); muatHari();
      }).catch(function () { S.muat = false; toast("Tidak ada sinyal. Coba lagi."); renderLatar(); });
    }; });
  }
  function viewRekap(box) {
    var L = S.data.mitra.map(function (x) { return { x: x, s: statusRekap(x), c: hitung(x) }; }), n = {};
    L.forEach(function (t) { n[t.s[0]] = (n[t.s[0]] || 0) + 1; });
    var aktif = L.filter(function (t) { return t.s[0] !== "off"; });
    var f = RK.f, tampil = (f === "off" ? L.filter(function (t) { return t.s[0] === "off"; }) : aktif.filter(function (t) { return !f || t.s[0] === f || f === "wt" && t.s[0] === "tr"; }));
    var h = '<div class="who-k rk-f sar">' + [["", "Semua", aktif.length], ["bad", "Belum isi", n.bad || 0], ["wt", "Belum dibayar", (n.wt || 0) + (n.tr || 0)], ["ok", "Beres", n.ok || 0], ["off", "Tidak setor", n.off || 0]].map(function (z) {
        return '<button type="button" data-rf="' + z[0] + '" class="' + (f === z[0] ? "on" : "") + '">' + z[1] + ' <span class="rk-n ' + z[0] + '">' + z[2] + '</span></button>'; }).join("") + '</div>';
    if (!tampil.length) h += '<p class="hint">' + (f === "bad" ? "Semua sisa sudah diisi ✓" : f === "wt" ? "Semua sudah dibayar ✓" : "Tidak ada.") + '</p>';
    else h += '<div class="rkl">' + tampil.map(function (t) {
      var x = t.x, laku = t.c.laku, pn = pecah(x.nama);
      return '<div class="m br">' + noK(x.nomor) + '<button type="button" class="bn" data-rn="' + esc(x.nama) + '"><b>' + esc(pn[0]) + '</b><small>' + (pn[1] ? '<span class="ut">' + esc(pn[1]) + ' ·</span> ' : "") + '<span class="ut">' + (laku == null ? (x.kirim ? "masuk " + x.kirim : "tidak setor") : "laku " + laku + " dari " + (x.kirim || 0)) + '</span></small></button>' +
        (x.kirim && x.sisa == null ? '<input class="rk-in" data-rs="' + esc(x.nama) + '" inputmode="numeric" placeholder="Sisa" aria-label="Sisa ' + esc(x.nama) + '">' : '<div class="ba"><b>' + (laku == null && !t.c.bayar ? "–" : rp(t.c.bayar)) + '</b><small class="st-' + t.s[0] + '">' + t.s[1] + '</small></div>') + (f === "wt" || t.x.tandaLunas ? tombolLunas(t) : "") + '</div>';
    }).join("") + '</div>' + (bisaLunas() && f === "wt" && bisaDitandai(tampil).length > 1 ? '<button type="button" class="btn-s rk-semua">Tandai ' + bisaDitandai(tampil).length + ' mitra di daftar ini lunas</button>' : "") +
      '<p class="hint">Sisa yang belum diisi bisa langsung diketik di sini. Pencet nama mitra untuk membuka kartunya.' + (bisaLunas() ? ' Mitra yang sebenarnya sudah dibayar bisa ditandai lunas di saringan <b>Belum dibayar</b>. Ini tidak mengurangi kas, dan bisa dibatalkan.' : "") + '</p>';
    box.innerHTML = h;
    var beres = n.ok || 0, utang = aktif.filter(function (t) { return t.s[0] === "wt" || t.s[0] === "tr"; }).reduce(function (a, t) { return a + Math.max(0, t.c.bayar); }, 0);
    ringkas(rp(utang), "belum dibayar ke mitra", [[beres + "/" + aktif.length, "mitra beres"]], Math.round(beres / Math.max(1, aktif.length) * 100));
    ikatLunas(box, tampil);
    box.querySelectorAll("[data-rf]").forEach(function (b) { b.onclick = function () { RK.f = b.dataset.rf; render(); }; });
    // Belum isi sisa: ketik langsung di tabel Rekap (Enter = simpan, lanjut ke kotak berikutnya)
    box.querySelectorAll("[data-rs]").forEach(function (inp, i, semua) {
      inp.onkeydown = function (e) { if (e.key === "Enter") inp.blur(); };
      inp.onchange = function () {
        var n = parseInt(inp.value.replace(/\D/g, ""), 10), x = S.data.mitra.filter(function (m) { return m.nama === inp.dataset.rs; })[0];
        if (isNaN(n) || !x) return;
        var nx = semua[i + 1] && semua[i + 1].dataset.rs;
        catat(x, "sisa", Math.min(n, x.kirim || 0), x.nama + " sisa " + Math.min(n, x.kirim || 0));
        if (nx) setTimeout(function () { var e = document.querySelector('[data-rs="' + nx.replace(/"/g, '\\"') + '"]'); if (e) e.focus(); }, 50);
      };
    });
    box.querySelectorAll("[data-rn]").forEach(function (b) { b.onclick = function () { var x = S.data.mitra.filter(function (m) { return m.nama === b.dataset.rn; })[0]; S.tab = x && !x.kirim ? "pagi" : "sisa"; S.saring = null; S.q = b.dataset.rn; animasi(); render(); }; });
  }

  /* ---------- Stok kresek (di tab Pack) ---------- */
  var KR = { data: null, busy: false, pesan: "", uk: null, pak: 1 };
  function muatKresek() {
    KR.busy = true; KR.pesan = "";
    api("kresek").then(function (res) { KR.busy = false; if (sesiHabis(res)) return; if (!res.ok) KR.pesan = res.pesan; else KR.data = res.kresek; renderLatar(); })
      .catch(function () { KR.busy = false; KR.pesan = "Tidak ada sinyal untuk memuat stok kresek."; renderLatar(); });
  }
  function viewKresek(box) {
    if (!box) return;
    if (!KR.data && !KR.busy && !KR.pesan) muatKresek();
    if (KR.pesan) { box.innerHTML = '<div class="banner">' + esc(KR.pesan) + ' <button type="button" class="btn-s" id="kr-ulang">Coba lagi</button></div>'; box.querySelector("#kr-ulang").onclick = muatKresek; return; }
    if (!KR.data) { box.innerHTML = '<div class="m"><b>Stok kresek</b><p class="hint">Memuat…</p></div>'; return; }
    var L = KR.data; KR.uk = KR.uk || (L[0] && L[0].ukuran);
    var h = '<div class="m"><div class="mh"><b>Stok kresek</b><small class="hint">berkurang otomatis dari jajanan laku</small></div>';
    L.forEach(function (k) {
      var pak = k.sisa / k.isi, sisaHari = k.pakaiHari ? Math.floor(k.sisa / k.pakaiHari) : null, low = k.dihitung && (pak <= k.batas || sisaHari != null && sisaHari <= 3);
      h += '<div class="kr-row"><span><b>Ukuran ' + k.ukuran + '</b><small class="hint">1 pak = ' + k.isi + ' lembar' + (k.pakaiHari ? ' · terpakai ±' + k.pakaiHari + ' lembar/hari' : '') + '</small></span><span class="n' + (low ? " low" : "") + '">' +
        (k.dihitung ? '<b>' + (Math.round(pak * 10) / 10).toLocaleString("id-ID") + ' pak</b><small>' + (low ? "⚠ " : "") + (sisaHari != null ? (sisaHari <= 0 ? "habis" : "cukup ±" + sisaHari + " hari") : k.sisa + " lembar") + '</small>' : '<small>belum dihitung</small>') +
        '</span>' + (k.dihitung ? '<span class="tf-bar kr-bar"><i style="width:' + Math.max(0, Math.min(100, pak / Math.max(k.batas * 3, 1) * 100)) + '%' + (low ? ';background:var(--neg)' : '') + '"></i></span>' : '') + '</div>';
    });
    if (L.some(function (k) { return !k.dihitung; })) h += '<p class="hint">Isi <b>Hitung stok kresek</b> sekali (sebaiknya setelah tutup), setelah itu stok berkurang sendiri dari jajanan laku.</p>';
    h += '</div>';
    if (S.data.stok) {
      h += '<div class="m"><div class="mh"><b>Kresek datang</b></div><div class="who-k">' + L.map(function (k) { return '<button type="button" data-ku="' + k.ukuran + '" class="' + (KR.uk === k.ukuran ? "on" : "") + '">Ukuran ' + k.ukuran + '</button>'; }).join("") + '</div>' +
        '<div class="step" id="kr-step"><span>Jumlah pak</span><button type="button" aria-label="Kurangi">−</button>' + kotak(KR.pak, "Jumlah pak kresek") + '<button type="button" aria-label="Tambah">+</button></div>' +
        '<button type="button" class="pay" id="kr-masuk"' + (KR.busy ? " disabled" : "") + '>Tambah stok kresek</button></div>' +
        '<div class="m"><div class="mh"><b>Hitung stok kresek (sisa fisik)</b></div><p class="hint">Isi jumlah pak yang ada di rak. Boleh pakai koma, mis. 2,5. Yang dikosongkan tidak berubah.</p>' +
        L.map(function (k) { return '<div class="step on1"><span>Ukuran ' + k.ukuran + '</span><input type="text" inputmode="decimal" placeholder="–" data-kh="' + k.ukuran + '" aria-label="Sisa pak ukuran ' + k.ukuran + '"></div>'; }).join("") +
        '<button type="button" class="pay" id="kr-hitung"' + (KR.busy ? " disabled" : "") + '>Simpan hitungan kresek</button></div>';
    }
    box.innerHTML = h;
    var kirimKr = function (isi, pesan) {
      KR.busy = true; render();
      api("kresekSet", isi).then(function (res) { KR.busy = false; if (sesiHabis(res)) return; toast(res.ok ? pesan : res.pesan); if (res.ok) { KR.data = null; muatKresek(); } else render(); })
        .catch(function () { KR.busy = false; toast("Tidak ada sinyal. Coba lagi."); render(); });
    };
    box.querySelectorAll("[data-ku]").forEach(function (b) { b.onclick = function () { KR.uk = +b.dataset.ku; render(); }; });
    var st = box.querySelector("#kr-step");
    if (st) {
      var sb = st.querySelectorAll("button");
      sb[0].onclick = function () { if (KR.pak > 1) { KR.pak--; render(); } }; sb[1].onclick = function () { KR.pak++; render(); };
      ketik(st, function (n) { KR.pak = Math.max(1, n); render(); });
      box.querySelector("#kr-masuk").onclick = function () { var u = KR.uk, n = KR.pak; KR.pak = 1; kirimKr({ op: "masuk", ukuran: u, pak: n }, "Kresek " + u + " +" + n + " pak"); };
      box.querySelector("#kr-hitung").onclick = function () {
        var rows = []; box.querySelectorAll("[data-kh]").forEach(function (i) { var v = i.value.trim().replace(",", "."); if (v !== "" && !isNaN(+v)) rows.push([+i.dataset.kh, +v]); });
        if (!rows.length) { toast("Isi dulu sisa pak-nya."); return; }
        kirimKr({ op: "hitung", rows: rows }, "Hitungan kresek disimpan");
      };
    }
  }

  /* ---------- Pesanan pembeli (semua petugas) ---------- */
  var PS = { data: null, busy: false, pesan: "", f: "h", form: null, cari: "", lunas: null, lewat: "Cash" };
  var JAM_MIN_PESAN = "10:00", MIN_PCS_SIANG = 20;   // sama dengan Code.gs
  var ST_PS = { "Baru": "baru", "Dikonfirmasi": "konf", "Siap": "siap", "Diambil": "ambil", "Batal": "ambil" };
  var NEXT_PS = { "Baru": "Dikonfirmasi", "Dikonfirmasi": "Siap", "Siap": "Diambil" };
  function muatPesanan() {
    muatCepat(PS, "pesanan", "pesanan", {}, "Tidak ada sinyal. Pesanan butuh internet.");
    if (!PR.data && !PR.busy) muatProduk();
  }
  function kirimPesanan(isi, pesan, sesudah) {
    if (isi.op === "status") isi.hargaPesanan = true;   // server v12: harga ke mitra di pesanan dipakai waktu masuk setoran
    PS.busy = true; render();
    api("pesananSet", isi).then(function (res) {
      PS.busy = false; if (sesiHabis(res)) return;
      if (!res.ok) { toast(res.pesan); render(); return; }
      toast(pesan); if (sesudah) sesudah(res); muatPesanan();
      if (isi.op === "status") muatHari();   // angka masuk mitra ikut berubah (pesanan masuk/ditarik)
    }).catch(function () { PS.busy = false; toast("Tidak ada sinyal. Coba lagi."); render(); });
  }
  function tglPanjang(iso) { var d = dOf(iso); return ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"][d.getDay()] + " " + d.getDate() + " " + ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"][d.getMonth()]; }
  function setorDari(mitra) {
    var m = (S.data.mitra || []).filter(function (x) { return x.nama.replace(/\s*\(.*\)\s*$/, "").trim() === mitra || x.nama === mitra; })[0];
    return m ? m.harga : 0;
  }
  // Pesan WA pribadi waktu mengirim link laporan ke mitra (dipakai di Kelola → Mitra dan Link)
  function pesanLink(nama, link) {
    var L = ((K.data && K.data.mitra) || []).filter(function (x) { return x.nama.replace(/\s*\(.*\)\s*$/, "") === nama; }), bebas = L.length && L.every(function (x) { return x.kresekPusat; });
    return "Halo " + nama + ", punten 🙏\n\nMulai sekarang laporan titipan di *Pusat Jajanan Aa Jidun* bisa dicek sendiri dari HP:\n" + link +
      "\n\nIsinya barang masuk, laku, sisa, dan uang yang dibayar tiap hari" + (bebas ? "" : ", plus potongan kresek tiap Jumat") + ".\n\n" +
      "Link ini khusus untuk " + nama + ", tolong jangan disebar ya. Simpan chat ini supaya gampang dibuka lagi.\n" +
      "Kalau ada angka yang beda dengan catatan, kabari kami saja. Hatur nuhun 🙏";
  }
  // Pesan WA "Kabari mitra": nomor, alasannya, contoh nota, dan link laporannya
  function pesanNomor(nama, nomor, link) {
    return "Halo " + nama + ", punten 🙏\n\nMulai sekarang tiap mitra *Pusat Jajanan Aa Jidun* punya nomor.\n\nNomor " + nama + ": *" + nomor + "*\n\n" +
      "Tiap kirim barang, tulis nomornya di pojok kiri atas nota ya. Jadi siapa pun yang jaga, termasuk yang belum kenal, langsung tahu barang ini punya siapa.\n\n" +
      "Contoh notanya:\n" + linkNota(nomor) + "\n\nLaporan titipan " + nama + " (barang masuk, laku, sisa, dan uangnya) bisa dicek di sini:\n" + link +
      "\n\nLink laporannya khusus buat " + nama + ", jangan disebar ya. Hatur nuhun 🙏";
  }
  // Pesan WA ke mitra: apa yang dipesan, kapan diantar, dibayar berapa (harga mitra itu sendiri saja)
  function pesanMitra(o, m) {
    var it = o.items.filter(function (x) { return x.mitra === m; }), hak = it.reduce(function (a, x) { return a + x.qty * x.setor; }, 0);
    // Mitra diminta antar 1 jam sebelum pembeli ambil; kalau jatuhnya jam 5 pagi atau lebih awal, bareng setoran pagi
    var mnt = /^\d{1,2}:\d{2}/.test(o.jam || "") ? +o.jam.split(":")[0] * 60 + +o.jam.split(":")[1] - 60 : -1;
    var jamTeks = function (m) { var j = Math.floor(m / 60); return ("0" + j).slice(-2) + "." + ("0" + m % 60).slice(-2) + " (" + (j < 11 ? "pagi" : j < 15 ? "siang" : j < 18 ? "sore" : "malam") + ")"; };
    var antar = mnt > 300 ? "jam " + jamTeks(mnt) : "bareng setoran pagi jam 05.00";
    var hi = PS.data && PS.data.hariIni, kapan = o.tgl === hi ? "hari ini" : o.tgl === geserHari(hi || o.tgl, 1) ? "besok" : "tanggal " + tglPanjang(o.tgl);
    var sapa = sapaMitra(m);
    return "Halo " + sapa + ", punten 🙏\n" + kapan.charAt(0).toUpperCase() + kapan.slice(1) + " ada pesanan ya dari *Pusat Jajanan Aa Jidun*:\n\n" +
      it.map(function (x) { return "• " + x.produk + " × " + x.qty + (x.setor ? " × " + rp(x.setor) + " = " + rp(x.qty * x.setor) : ""); }).join("\n") +
      "\n\nTanggal: " + tglPanjang(o.tgl) +   // jam ambil pembeli tidak ditulis: mitra cukup tahu jam antar (1 jam lebih awal)
      "\nMohon diantar ke lapak " + antar + ", dipisah dan ditulis *Pesanan " + o.nama + "*." +
      (hak ? "\n*Total untuk " + m + " " + rp(hak) + "*, dibayar setelah pesanan diambil." : "") + (o.catatan ? "\nCatatan: " + o.catatan : "") +
      "\n\nBisa? Mohon dibalas ya. Hatur nuhun 🙏";
  }
  // Chat WA ke mitra: rincian bayar pesanan saja (harga ke mitra per pcs + total)
  function pesanBayarMitra(o, m) {
    var it = o.items.filter(function (x) { return x.mitra === m; }), hak = it.reduce(function (a, x) { return a + x.qty * x.setor; }, 0);
    var masuk = (o.masuk || [])[0], kapan = masuk ? "Dibayar bareng setoran " + tglPanjang(String(masuk.tgl).slice(0, 10)) + "." : o.mitraBayar ? "Sudah dibayar " + tglPanjang(o.mitraBayar) + " ✓" : "Dibayar setelah pesanan diambil.";
    return "Halo " + sapaMitra(m) + ", punten 🙏\nRincian pesanan *" + o.nama + "* (" + tglPanjang(o.tgl) + ") dari *Pusat Jajanan Aa Jidun*:\n\n" +
      it.map(function (x) { return "• " + x.produk + " × " + x.qty + " × " + rp(x.setor) + " = " + rp(x.qty * x.setor); }).join("\n") +
      "\n\n*Total pesanan " + rp(hak) + "*\n" + kapan + "\n\nHatur nuhun 🙏";
  }
  // Pesanan dikirim: alamat + ongkir (ongkir sudah termasuk di o.total)
  function teksAmbil(o) { return o.kirim ? "Dikirim: " + tglPanjang(o.tgl) + (o.jam ? " jam " + o.jam : "") + " lewat " + o.kirim.lewat + "\nAlamat: " + o.kirim.alamat : "Diambil: " + tglPanjang(o.tgl) + (o.jam ? " jam " + o.jam : "") + " di Pusat Jajanan Aa Jidun, Pasir Koja\nMau pakai GoSend/Grab? Boleh, pesan sendiri ya setelah kami kabari pesanan siap."; }
  function barisOngkir(o) { return o.kirim ? "\n• Ongkir " + o.kirim.lewat + " = " + (o.kirim.ongkir ? rp(o.kirim.ongkir) : "menyusul") : ""; }
  // Konfirmasi pesanan + minta DP (jumlah DP bebas, diisi petugas). Info rekening/QRIS disimpan di HP ini saja.
  function infoBayar() { return (PS.data && PS.data.infoBayar) || "Pembayaran bisa transfer atau QRIS di lapak."; }
  function pesanKonfirmasi(o, dp, sudah) {
    var sisaBayar = Math.max(o.total - sudah, 0), minta = Math.min(dp || 0, sisaBayar), info = infoBayar().trim();
    var sapa = /^(bu|ibu|pa|pak|bapak|teh|aa|a|mas|mbak|kak|om|tante|neng|kang)\b/i.test(o.nama.trim()) ? o.nama : "Kak " + o.nama;
    return "Halo " + sapa + ", pesanannya bisa kami siapkan ya 🙏\n\n" +
      o.items.map(function (x) { return "• " + x.produk + " × " + x.qty + " = " + rp(x.qty * x.harga); }).join("\n") + barisOngkir(o) +
      "\n\n*Total " + rp(o.total) + "*" + (sudah ? "\nSudah dibayar " + rp(sudah) : "") +
      "\n" + teksAmbil(o) + (o.catatan ? "\nCatatan: " + o.catatan : "") + "\n\n" +
      (minta >= sisaBayar && minta ? "Supaya pesanan kami proses, boleh dibayar lunas dulu *" + rp(minta) + "* ya." :
       minta ? "Supaya pesanan kami proses, boleh DP dulu *" + rp(minta) + "* ya. Sisanya " + rp(sisaBayar - minta) + " dibayar " + (o.kirim ? "sebelum dikirim." : "waktu ambil.") :
       "Pembayaran " + rp(sisaBayar) + " dibayar " + (o.kirim ? "sebelum dikirim" : "waktu ambil") + " ya.") +
      (minta && info ? "\n" + info : "") +
      (minta ? "\nKalau sudah transfer, kirim bukti transfernya di sini ya.\nDP tidak bisa dikembalikan kalau pesanan dibatalkan." : "") +
      "\n\nTerima kasih 🙏";
  }
  function panelKonfirmasi(o, sudah) {
    var sisaBayar = Math.max(o.total - sudah, 0), dp = PS.kDp == null ? 0 : PS.kDp, teks = pesanKonfirmasi(o, dp, sudah);
    return '<div class="banner"><b>' + (sudah ? "Pesan minta pelunasan" : "Pesan konfirmasi pesanan") + '</b><p class="hint">Atur DP yang diminta, lalu pencet Salin pesan dan tempel di WA pemesan.</p>' +
      '<div class="step on1" style="margin-top:6px"><span>DP yang diminta<br><small class="hint">bebas, kosong = tanpa DP</small></span><input type="text" inputmode="numeric" id="kf-dp" placeholder="Rp" value="' + (dp ? dp.toLocaleString("id-ID") : "") + '" aria-label="DP yang diminta"></div>' +
      '<div class="who-k">' + [[0, "Tanpa DP"], [Math.ceil(sisaBayar / 2 / 500) * 500, "50%"], [sisaBayar, "Lunas"]].map(function (x) { return '<button type="button" data-kq="' + x[0] + '" class="' + (dp === x[0] ? "on" : "") + '">' + x[1] + '</button>'; }).join("") + '</div>' +
      (S.sesi.peran === "owner" ? '<p class="hint">Nomor rekening & QRIS diatur di <b>Kelola → Harga → Info pembayaran</b>.</p>' : '') + (false ? '<label class="datepick" style="flex-direction:column;align-items:stretch;margin-top:6px">Info pembayaran (rekening / QRIS), untuk semua HP petugas<textarea id="kf-info" rows="3" placeholder="mis. Pembayaran bisa transfer atau QRIS. Transfer ke BCA … a.n. …">' + esc(PS.data.infoBayar || "") + '</textarea></label>' : '') +
      '<p class="hint" style="white-space:pre-line;background:var(--card);border-radius:8px;padding:8px;margin-top:6px">' + esc(teks) + '</p>' +
      '<div class="acts" style="margin-top:6px"><button type="button" class="pay" id="kf-salin" data-t="' + encodeURIComponent(teks) + '">Salin pesan</button><button type="button" class="hold" id="kf-tutup">Tutup</button></div>' +
      '<p class="hint">Setelah DP diterima: pencet <b>Catat bayar</b>, nota otomatis muncul untuk dikirim.</p></div>';
  }
  // Pesan WA ke pemesan: rincian, pembayaran, jam ambil (dipakai tombol WA pemesan dan saat kirim nota)
  function pesanPesanan(o) {
    var dibayar = o.bayar.reduce(function (a, b) { return a + b.jumlah; }, 0), sisa = Math.max(o.total - dibayar, 0);
    return "Halo " + o.nama + ", terima kasih sudah pesan di *Pusat Jajanan Aa Jidun* 🙏\n\n" +
      o.items.map(function (x) { return "• " + x.produk + " × " + x.qty + " = " + rp(x.qty * x.harga); }).join("\n") + barisOngkir(o) +
      "\n\n*Total " + rp(o.total) + "*\n" +
      (dibayar ? (sisa ? "Sudah dibayar " + rp(dibayar) + "\nSisa " + rp(sisa) + (o.kirim ? " dibayar sebelum dikirim" : " dibayar waktu ambil") : "LUNAS ✓") : "Belum ada DP") +
      "\n\n" + teksAmbil(o) + (o.catatan ? "\nCatatan: " + o.catatan : "") +
      "\n\nNotanya kami lampirkan ya. Kalau ada perubahan, kabari paling lambat H-1. Hatur nuhun 🙏";
  }
  // Nota pesanan sebagai gambar (canvas), bisa dibagikan ke WA atau disimpan
  function gambarNota(o) {
    var W = 1080, P = 64, dibayar = o.bayar.reduce(function (a, b) { return a + b.jumlah; }, 0), sisa = Math.max(o.total - dibayar, 0);
    var H = 600 + (o.items.length + (o.kirim ? 1 : 0)) * 76 + o.bayar.length * 52 + (o.catatan ? 70 : 0) + (o.kirim ? 50 : 0) + 170;
    var c = document.createElement("canvas"); c.width = W; c.height = H;
    var g = c.getContext("2d"), F = "'Plus Jakarta Sans', system-ui, sans-serif";
    var tx = function (t, x, y, sz, w, col, al) { g.font = (w || 400) + " " + sz + "px " + F; g.fillStyle = col || "#2A1516"; g.textAlign = al || "left"; g.fillText(t, x, y); };
    var garis = function (y, col, t) { g.fillStyle = col || "#F0DEDD"; g.fillRect(P, y, W - 2 * P, t || 2); };
    return Promise.all([document.fonts ? document.fonts.load("700 20px 'Plus Jakarta Sans'").catch(function () {}) : 0,
      new Promise(function (ok) { var im = new Image(); im.onload = function () { ok(im); }; im.onerror = function () { ok(null); }; im.src = "logo-putih.png"; })]).then(function (r) {
      var logo = r[1];
      g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
      g.fillStyle = "#E81014"; g.fillRect(0, 0, W, 200);
      if (logo) g.drawImage(logo, P, 36, 220, 220 * logo.height / logo.width);
      tx("NOTA PESANAN", W - P, 100, 52, 800, "#fff", "right");
      tx("No. " + o.id, W - P, 148, 26, 400, "#fff", "right");
      var y = 270;
      tx("UNTUK", P, y, 22, 700, "#7A6162"); tx(o.kirim ? "DIKIRIM" : "DIAMBIL", W - P, y, 22, 700, "#7A6162", "right");
      tx(o.nama, P, y + 42, 34, 700); tx(tglPanjang(o.tgl) + (o.jam ? " · " + o.jam : ""), W - P, y + 42, 30, 700, "#2A1516", "right");
      if (o.wa) tx(o.wa, P, y + 80, 24, 400, "#7A6162");
      if (o.kirim) { y += 50; tx("Kirim lewat " + o.kirim.lewat + " ke: " + (o.kirim.alamat.length > 58 ? o.kirim.alamat.slice(0, 57) + "…" : o.kirim.alamat), P, y + 80, 24, 400, "#7A6162"); }
      y += 150;
      tx("ITEM", P, y, 22, 700, "#7A6162"); tx("JUMLAH", 620, y, 22, 700, "#7A6162", "right"); tx("SUBTOTAL", W - P, y, 22, 700, "#7A6162", "right");
      garis(y + 18, "#2A1516", 4); y += 18;
      o.items.forEach(function (x) {
        y += 52; tx(x.produk.length > 28 ? x.produk.slice(0, 27) + "…" : x.produk, P, y, 28, 400);
        tx(x.qty + " × " + x.harga.toLocaleString("id-ID"), 620, y, 26, 400, "#2A1516", "right"); tx(rp(x.qty * x.harga), W - P, y, 28, 400, "#2A1516", "right");
        garis(y + 24); y += 24;
      });
      if (o.kirim) { y += 52; tx("Ongkir " + o.kirim.lewat, P, y, 28, 400); tx(o.kirim.ongkir ? rp(o.kirim.ongkir) : "menyusul", W - P, y, 28, 400, "#2A1516", "right"); garis(y + 24); y += 24; }
      // Kolom total mulai di x=560, tapi geser ke kiri kalau keterangan DP + angkanya tidak muat (supaya tidak ketimpa)
      var lebar = function (t, sz, w) { g.font = w + " " + sz + "px " + F; return g.measureText(t).width; };
      var ketB = function (b) { return (b.jenis || "Bayar") + " · " + b.lewat + " · " + tglPendek(b.tgl); };
      var X = 560;
      o.bayar.forEach(function (b) { X = Math.min(X, W - P - lebar("− " + rp(b.jumlah), 28, 700) - 32 - lebar(ketB(b), 24, 400)); });
      X = Math.max(X, P);
      y += 64; tx("Total", X, y, 40, 800); tx(rp(o.total), W - P, y, 40, 800, "#2A1516", "right");
      o.bayar.forEach(function (b) {
        y += 52; var ket = ketB(b), muat = W - P - lebar("− " + rp(b.jumlah), 28, 700) - 32 - X;
        while (ket.length > 4 && lebar(ket, 24, 400) > muat) ket = ket.replace(/…$/, "").slice(0, -1).trim() + "…";
        tx(ket, X, y, 24, 400, "#7A6162"); tx("− " + rp(b.jumlah), W - P, y, 28, 700, "#1F7A43", "right");
      });
      y += 30; g.fillStyle = "#2A1516"; g.fillRect(X, y, W - P - X, 3); y += 52;
      if (!sisa) { tx("LUNAS ✓", W - P, y, 36, 800, "#1F7A43", "right"); }
      else { tx(dibayar ? "Sisa bayar" : "Belum DP", X, y, 30, 700, "#E81014"); tx(rp(sisa), W - P, y, 36, 800, "#E81014", "right"); }
      if (o.catatan) { y += 70; tx("Catatan: " + o.catatan.slice(0, 60), P, y, 24, 400, "#7A6162"); }
      y = H - 90; garis(y);
      tx("Terima kasih sudah memesan!", P, y + 50, 24, 400, "#7A6162");
      tx("DP tidak kembali jika pesanan batal", W - P, y + 50, 22, 400, "#7A6162", "right");
      return c;
    });
  }
  function bukaNota(o) {
    var lama = document.getElementById("nota"); if (lama) lama.remove();
    var d = document.createElement("div"); d.id = "nota"; d.className = "lain buka";
    d.innerHTML = '<div class="scrim" data-tutup></div><div class="sheet" role="dialog" aria-label="Nota pesanan"><div class="grab"></div><b>Nota ' + esc(o.nama) + '</b><div id="nota-img" class="nota-img"><p class="hint">Membuat nota…</p></div>' +
      '<div class="acts"><button type="button" class="pay" id="nota-share">Kirim nota</button><button type="button" class="hold" id="nota-dl">Simpan gambar</button></div>' +
      (linkWa(o.wa) ? '<a class="wa-btn" style="text-align:center" target="_blank" rel="noopener" href="' + waTeks(linkWa(o.wa), pesanPesanan(o)) + '">Kirim pesan ke WA ' + esc(o.nama) + '</a>' : '<p class="hint">No WA pemesan belum diisi.</p>') +
      '<button type="button" class="btn-s" data-tutup>Tutup</button></div>';
    document.body.appendChild(d);
    d.querySelectorAll("[data-tutup]").forEach(function (b) { b.onclick = function () { d.remove(); }; });
    var nama = "Nota-" + o.nama.replace(/[^\w]+/g, "-") + "-" + o.tgl + ".png";
    gambarNota(o).then(function (c) {
      var img = new Image(); img.src = c.toDataURL("image/png"); img.alt = "Nota pesanan " + o.nama; var box = d.querySelector("#nota-img"); box.innerHTML = ""; box.appendChild(img);
      var unduh = function () { var a = document.createElement("a"); a.href = img.src; a.download = nama; document.body.appendChild(a); a.click(); a.remove(); };
      d.querySelector("#nota-dl").onclick = unduh;
      d.querySelector("#nota-share").onclick = function () {
        c.toBlob(function (bl) {
          var f = window.File ? new File([bl], nama, { type: "image/png" }) : null;
          if (f && navigator.canShare && navigator.canShare({ files: [f] })) navigator.share({ files: [f], text: pesanPesanan(o) }).catch(function () {});
          else { unduh(); toast("Gambar nota disimpan. Lampirkan di chat WA pemesan."); }
        }, "image/png");
      };
    });
  }
  // Emoji dibuang: lewat link wa.me emojinya sampai sebagai tanda tanya (iPhone owner, 1 Jan 2027)
  function waTeks(url, teks) { return url ? url + "?text=" + encodeURIComponent(teks.replace(/ ?[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "")) : ""; }
  // Rincian lengkap satu pesanan (harga per produk, ongkir, pembayaran), di lembar titik tiga
  function rinciPs(o, dibayar, sisa) {
    var r = function (a, b) { return '<div class="r"><span>' + a + '</span><span>' + b + '</span></div>'; };
    return '<div class="calc">' + o.items.map(function (x) { return r(esc(x.produk) + ' × ' + x.qty + (x.mitra ? ' · ' + esc(x.mitra) : ''), rp(x.qty * x.harga)); }).join("") +
      (o.kirim ? r("Ongkir " + esc(o.kirim.lewat) + (o.kirim.dibayar ? " · dibayar dari laci" : ""), o.kirim.ongkir ? rp(o.kirim.ongkir) : "belum diisi") : "") +
      o.bayar.map(function (b) { return r(esc(b.jenis || "Bayar") + ' · ' + esc(b.lewat) + ' · ' + tglPendek(b.tgl), rp(b.jumlah)); }).join("") +
      '<div class="r tot"><span>' + (sisa > 0 ? "Sisa bayar" : "Lunas ✓") + '</span><span>' + rp(sisa > 0 ? sisa : dibayar) + '</span></div></div>';
  }
  // Chat ke mitra: langsung buka WA kalau nomornya ada di data mitra, kalau tidak pesannya disalin
  function chatKe(m, teks, label, kelas) {
    var u = waOrang(m), k = kelas ? ' class="' + kelas + '"' : '';
    return u ? '<a' + k + ' target="_blank" rel="noopener" href="' + esc(waTeks(u, teks)) + '">' + label + '</a>' : '<button type="button"' + k + ' data-cm="' + encodeURIComponent(teks) + '" data-ke="' + esc(m) + '">' + label + '</button>';
  }
  // Satu langkah berikutnya per pesanan: tanya mitra, minta bayar, siap, diambil. Sisanya di titik tiga.
  function LANGKAH_PS(o, sisa, dibayar, hak, mitras) {
    var u = function (attr, t) { return '<button type="button" class="pay" ' + attr + '>' + t + '</button>'; }, k = function (attr, t) { return '<button type="button" class="hold" ' + attr + '>' + t + '</button>'; }, id = '="' + o.id + '"';
    if (o.status === "Baru") return !mitras.length || o.items.some(function (x) { return !x.mitra; }) ? [u("data-ed" + id, "Pilih mitra")]
      : [mitras.length === 1 ? chatKe(mitras[0], pesanMitra(o, mitras[0]), "Tanya mitra", "pay") : u("data-lagi" + id, "Tanya " + mitras.length + " mitra"), k("data-nx" + id, "Mitra oke")];
    if (o.status === "Dikonfirmasi") return dibayar ? [u("data-nx" + id, o.kirim ? "Siap dikirim" : "Siap diambil")].concat(sisa > 0 ? [k("data-dp" + id, "Catat bayar")] : []) : [u("data-kf" + id, "Minta bayar"), k("data-dp" + id, "Catat bayar")];
    if (o.status === "Siap") return [u("data-nx" + id, o.kirim ? "Sudah dikirim" : "Sudah diambil")].concat(sisa > 0 ? [k("data-kf" + id, "Minta bayar")] : []);
    return o.status === "Diambil" && hak && !o.mitraBayar && !o.masuk ? [u("data-mb" + id, "Mitra dibayar " + rp(hak))] : [k("data-nt" + id, "Kirim nota")];
  }
  function viewPesanan(box) {
    if (!PS.data && !PS.busy && !PS.pesan) muatPesanan();
    if (PS.pesan) { box.innerHTML = '<div class="banner">' + esc(PS.pesan) + ' <button type="button" class="btn-s" id="ps-ulang">Coba lagi</button></div>'; box.querySelector("#ps-ulang").onclick = muatPesanan; return; }
    if (!PS.data) { box.innerHTML = kerangka(2); return; }
    if (PS.form) { formPesanan(box); return; }
    if (PS.nota) { var on = PS.data.pesanan.filter(function (o) { return o.id === PS.nota; })[0]; if (on || !PS.busy) PS.nota = null; if (on) setTimeout(function () { bukaNota(on); }, 0); }
    var hi = PS.data.hariIni, besok = geserHari(hi, 1);
    // Ada pesanan Baru (mis. dari form web, tanggalnya besok/lusa)? Waktu pertama buka, langsung tampilkan tab Baru
    var nBaru = PS.data.pesanan.filter(function (o) { return o.status === "Baru"; }).length;
    if (!PS.fPilih) PS.f = nBaru ? "n" : PS.f === "n" ? "a" : PS.f;
    else if (PS.f === "n" && !nBaru) PS.f = "a";
    var f = PS.f;
    var L = PS.data.pesanan.filter(function (o) {
      var aktif = o.status !== "Diambil" && o.status !== "Batal";
      return f === "s" ? !aktif : f === "n" ? o.status === "Baru" : aktif && (f === "a" || f === "h" && o.tgl <= hi || f === "b" && o.tgl === besok);
    }).sort(function (a, b) { return f === "s" ? (a.tgl < b.tgl ? 1 : -1) : (a.tgl + a.jam < b.tgl + b.jam ? -1 : 1); });
    var hitungF = function (k) { return PS.data.pesanan.filter(function (o) { var aktif = o.status !== "Diambil" && o.status !== "Batal"; return aktif && (k === "a" || k === "h" && o.tgl <= hi || k === "b" && o.tgl === besok); }).length; };
    var h = '<div class="rk-f sar">' + [["n", "Baru"], ["h", "Hari ini"], ["b", "Besok"], ["a", "Semua"], ["s", "Selesai"]].map(function (x) { var n = x[0] === "s" ? 0 : x[0] === "n" ? nBaru : hitungF(x[0]); return '<button type="button" data-pf2="' + x[0] + '" class="' + (f === x[0] ? "on" : "") + '">' + x[1] + (n ? ' <span class="rk-n">' + n + '</span>' : '') + '</button>'; }).join("") + '</div>';
    var rg = document.getElementById("ringkas"); if (rg) rg.innerHTML = '<button type="button" class="kp-u" id="ps-baru">+ Pesanan baru</button>';
    if (!L.length) h += '<p class="hint">Tidak ada pesanan' + (f === "n" ? " baru yang belum dicek" : f === "h" ? " untuk hari ini" : f === "b" ? " untuk besok" : "") + '.</p>';
    var lembar = "";
    L.forEach(function (o) {
      var dibayar = o.bayar.reduce(function (a, b) { return a + b.jumlah; }, 0), sisa = o.total - dibayar, hak = o.items.reduce(function (a, x) { return a + x.qty * x.setor; }, 0);
      var mitras = []; o.items.forEach(function (x) { if (x.mitra && mitras.indexOf(x.mitra) < 0) mitras.push(x.mitra); });
      var telat = o.tgl < hi && f !== "s";
      var aktifO = o.status !== "Diambil" && o.status !== "Batal", hrO = o.tgl === hi ? "Hari ini" : o.tgl === besok ? "Besok" : tglPanjang(o.tgl), lgk = LANGKAH_PS(o, sisa, dibayar, hak, mitras);
      h += '<div class="m ps-card"><div class="po-a"><span class="po-w' + (aktifO && (telat || o.tgl <= besok) ? " dekat" : "") + '">' + (telat ? "Lewat · " : "") + (o.kirim ? "Dikirim " : "") + hrO + (o.jam ? " " + esc(o.jam) : "") + '</span><span class="po-s">' + esc(o.status === "Siap" ? (o.kirim ? "Siap dikirim" : "Siap diambil") : o.status === "Dikonfirmasi" ? "Mitra oke" : o.status === "Diambil" && o.kirim ? "Terkirim" : o.status) + '</span></div>' +
        '<div class="po-b"><span><b>' + esc(o.nama) + '</b>' + o.items.map(function (x) { return '<small>' + esc(x.produk) + ' × ' + x.qty + (x.mitra ? ' · ' + esc(pecah(x.mitra)[0]) : '') + '</small>'; }).join("") + (o.oleh === "Form web" ? '<small>dari form web</small>' : '') + '</span>' +
        '<span class="ba"><b>' + rp(o.total) + '</b><small class="' + (sisa > 0 ? "st-wt" : "st-ok") + '">' + (sisa <= 0 ? "Lunas ✓" : dibayar ? "sisa " + rp(sisa) : "Belum bayar") + '</small></span></div>' +
        (o.kirim ? '<p class="hint">Ongkir ' + esc(o.kirim.lewat) + ' ' + (o.kirim.ongkir ? rp(o.kirim.ongkir) : "belum diisi") + ' · ' + esc(o.kirim.alamat) + '</p>' : '') +
        (o.status === "Siap" && o.kirim && o.kirim.ongkir && !o.kirim.dibayar ? '<p class="hint">Waktu ditandai dikirim, ongkir ' + rp(o.kirim.ongkir) + ' dicatat keluar dari laci.</p>' : '') +
        (o.catatan ? '<p class="hint">Catatan: ' + esc(o.catatan) + '</p>' : '') +
        (o.oleh === "Form web" && o.items.some(function (x) { return !x.mitra; }) ? '<p class="hint">Pilih mitra pembuat dan harga setornya dulu.</p>' : '');
      if (PS.lunas === o.id) {
        h += '<div class="banner">Pelunasan waktu diambil<div class="step on1" style="margin-top:6px"><span>Jumlah</span><input type="text" inputmode="numeric" id="ps-lj" value="' + Math.max(sisa, 0).toLocaleString("id-ID") + '" aria-label="Jumlah pelunasan"></div>' +
          '<div class="who-k">' + ["Cash", "QRIS", "Transfer"].map(function (x) { return '<button type="button" data-lw="' + x + '" class="' + (PS.lewat === x ? "on" : "") + '">' + x + '</button>'; }).join("") + '</div>' +
          '<div class="acts" style="margin-top:6px"><button type="button" class="pay" data-lok="' + o.id + '">Simpan · ' + (o.kirim ? "Terkirim" : "Diambil") + '</button><button type="button" class="hold" id="ps-lbatal">Batal</button></div></div>';
      }
      if (PS.konf === o.id) h += panelKonfirmasi(o, dibayar);
      if (PS.dpId === o.id) {
        h += '<div class="banner">Catat pembayaran<div class="step on1" style="margin-top:6px"><span>Jumlah<br><small class="hint">sisa ' + rp(sisa) + '</small></span><input type="text" inputmode="numeric" id="ps-dj" placeholder="Rp" aria-label="Jumlah dibayar"></div>' +
          '<div class="who-k"><button type="button" data-dj="' + sisa + '">Lunas ' + rp(sisa) + '</button></div>' +
          '<label class="datepick" style="margin-top:6px">Tanggal uang diterima<input type="date" id="ps-dt" value="' + hi + '" max="' + hi + '"></label>' +
          '<div class="who-k">' + ["Cash", "QRIS", "Transfer"].map(function (x) { return '<button type="button" data-lw="' + x + '" class="' + (PS.lewat === x ? "on" : "") + '">' + x + '</button>'; }).join("") + '</div>' +
          '<div class="acts" style="margin-top:6px"><button type="button" class="pay" data-dok="' + o.id + '">Simpan DP</button><button type="button" class="hold" id="ps-dbatal">Batal</button></div></div>';
      }
      if (PS.lunas !== o.id && PS.dpId !== o.id && PS.konf !== o.id) h += '<div class="po-t">' + lgk.join("") + '<button type="button" class="hold po-m" data-lagi="' + o.id + '" aria-label="Pilihan lain untuk ' + esc(o.nama) + '">⋯</button></div>';
      h += (o.masuk ? '<p class="hint">✓ Masuk setoran harian: ' + o.masuk.map(function (m) { return esc(m.nama) + " +" + m.qty; }).join(", ") + ' (dibayar lewat menu Sisa)</p>' : '') + (o.mitraBayar ? '<p class="hint">Mitra dibayar ' + tglPanjang(o.mitraBayar) + '</p>' : '') + '</div>';
      if (PS.lagi === o.id) lembar = '<div class="lain buka po-l"><div class="scrim" data-lagi=""></div><div class="sheet" role="dialog" aria-label="Pilihan pesanan"><div class="grab"></div><b>' + esc(o.nama) + '</b>' + rinciPs(o, dibayar, sisa) + '<div class="po-g"><small>Pemesan</small>' +
        '<button type="button" data-nt="' + o.id + '">Kirim nota</button><button type="button" data-cm="' + encodeURIComponent(pesanPesanan(o)) + '" data-ke="pemesan">Salin rincian pesanan</button>' +
        (aktifO && sisa > 0 ? '<button type="button" data-kf="' + o.id + '">' + (dibayar ? "Minta pelunasan" : "Konfirmasi dan minta bayar") + '</button>' : '') + (o.status !== "Batal" && sisa > 0 ? '<button type="button" data-dp="' + o.id + '">Catat pembayaran</button>' : '') +
        o.bayar.map(function (b) { return o.status !== "Batal" ? '<button type="button" data-hb="' + o.id + '|' + b.baris + '">Hapus ' + esc(b.jenis || "bayar") + ' ' + rp(b.jumlah) + ' · ' + esc(b.lewat) + ' ' + tglPendek(b.tgl) + '</button>' : ''; }).join("") +
        (mitras.length ? '<small>Mitra</small>' : '') + (aktifO ? mitras.map(function (m) { return chatKe(m, pesanMitra(o, m), (waOrang(m) ? "Kirim pesan ke WA " : "Salin pesan ke ") + esc(pecah(m)[0])); }).join("") : '') +
        ((o.status === "Siap" || o.status === "Diambil") && hak ? mitras.map(function (m) { return chatKe(m, pesanBayarMitra(o, m), (waOrang(m) ? "Kirim rincian bayar ke WA " : "Salin rincian bayar ke ") + esc(pecah(m)[0])); }).join("") : '') +
        '<small>Pesanan</small>' + (NEXT_PS[o.status] ? '<button type="button" data-nx="' + o.id + '">Tandai ' + (NEXT_PS[o.status] === "Siap" ? (o.kirim ? "siap dikirim" : "siap diambil") : NEXT_PS[o.status] === "Dikonfirmasi" ? "mitra oke" : o.kirim ? "terkirim" + (o.kirim.ongkir ? ", ongkir dari laci" : "") : "sudah diambil") + '</button>' : '') +
        (aktifO ? '<button type="button" data-ed="' + o.id + '">Ubah pesanan</button><button type="button" class="po-x" data-bt="' + o.id + '">Batalkan pesanan</button>' : '') + '</div></div></div>';
    });
    box.innerHTML = h + lembar;
    box.querySelectorAll("[data-lagi]").forEach(function (b) { b.onclick = function () { PS.lagi = b.dataset.lagi || null; render(); }; });
    box.querySelectorAll(".po-g button:not([data-bt])").forEach(function (b) { b.addEventListener("click", function () { PS.lagi = null; if (document.querySelector(".po-l")) render(); }); });
    var byId = function (id) { return PS.data.pesanan.filter(function (o) { return o.id === id; })[0]; };
    box.querySelectorAll("[data-cm]").forEach(function (b) { b.onclick = function () {
      var t = decodeURIComponent(b.dataset.cm), ke = b.dataset.ke;
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { toast("Pesan tersalin. Tempel di chat WA " + ke + "."); }, function () { toast("Gagal menyalin."); }); else toast("Gagal menyalin.");
    }; });
    box.querySelectorAll("[data-pf2]").forEach(function (b) { b.onclick = function () { PS.f = b.dataset.pf2; PS.fPilih = true; render(); }; });
    document.getElementById("ps-baru").onclick = function () { PS.form = { nama: "", wa: "", tgl: geserHari(hi, 1), jam: "", items: [], catatan: "", dp: null, lewat: "Cash", kirim: null }; PS.cari = ""; render(); };
    box.querySelectorAll("[data-nx]").forEach(function (b) {
      b.onclick = function () {
        var o = byId(b.dataset.nx), nx = NEXT_PS[o.status], sisa = o.total - o.bayar.reduce(function (a, x) { return a + x.jumlah; }, 0);
        if (nx === "Dikonfirmasi" && o.items.some(function (x) { return !x.mitra; })) { toast("Pilih dulu mitra pembuat tiap jajanan."); PS.form = JSON.parse(JSON.stringify(o)); PS.cari = ""; render(); return; }
        if (nx === "Diambil" && sisa > 0) { PS.lunas = o.id; PS.lewat = "Cash"; render(); return; }
        kirimPesanan({ op: "status", id: o.id, status: nx }, o.nama + ": " + nx);
      };
    });
    box.querySelectorAll("[data-lw]").forEach(function (b) { b.onclick = function () { PS.lewat = b.dataset.lw; box.querySelectorAll("[data-lw]").forEach(function (x) { x.classList.toggle("on", x === b); }); }; });
    var lb = box.querySelector("#ps-lbatal"); if (lb) lb.onclick = function () { PS.lunas = null; render(); };
    box.querySelectorAll("[data-lok]").forEach(function (b) {
      b.onclick = function () { var j = +box.querySelector("#ps-lj").value.replace(/\D/g, ""), o = byId(b.dataset.lok); kirimPesanan({ op: "status", id: o.id, status: "Diambil", bayar: j, lewat: PS.lewat }, o.nama + " diambil" + (j ? ", lunas " + rp(j) : ""), function () { PS.lunas = null; }); };
    });
    box.querySelectorAll("[data-nt]").forEach(function (b) { b.onclick = function () { bukaNota(byId(b.dataset.nt)); }; });
    box.querySelectorAll("[data-dp]").forEach(function (b) { b.onclick = function () { PS.dpId = b.dataset.dp; PS.lunas = null; PS.lewat = "Cash"; render(); }; });
    var dbt = box.querySelector("#ps-dbatal"); if (dbt) dbt.onclick = function () { PS.dpId = null; render(); };
    box.querySelectorAll("[data-dj]").forEach(function (b) { b.onclick = function () { box.querySelector("#ps-dj").value = (+b.dataset.dj).toLocaleString("id-ID"); }; });
    box.querySelectorAll("[data-hb]").forEach(function (b) {
      b.onclick = function () {
        var p2 = b.dataset.hb.split("|"), o = byId(p2[0]), x = o.bayar.filter(function (y) { return String(y.baris) === p2[1]; })[0];
        if (!x || !confirm("Hapus pembayaran " + (x.jenis || "") + " " + rp(x.jumlah) + " (" + x.lewat + ", " + tglPendek(x.tgl) + ") dari pesanan " + o.nama + "?\n\nPakai ini kalau salah catat. Setelah itu catat ulang yang benar.")) return;
        kirimPesanan({ op: "hapusBayar", id: o.id, baris: x.baris }, "Pembayaran " + rp(x.jumlah) + " dihapus");
      };
    });
    if (PS.gulir) { var kp = box.querySelector("#kf-salin"); if (kp || !PS.busy) PS.gulir = null; if (kp) setTimeout(function () { kp.closest(".ps-card").scrollIntoView({ block: "start", behavior: "smooth" }); }, 50); }
    box.querySelectorAll("[data-kf]").forEach(function (b) { b.onclick = function () { PS.konf = b.dataset.kf; PS.kDp = null; render(); }; });
    var kb = box.querySelector("#kf-tutup"); if (kb) kb.onclick = function () { PS.konf = null; render(); };
    var kj = box.querySelector("#kf-dp"); if (kj) kj.onchange = function () { PS.kDp = +kj.value.replace(/\D/g, "") || 0; render(); };
    box.querySelectorAll("[data-kq]").forEach(function (b) { b.onclick = function () { PS.kDp = +b.dataset.kq; render(); }; });
    var ki = box.querySelector("#kf-info"); if (ki) ki.onchange = function () {
      var t = ki.value.trim(); PS.data.infoBayar = t; render();
      api("pesananSet", { op: "infoBayar", teks: t }).then(function (res) { if (sesiHabis(res)) return; toast(res.ok ? "Info pembayaran disimpan untuk semua HP" : res.pesan); }).catch(function () { toast("Tidak ada sinyal, info pembayaran belum tersimpan."); });
    };
    var ks2 = box.querySelector("#kf-salin"); if (ks2) ks2.onclick = function () {
      var t = decodeURIComponent(ks2.dataset.t);
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { toast("Pesan konfirmasi tersalin. Tempel di chat WA pemesan."); }, function () { toast("Gagal menyalin."); }); else toast("Gagal menyalin.");
    };
    box.querySelectorAll("[data-dok]").forEach(function (b) {
      b.onclick = function () {
        var o = byId(b.dataset.dok), j = +String(box.querySelector("#ps-dj").value).replace(/\D/g, "") || 0, tg = box.querySelector("#ps-dt").value;
        if (!j) { toast("Isi jumlahnya."); return; }
        var sudah = o.bayar.reduce(function (a, x) { return a + x.jumlah; }, 0);
        // Langsung bayar penuh = pelunasan (bukan DP); bayar sebagian pertama kali = DP
        var dulu = sudah + j >= o.total || o.bayar.length ? "Pelunasan" : "DP";
        kirimPesanan({ op: "bayar", id: o.id, jumlah: j, lewat: PS.lewat, jenis: dulu, tgl: tg }, o.nama + ": " + dulu + " " + rp(j) + " dicatat", function () { PS.dpId = null; PS.nota = o.id; });
      };
    });
    box.querySelectorAll("[data-mb]").forEach(function (b) { b.onclick = function () { var o = byId(b.dataset.mb); kirimPesanan({ op: "mitraBayar", id: o.id }, "Hak mitra pesanan " + o.nama + " dibayar"); }; });
    box.querySelectorAll("[data-ed]").forEach(function (b) { b.onclick = function () { var o = byId(b.dataset.ed); PS.form = JSON.parse(JSON.stringify(o)); PS.cari = ""; render(); }; });
    box.querySelectorAll("[data-bt]").forEach(function (b) {
      b.onclick = function () {
        var o = byId(b.dataset.bt); if (o && confirm("Yakin batalkan pesanan " + o.nama + " " + rp(o.total) + "?")) kirimPesanan({ op: "status", id: o.id, status: "Batal" }, "Pesanan " + o.nama + " dibatalkan");
      };
    });
  }
  // Harga titip biasa mitra itu vs harga ke mitra untuk pesanan ini (pesanan borongan bisa beda)
  function petunjukHarga(x) {
    if (!x.mitra) return "";
    var biasa = 0; (S.data.mitra || []).forEach(function (m) { if (!biasa && (x.mitraNama ? m.nama === x.mitraNama : m.nama.replace(/\s*\(.*\)\s*$/, "").trim() === x.mitra)) biasa = m.harga; });
    if (!biasa) return '<p class="hint">Harga ke mitra bisa diubah khusus pesanan ini (mis. borongan, nasi ditambah).</p>';
    return x.setor && x.setor !== biasa
      ? '<p class="hint">Harga titip biasa ' + rp(biasa) + '. Pesanan ini ' + rp(x.setor) + '/pcs (' + (x.setor < biasa ? "−" : "+") + rp(Math.abs(x.setor - biasa)).replace("Rp ", "Rp") + '), dipakai waktu bayar mitra.</p>'
      : '<p class="hint">Sama dengan harga titip (' + rp(biasa) + '). Ubah kalau pesanan ini beda harga.</p>';
  }
  function formPesanan(box) {
    var F2 = PS.form, baru = !F2.id, jajan = F2.items.reduce(function (a, x) { return a + x.qty * x.harga; }, 0), total = jajan + (F2.kirim ? F2.kirim.ongkir || 0 : 0);
    var q = normProduk(PS.cari), hasil = q && PR.data ? PR.data.produk.filter(function (x) { return x.status !== "Berhenti" && cocokDi(x, PS.cari); }).slice(0, 12) : [];
    // mitra yang belum punya produk di katalog tetap harus bisa dipilih
    var adaDiHasil = hasil.map(function (x) { return x.mitra; }), hasilM = q ? (S.data.mitra || []).map(function (m, j) { return [m, j]; }).filter(function (z) { var dasar = z[0].nama.replace(/\s*\(.*\)\s*$/, "").trim(); return cocokMitra(z[0].nama, z[0].nomor, PS.cari) && adaDiHasil.indexOf(dasar) < 0; }).slice(0, 6) : [];
    var h = '<div class="m"><button type="button" class="btn-s" id="pf2-kembali" style="align-self:flex-start">‹ Kembali</button><b>' + (baru ? "Pesanan baru" : "Ubah pesanan") + '</b>' +
      '<div class="frm"><label class="w15">Nama pemesan<input id="pf2-nm" value="' + esc(F2.nama) + '" placeholder="mis. Bu Ani (arisan)"></label><label class="w15">No WA<input id="pf2-wa" inputmode="tel" value="' + esc(F2.wa) + '"></label>' +
      '<label class="w15">Tanggal ambil / kirim<input type="date" id="pf2-tg" value="' + esc(F2.tgl) + '"></label><label class="w15">Jam<input type="time" id="pf2-jm" value="' + esc(F2.jam) + '"></label></div>' +
      '<b class="lbl-k">Isi pesanan</b>' +
      (F2.masuk ? '<p class="banner" style="margin:0">Pesanan ini sudah masuk setoran ' + F2.masuk.map(function (m) { return esc(m.nama) + " +" + m.qty; }).join(", ") + '. Ubah jumlah atau harga di sini tidak mengubah setoran yang sudah tercatat.</p>' : '');
    F2.items.forEach(function (x, i) {
      h += '<div class="ps-it"><div class="mh"><span><b>' + (x.mitra ? esc(x.mitra) : "Mitra belum dipilih") + '</b></span><button type="button" class="btn-s" data-ix="' + i + '" aria-label="Hapus ' + esc(x.produk || x.mitra) + '">✕</button></div>' +
        (x.mitra ? '<button type="button" class="btn-s" data-img="' + i + '" style="align-self:flex-start">Ganti mitra</button>' : (function () {
          var q = String((PS.cm || {})[i] || "").toLowerCase().trim(), hasil = q ? (S.data.mitra || []).map(function (m, j) { return [m, j]; }).filter(function (z) { return cocokMitra(z[0].nama, z[0].nomor, q); }).slice(0, 6) : [];
          return '<input type="search" data-ims="' + i + '" placeholder="Mitra pembuat: nomor, nama, atau produk" value="' + esc((PS.cm || {})[i] || "") + '" autocomplete="off" aria-label="Cari mitra pembuat">' +
            (q ? '<div class="pk-hasil">' + (hasil.length ? hasil.map(function (z) { return '<button type="button" data-imp="' + i + '|' + z[1] + '"><span>' + noTag(z[0].nomor) + esc(z[0].nama) + ketemu(z[0].nama, q) + '<br><small class="hint">setor ' + rp(z[0].harga) + '</small></span><span class="tag ok">Pilih</span></button>'; }).join("") : '<p class="hint" style="padding:8px">Tidak ada mitra dengan nama itu.</p>') + '</div>' : '');
        })()) +
        '<div class="frm"><label class="w3">Nama produk yang dipesan<input data-ip="' + i + '" value="' + esc(x.produk) + '" placeholder="mis. Sandwich katsu"' + (x.produk ? '' : ' class="kosong"') + '></label><label>Jumlah<input inputmode="numeric" data-iq="' + i + '" value="' + x.qty + '"></label><label>Harga jual/pcs<input inputmode="numeric" data-ih="' + i + '" value="' + x.harga + '"></label><label>Harga ke mitra/pcs<input inputmode="numeric" data-is="' + i + '" value="' + x.setor + '"></label></div>' + petunjukHarga(x) + '</div>';
    });
    h += '<input type="search" id="pf2-cari" placeholder="Cari nomor, nama mitra, atau produk…" value="' + esc(PS.cari) + '" autocomplete="off">';
    if (q) h += '<div class="pk-hasil">' + (hasil.length ? hasil.map(function (x, i) { return '<button type="button" data-ad="' + i + '"><span>' + esc(x.produk) + '<br><small class="hint">' + noTag(nomorOrang(x.mitra)) + esc(x.mitra) + ' · ' + esc(x.status) + (x.harga ? " · " + rp(x.harga) : "") + '</small></span><span class="tag ok">+ Tambah</span></button>'; }).join("") : '') +
      hasilM.map(function (z) { return '<button type="button" data-am="' + z[1] + '"><span>' + noTag(z[0].nomor) + esc(z[0].nama) + '<br><small class="hint">mitra · belum ada produk di katalog · setor ' + rp(z[0].harga) + '</small></span><span class="tag ok">+ Pilih</span></button>'; }).join("") +
      '<button type="button" id="pf2-manual"><span>Tambah "' + esc(PS.cari) + '" (belum ada di katalog)</span></button></div>';
    var pcs = F2.items.reduce(function (a, x) { return a + (x.qty || 0); }, 0), kurang = (F2.jam || "") > JAM_MIN_PESAN && pcs < MIN_PCS_SIANG;
    h += '<p class="hint">Diambil di lapak. Pembeli yang mau pakai GoSend/Grab pesan sendiri; kita kasih alamat lapak waktu pesanan siap.</p>';
    if (kurang) h += '<p class="banner" style="margin:0"><b>Di atas jam 10.00 minimal ' + MIN_PCS_SIANG + ' pcs</b> (sekarang ' + pcs + '). Lewat jam itu mitra harus bikin lagi. Ke pembeli cukup bilang minimalnya, alasannya tidak usah.</p>';
    // shortcut: pilihan Dikirim cuma muncul untuk pesanan lama yang sudah terlanjur dikirim; hapus kalau sudah tidak ada
    if (F2.kirim) h += '<b class="lbl-k">Cara terima</b><div class="seg3" style="grid-template-columns:1fr 1fr">' + [["", "Diambil di lapak"], ["k", "Dikirim"]].map(function (x) { return '<button type="button" data-kr="' + x[0] + '" class="' + (!!F2.kirim === !!x[0] ? "on" : "") + '">' + x[1] + '</button>'; }).join("") + '</div>';
    if (F2.kirim) h += '<label class="datepick" style="flex-direction:column;align-items:stretch">Alamat kirim<input id="pf2-al" value="' + esc(F2.kirim.alamat) + '" placeholder="mis. Jl. Cijerah No 12, pagar hijau"' + (F2.kirim.alamat ? '' : ' class="kosong"') + '></label>' +
      '<div class="who-k"><span class="hint" style="align-self:center">Lewat</span>' + ["GoSend", "GrabExpress", "Kurir sendiri"].map(function (x) { return '<button type="button" data-kl="' + x + '" class="' + (F2.kirim.lewat === x ? "on" : "") + '">' + x + '</button>'; }).join("") + '</div>' +
      '<div class="step on1"><span>Ongkir<br><small class="hint">kosongkan kalau belum tahu</small></span><input type="text" inputmode="numeric" id="pf2-ok" placeholder="Belum tahu" value="' + (F2.kirim.ongkir ? F2.kirim.ongkir.toLocaleString("id-ID") : "") + '" aria-label="Ongkir"></div>' +
      '<p class="hint">Ongkir ditambahkan ke total. Saat ditandai Terkirim, ongkir otomatis dicatat keluar dari laci untuk bayar driver.</p>';
    h += '<div class="calc">' + (F2.kirim ? '<div class="r"><span>Jajanan</span><span>' + rp(jajan) + '</span></div><div class="r"><span>Ongkir</span><span>' + (F2.kirim.ongkir ? rp(F2.kirim.ongkir) : "belum diisi") + '</span></div>' : '') + '<div class="r tot"><span>Total</span><span>' + rp(total) + '</span></div></div>';
    if (baru) h += '<div class="step on1"><span>DP<br><small class="hint">kosongkan kalau belum bayar</small></span><input type="text" inputmode="numeric" id="pf2-dp" placeholder="Belum DP" value="' + (F2.dp ? F2.dp.toLocaleString("id-ID") : "") + '" aria-label="DP"></div>' +
      '<div class="who-k"><span class="hint" style="align-self:center">Cepat</span>' + [["0", "Belum DP"], ["50", "50%"], ["100", "Lunas"]].map(function (x) { var v = x[0] === "0" ? 0 : x[0] === "100" ? total : Math.ceil(total / 2 / 500) * 500; return '<button type="button" data-dq="' + v + '" class="' + ((F2.dp || 0) === v && (v || !F2.dp) ? "on" : "") + '">' + x[1] + '</button>'; }).join("") + '</div>' +
      '<div class="who-k"><span class="hint" style="align-self:center">DP lewat</span>' + ["Cash", "QRIS", "Transfer"].map(function (x) { return '<button type="button" data-dl="' + x + '" class="' + (F2.lewat === x ? "on" : "") + '">' + x + '</button>'; }).join("") + '</div>';
    h += '<label class="datepick" style="flex-direction:column;align-items:stretch">Catatan<input id="pf2-ct" value="' + esc(F2.catatan) + '" placeholder="mis. dipisah 2 dus"></label>' +
      '<button type="button" class="pay" id="pf2-simpan"' + (PS.busy ? " disabled" : "") + '>Simpan pesanan</button></div>';
    box.innerHTML = h;
    var ambil = function () { var al = box.querySelector("#pf2-al"); if (al && F2.kirim) F2.kirim.alamat = al.value; F2.nama = box.querySelector("#pf2-nm").value; F2.wa = box.querySelector("#pf2-wa").value; F2.tgl = box.querySelector("#pf2-tg").value; F2.jam = box.querySelector("#pf2-jm").value; F2.catatan = box.querySelector("#pf2-ct").value; };
    var angka = function (v) { return +String(v).replace(/\D/g, "") || 0; };
    box.querySelector("#pf2-kembali").onclick = function () { PS.form = null; render(); };
    box.querySelector("#pf2-jm").onchange = function () { ambil(); render(); };
    box.querySelectorAll("[data-ims]").forEach(function (inp) {
      inp.oninput = function () { ambil(); PS.cm = PS.cm || {}; PS.cm[inp.dataset.ims] = inp.value; var pos = inp.selectionStart, k = inp.dataset.ims; render(); var n = document.querySelector('[data-ims="' + k + '"]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
    });
    box.querySelectorAll("[data-imp]").forEach(function (b) { b.onclick = function () { ambil(); var p2 = b.dataset.imp.split("|"), m = S.data.mitra[+p2[1]], it = F2.items[+p2[0]]; it.mitra = m.nama.replace(/\s*\(.*\)\s*$/, "").trim(); it.mitraNama = m.nama; it.setor = m.harga; if (PS.cm) delete PS.cm[p2[0]]; render(); }; });
    box.querySelectorAll("[data-img]").forEach(function (b) { b.onclick = function () { ambil(); var it = F2.items[+b.dataset.img]; it.mitra = ""; it.mitraNama = ""; render(); }; });
    box.querySelectorAll("[data-ip]").forEach(function (inp) { inp.onchange = function () { ambil(); F2.items[+inp.dataset.ip].produk = inp.value.trim(); render(); }; });
    ["iq", "ih", "is"].forEach(function (k) { box.querySelectorAll("[data-" + k + "]").forEach(function (inp) { inp.onchange = function () { ambil(); var it = F2.items[+inp.getAttribute("data-" + k)]; it[{ iq: "qty", ih: "harga", is: "setor" }[k]] = angka(inp.value); render(); }; }); });
    box.querySelectorAll("[data-ix]").forEach(function (b) { b.onclick = function () { ambil(); var it = F2.items[+b.dataset.ix]; if (!confirm("Yakin hapus " + (it.produk || it.mitra || "baris ini") + " dari pesanan?")) return; F2.items.splice(+b.dataset.ix, 1); render(); }; });
    var c = box.querySelector("#pf2-cari");
    c.oninput = function () { ambil(); PS.cari = c.value; var pos = c.selectionStart; render(); var n = document.getElementById("pf2-cari"); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
    box.querySelectorAll("[data-ad]").forEach(function (b) { b.onclick = function () { ambil(); var x = hasil[+b.dataset.ad]; var kategori = x.produk === golNama(x.mitra) || x.produk === x.mitra;
        F2.items.push({ produk: kategori ? "" : x.produk, mitra: x.mitra, qty: 10, harga: x.harga || 0, setor: setorDari(x.mitra) }); PS.cari = ""; render();
        var n = document.querySelector('[data-ip="' + (F2.items.length - 1) + '"]'); if (n && !n.value) n.focus(); }; });
    box.querySelectorAll("[data-am]").forEach(function (b) { b.onclick = function () { ambil(); var m = S.data.mitra[+b.dataset.am];
        F2.items.push({ produk: "", mitra: m.nama.replace(/\s*\(.*\)\s*$/, "").trim(), mitraNama: m.nama, qty: 10, harga: 0, setor: m.harga }); PS.cari = ""; render();
        var n = document.querySelector('[data-ip="' + (F2.items.length - 1) + '"]'); if (n) n.focus(); }; });
    var mn = box.querySelector("#pf2-manual"); if (mn) mn.onclick = function () { ambil(); F2.items.push({ produk: PS.cari.trim(), mitra: "", qty: 10, harga: 0, setor: 0 }); PS.cari = ""; render(); };
    box.querySelectorAll("[data-kr]").forEach(function (b) { b.onclick = function () { ambil(); F2.kirim = b.dataset.kr ? F2.kirim || { alamat: "", lewat: "GoSend", ongkir: 0 } : null; render(); }; });
    box.querySelectorAll("[data-kl]").forEach(function (b) { b.onclick = function () { ambil(); F2.kirim.lewat = b.dataset.kl; render(); }; });
    var ok = box.querySelector("#pf2-ok"); if (ok) ok.onchange = function () { ambil(); F2.kirim.ongkir = angka(ok.value); render(); };
    var dp = box.querySelector("#pf2-dp"); if (dp) dp.onchange = function () { ambil(); F2.dp = Math.min(angka(dp.value), total); render(); };
    box.querySelectorAll("[data-dq]").forEach(function (b) { b.onclick = function () { ambil(); F2.dp = +b.dataset.dq; render(); }; });
    box.querySelectorAll("[data-dl]").forEach(function (b) { b.onclick = function () { ambil(); F2.lewat = b.dataset.dl; render(); }; });
    box.querySelector("#pf2-simpan").onclick = function () {
      ambil();
      if (!F2.nama.trim() || !F2.tgl || !F2.items.length) { toast("Isi nama pemesan, tanggal ambil, dan minimal satu produk."); return; }
      if (F2.items.some(function (x) { return !String(x.produk || "").trim(); })) { toast("Isi nama produk yang dipesan (mis. Sandwich katsu) di setiap baris."); return; }
      if (F2.kirim && !String(F2.kirim.alamat || "").trim()) { toast("Isi alamat kirim, atau pilih Diambil di lapak."); return; }
      if (kurang && !confirm("Pesanan jam " + F2.jam + " cuma " + pcs + " pcs. Di atas jam 10.00 minimal " + MIN_PCS_SIANG + " pcs.\n\nTetap simpan (pengecualian)?")) return;
      kirimPesanan({ op: "simpan", p: { id: F2.id || "", nama: F2.nama.trim(), wa: F2.wa.trim(), tgl: F2.tgl, jam: F2.jam, items: F2.items, catatan: F2.catatan.trim(), dp: baru ? F2.dp : 0, lewat: F2.lewat, kirim: F2.kirim } },
        baru ? "Pesanan " + F2.nama.trim() + " disimpan" : "Pesanan diubah", function (res) { PS.form = null; if (baru && res && res.id) { if (F2.dp) PS.nota = res.id; else { PS.konf = res.id; PS.kDp = null; PS.gulir = res.id; } } PS.f = F2.tgl <= PS.data.hariIni ? "h" : F2.tgl === geserHari(PS.data.hariIni, 1) ? "b" : "a"; });
    };
  }

  /* ---------- Katalog produk (semua petugas) ---------- */
  var PR = { data: null, busy: false, pesan: "", q: "", f: "", mitra: null, edit: null };
  var ST_PR = { "Produk utama": "ok", "Kadang-kadang": "wt", "Berhenti": "off" };
  function muatProduk() { muatCepat(PR, "produk", "produk", {}, "Tidak ada sinyal. Katalog produk butuh internet."); }
  function tglPendek(iso) { var p = String(iso).split("-"); return p.length === 3 ? +p[2] + " " + ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"][+p[1] - 1] + " " + p[0] : esc(iso); }
  function normProduk(x) { return String(x).toLowerCase().replace(/risoles/g, "risol").replace(/[^a-z0-9]+/g, " ").trim(); }
  function linkWa(no) { no = String(no || "").replace(/[^\d]/g, ""); if (no.charAt(0) === "0") no = "62" + no.slice(1); else if (no.charAt(0) === "8") no = "62" + no; return no.length >= 9 ? "https://wa.me/" + no : ""; }
  function tombolWa(m, label) { var u = m && linkWa(m.wa); return u ? '<a class="wa-btn" href="' + u + '" target="_blank" rel="noopener">' + (label || "Chat WA") + '</a>' : '<span class="hint">No WA belum ada</span>'; }
  function pilProduk(x) { return '<span class="pill ' + ST_PR[x.status] + '"><i></i>' + esc(x.status) + '</span>'; }
  function viewProduk(box) {
    if (!PR.data && !PR.busy && !PR.pesan) muatProduk();
    if (PR.pesan) { box.innerHTML = '<div class="banner">' + esc(PR.pesan) + ' <button type="button" class="btn-s" id="pr-ulang">Coba lagi</button></div>'; box.querySelector("#pr-ulang").onclick = muatProduk; return; }
    if (!PR.data) { box.innerHTML = kerangka(3); return; }
    var D = PR.data, waOf = {}, h = "";
    D.mitra.forEach(function (m) { waOf[m.nama] = m; });
    if (PR.mitra) {
      // Detail satu mitra: semua produknya + tambah produk
      var nm = PR.mitra, list = D.produk.filter(function (x) { return x.mitra === nm; });
      var gol = golonganMitra(nm), uWa = linkWa((waOf[nm] || {}).wa || "");
      h += '<div class="m"><div class="ps-act"><button type="button" class="btn-s" id="pr-kembali">‹ Semua produk</button><button type="button" class="btn-s" id="pr-kelola">Data mitra (Kelola) ›</button></div><div class="mh"><b class="big">' + esc(nm) + '</b>' + tombolWa(waOf[nm]) + '</div>' +
        (uWa ? '<a class="btn-s wa-minta" target="_blank" rel="noopener" href="' + waTeks(uWa, "Halo " + nm + ", kami lagi merapikan daftar produk di Pusat Jajanan Aa Jidun. Boleh kirim daftar semua produk yang bisa dibuat, termasuk yang jarang dititip? Sekalian harganya kalau beda. Terima kasih.") + '">Minta daftar produk lewat WA</a>' : '') +
        '<p class="hint">Satu harga bisa isi banyak produk. Kalau harganya beda, tambah golongan harga dulu di <b>Data mitra</b>.</p></div>';
      var baris = function (x) {
        if (PR.edit === x.baris) return formProduk(x);
        return '<div class="pr-row"><span><b>' + esc(x.produk) + '</b>' + (x.catatan ? '<small class="hint">' + esc(x.catatan) + '</small>' : '') + '</span>' +
          '<span class="pr-act">' + (x.status === "Produk utama" ? '' : '<button type="button" class="st-btn ' + ST_PR[x.status] + '" data-ps="' + x.baris + '">' + esc(x.status) + '</button>') + '<button type="button" class="btn-s" data-pe="' + x.baris + '">Ubah</button></span></div>';
      };
      gol.forEach(function (g) {
        var L = list.filter(function (x) { return x.golongan === g.nama; });
        h += '<div class="m">' + kepalaHarga(g, g.harga, g.jual, L.length) + (L.length ? L.map(baris).join("") : '<p class="hint">Belum ada produk di harga ini.</p>') + kotakTambah(g.nama, g.jual) + '</div>';
      });
      var lain = list.filter(function (x) { return !gol.some(function (g) { return g.nama === x.golongan; }); });
      if (lain.length || !gol.length) h += '<div class="m"><b>' + (gol.length ? "Belum masuk harga mana pun" : "Produk") + '</b>' + (lain.length && gol.length ? '<p class="hint">Pencet Ubah, lalu pilih harganya.</p>' : '') + lain.map(baris).join("") + (gol.length ? "" : kotakTambah("", 0)) + '</div>';
    } else {
      var q = normProduk(PR.q);
      h += '<div class="m"><input type="search" id="pr-q" placeholder="Cari nomor, nama mitra, atau produk…" value="' + esc(PR.q) + '" autocomplete="off">' +
        '<div class="who-k">' + [["", "Semua"], ["aman", "Untuk cabang"]].concat(D.status.map(function (x) { return [x, x]; })).map(function (x) { return '<button type="button" data-pf="' + esc(x[0]) + '" class="' + (PR.f === x[0] ? "on" : "") + '">' + esc(x[1]) + '</button>'; }).join("") + '</div></div>';
      if (PR.f === "aman") h += daftarAman(daftarCabang(), PR.q);
      else if (q || PR.f) {
        var cocok = D.produk.filter(function (x) { return (!PR.f || x.status === PR.f) && (!q || PR.f && cocokDi(x, PR.q) || cocokProduk(x.produk, x.mitra, PR.q)); }), g = {}, urut = [];
        // nomor atau nama mitra yang cocok: tampil sebagai mitra dengan semua produknya, bukan satu kartu per produk
        var M = q && !PR.f ? D.mitra.filter(function (m) { var n = nomorDari(PR.q), no = nomorOrang(m.nama); return n != null && no != null ? no === n : cocokNama(m.nama, PR.q); }) : [];
        cocok.forEach(function (x) { var k = normProduk(x.produk); if (!g[k]) { g[k] = []; urut.push(k); } g[k].push(x); });
        if (M.length) h += '<p class="prog"><span>' + M.length + ' mitra ditemukan</span></p><div class="m">' + M.map(barisMitra).join("") + '</div>';
        if (urut.length || !M.length) h += '<p class="prog"><span>' + urut.length + ' produk ditemukan</span><span>' + cocok.length + ' dari mitra</span></p>';
        if (!urut.length && !M.length) h += '<p class="hint">Tidak ketemu. Coba nomor, nama mitra, atau produknya.</p>';
        urut.forEach(function (k) {
          h += '<div class="m"><div class="mh"><b>' + esc(g[k][0].produk) + '</b><span class="tag">' + g[k].length + ' mitra</span></div>' + g[k].map(function (x) {
            return '<div class="pr-row"><button type="button" class="pr-link" data-pm="' + esc(x.mitra) + '"><b>' + noTag(nomorOrang(x.mitra)) + esc(x.mitra) + '</b><small class="hint">' + (x.harga ? rp(x.harga) : "harga belum diisi") + '</small></button><span class="pr-act">' + pilProduk(x) + tombolWa(waOf[x.mitra], "WA") + '</span></div>';
          }).join("") + '</div>';
        });
      } else {
        h += '<p class="prog"><span>' + D.mitra.length + ' mitra · ' + D.produk.length + ' produk</span><span>Pencet mitra untuk lihat produknya</span></p><div class="m">';
        D.mitra.forEach(function (m) { h += barisMitra(m); });
        h += '</div>';
      }
    }
    box.innerHTML = h;
    var qi = box.querySelector("#pr-q");
    if (qi) qi.oninput = function () { PR.q = qi.value; var pos = qi.selectionStart; render(); var n = document.getElementById("pr-q"); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
    box.querySelectorAll("[data-pf]").forEach(function (b) { b.onclick = function () { PR.f = b.dataset.pf; render(); }; });
    box.querySelectorAll("[data-pm]").forEach(function (b) { b.onclick = function () { PR.mitra = b.dataset.pm; PR.edit = null; render(); }; });
    var kb = box.querySelector("#pr-kembali"); if (kb) kb.onclick = function () { PR.mitra = null; PR.edit = null; render(); };
    var kk = box.querySelector("#pr-kelola"); if (kk) kk.onclick = function () { K.sub = "mitra"; K.form = null; K.orang = PR.mitra; S.tab = "kelola"; animasi(); render(); };
    ikatTambah(box, PR.mitra);
    box.querySelectorAll("[data-pe]").forEach(function (b) { b.onclick = function () { PR.edit = +b.dataset.pe; render(); }; });
    box.querySelectorAll("[data-ps]").forEach(function (b) {
      b.onclick = function () {
        var x = D.produk.filter(function (y) { return y.baris === +b.dataset.ps; })[0], i = D.status.indexOf(x.status);
        simpanProduk({ baris: x.baris, mitra: x.mitra, produk: x.produk, harga: x.harga, catatan: x.catatan, golongan: x.golongan, status: D.status[(i + 1) % D.status.length] }, x.produk + ": " + D.status[(i + 1) % D.status.length]);
      };
    });
    var fp = box.querySelector("#pf-nama");
    if (fp) {
      var cek = function () {
        var v = normProduk(fp.value), el = box.querySelector("#pf-cek"); if (!v) { el.innerHTML = ""; return; }
        var mirip = D.produk.filter(function (x) { var n = normProduk(x.produk); return x.baris !== PR.edit && (n.indexOf(v) >= 0 || v.indexOf(n) >= 0 || n.split(" ")[0] === v.split(" ")[0] && v.split(" ")[0].length > 3); });
        el.innerHTML = mirip.length ? '<div class="banner">⚠ Mirip produk yang sudah ada:<br>' + mirip.slice(0, 6).map(function (x) { return "<b>" + esc(x.produk) + "</b> · " + esc(x.mitra) + " · " + esc(x.status); }).join("<br>") + '<br><small>Tetap bisa disimpan kalau memang beda.</small></div>' : '<p class="hint ok-t">✓ Belum ada yang punya produk ini.</p>';
      };
      fp.oninput = cek; cek();
      box.querySelector("#pf-gol").onchange = function () { box.querySelector("#pf-harga-l").hidden = !!this.value; };
      box.querySelector("#pf-batal").onclick = function () { PR.edit = null; render(); };
      box.querySelector("#pf-simpan").onclick = function () {
        var gsel = box.querySelector("#pf-gol").value, g = golonganMitra(PR.mitra).filter(function (z) { return z.nama === gsel; })[0];
        var p = { baris: PR.edit, mitra: PR.mitra, produk: fp.value.trim(), golongan: gsel, harga: g ? g.jual : +box.querySelector("#pf-harga").value.replace(/\D/g, ""), status: box.querySelector("#pf-st").value, catatan: box.querySelector("#pf-cat").value.trim() };
        if (!p.produk) { toast("Isi nama produknya dulu."); return; }
        simpanProduk(p, p.produk + " disimpan");
      };
    }
  }
  // Produk katalog ini cocok dengan yang dicari: nomor mitranya, nama mitranya, atau produknya
  function cocokDi(x, q) { var n = nomorDari(q), no = nomorOrang(x.mitra); return n != null && no != null ? no === n : cocokNama(x.mitra, q) || cocokProduk(x.produk, x.mitra, q); }
  function barisMitra(m) {
    var L = PR.data.produk.filter(function (x) { return x.mitra === m.nama && x.status !== "Berhenti"; }), aman = daftarCabang().some(function (g) { return g.orang === m.nama && statusCabang(g) === "ok"; });
    return '<div class="pr-row"><button type="button" class="pr-link" data-pm="' + esc(m.nama) + '"><b>' + noTag(nomorOrang(m.nama)) + esc(m.nama) + (aman ? titikCabang("ok") : "") + '</b><small class="hint">' + (L.length ? L.slice(0, 4).map(function (x) { return esc(x.produk); }).join(", ") + (L.length > 4 ? " +" + (L.length - 4) : "") : "Belum ada produk") + '</small></button><span class="pr-act">' + tombolWa(m, "WA") + '</span></div>';
  }
  // Baris laporan harian milik orang ini = golongan harga (mis. "Pa Yoga" Extra Large Rp 9.000); produk ikut harga golongannya
  function golonganMitra(nm) { return (S.data && S.data.mitra || []).filter(function (m) { return orangDari(m.nama) === nm; }); }
  function kepalaHarga(m, setor, jual, n) {
    return '<div class="mh"><span><b>Setor ' + rp(setor) + tandaCabang(golCabang(m)) + '</b><small class="hint uk">jual ' + rp(jual) + ' · ' + n + ' produk · di laporan: ' + esc(m.nama) + '</small></span></div>';
  }
  // Isi beberapa produk sekaligus untuk satu harga (dipakai di Produk dan Kelola)
  function kotakTambah(gol, jual) {
    return '<div class="add-p"><input type="text" data-tn="' + esc(gol) + '" placeholder="mis. Pizza, Hotdog, Donat" aria-label="Tambah produk di ' + esc(gol || "mitra ini") + ', boleh beberapa, pisahkan koma"><button type="button" class="pay" data-tj="' + (jual || 0) + '">Tambah</button></div>' +
      '<p class="hint">Boleh beberapa sekaligus, pisahkan pakai koma.</p>';
  }
  function ikatTambah(box, orang) {
    box.querySelectorAll("[data-tn]").forEach(function (i) {
      var b = i.parentNode.querySelector("[data-tj]");
      i.onkeydown = function (e) { if (e.key === "Enter") b.click(); };
      b.onclick = function () {
        var L = i.value.split(/[,;\n]+/).map(function (x) { return x.trim(); }).filter(Boolean);
        if (!L.length) { toast("Isi nama produknya dulu."); i.focus(); return; }
        if (L.some(function (x) { return x.length > 60; })) { toast("Nama produk terlalu panjang. Pisahkan pakai koma."); return; }
        var ada = {}, n = 0, gol = i.dataset.tn; ((PR.data && PR.data.produk) || []).forEach(function (x) { if (x.mitra === orang && x.golongan === gol) ada[normProduk(x.produk)] = 1; });
        L = L.filter(function (x) { var k = normProduk(x), baru = !ada[k]; ada[k] = 1; return baru; });
        if (!L.length) { toast("Produk itu sudah ada."); return; }
        i.blur(); b.disabled = true;   // blur: selama kotak masih aktif, layar tidak digambar ulang
        var selesai = function (pesan) { b.disabled = false; toast(pesan); muatProduk(); };
        // satu per satu; kalau sinyal putus di tengah, sisanya tetap di kotak
        (function kirim() {
          if (!L.length) { i.value = ""; selesai(n + " produk ditambahkan"); return; }
          api("produkSet", { p: { mitra: orang, produk: L[0], golongan: gol, harga: +b.dataset.tj, status: "Produk utama" } }).then(function (res) {
            if (sesiHabis(res)) return;
            if (!res.ok) { i.value = L.join(", "); selesai(res.pesan); return; }
            L.shift(); n++; kirim();
          }).catch(function () { i.value = L.join(", "); selesai("Tidak ada sinyal, " + L.length + " produk belum tersimpan. Coba lagi."); });
        })();
      };
    });
  }
  // Mitra yang titip 2 minggu terakhir, dibagi: aman, harus dinego, belum ada nomor
  function daftarAman(G, q) {
    var L = G.filter(function (g) { return g.rutin && cocokMitra(g.nama, g.nomor, q); }).sort(function (a, b) { return a.mitra - b.mitra || (a.orang < b.orang ? -1 : 1); });
    return [["ok", "Jajanan Rp 5.000: setor Rp 4.000. Cabang bayar Rp 9.000.", "Setor Rp 8.000"],
      ["nego", "Kalau cuma beda harga untuk cabang, isi di Cabang › Atur cabang.", "Masih dinego"],
      ["nomor", "Isi di Kelola › nama mitra › Nomor nota.", "Belum ada nomor"]].map(function (z) {
      var A = L.filter(function (g) { return statusCabang(g) === z[0]; });
      return '<div class="m"><div class="mh"><b>' + titikCabang(z[0]) + z[2] + '</b><span class="tag">' + A.length + '</span></div><p class="hint">' + z[1] + '</p>' + A.map(function (g) {
        return '<div class="pr-row"><button type="button" class="pr-link" data-pm="' + esc(g.orang) + '"><b>' + noTag(g.nomor) + esc(g.orang) + '</b><small class="hint">' + (g.produk.length ? esc(g.produk.join(", ")) : "Belum ada produk") + '</small></button><span class="pr-act"><small>' + rp(g.mitra) + (g.aman ? "" : "<br>cabang " + rp(g.bayar)) + '</small></span></div>';
      }).join("") + '</div>';
    }).join("");
  }
  function formProduk(x) {
    var gol = golonganMitra(x.mitra);
    return '<div class="pr-form"><div class="frm"><label class="w3">Nama produk<input id="pf-nama" value="' + esc(x.produk) + '" placeholder="mis. Risoles mayo"></label>' +
      '<label class="w3">Harga ikut<select id="pf-gol">' + gol.map(function (g) { return '<option value="' + esc(g.nama) + '"' + (x.golongan === g.nama ? " selected" : "") + '>' + esc(g.nama) + ' · ' + esc(g.ukuran) + ' (jual ' + rp(g.jual) + ')</option>'; }).join("") +
        '<option value=""' + (!x.golongan ? " selected" : "") + '>Harga lain (isi sendiri)</option></select></label>' +
      '<label class="w15" id="pf-harga-l"' + (x.golongan ? ' hidden' : '') + '>Harga jual<input id="pf-harga" inputmode="numeric" value="' + (x.harga || "") + '" placeholder="Rp"></label>' +
      '<label class="w15">Status<select id="pf-st">' + opsi(PR.data.status, x.status) + '</select></label>' +
      '<label class="w3">Catatan<input id="pf-cat" value="' + esc(x.catatan) + '" placeholder="mis. bisa pesan min 20"></label></div><div id="pf-cek"></div>' +
      '<div class="acts"><button type="button" class="pay" id="pf-simpan"' + (PR.busy ? " disabled" : "") + '>Simpan</button><button type="button" class="hold" id="pf-batal">Batal</button></div></div>';
  }
  function simpanProduk(p, pesan) {
    PR.busy = true; render();
    api("produkSet", { p: p }).then(function (res) {
      PR.busy = false; if (sesiHabis(res)) return;
      if (!res.ok) { toast(res.pesan); render(); return; }
      toast(pesan); PR.edit = null; muatProduk();
    }).catch(function () { PR.busy = false; toast("Tidak ada sinyal. Coba lagi."); render(); });
  }

  /* ---------- Absen & gaji (khusus owner) ---------- */
  var A = { data: null, busy: false, pesan: "", nama: null, bln: null };
  var BLN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
  function muatAbsen() {
    A.busy = true; A.pesan = ""; renderLatar();
    api("kelolaAbsen").then(function (res) { A.busy = false; if (sesiHabis(res)) return; if (!res.ok) A.pesan = res.pesan; else A.data = res; renderLatar(); })
      .catch(function () { A.busy = false; A.pesan = "Tidak ada sinyal. Absen butuh internet."; renderLatar(); });
  }
  function hitungGaji(nama, bln) {
    var ab = A.data.absen[nama] || {}, am = A.data.ambil[nama] || [], r = { m: 0, l: 0, gaji: 0, ambil: 0, semua: 0 };
    Object.keys(ab).forEach(function (t) {
      var x = ab[t]; if (x[0] === "m") r.semua += x[1];
      if (t.slice(0, 7) !== bln) return;
      if (x[0] === "m") { r.m++; r.gaji += x[1]; } else r.l++;
    });
    am.forEach(function (x) { r.semua -= x[1]; if (x[0].slice(0, 7) === bln) r.ambil += x[1]; });
    return r;
  }
  function viewAbsen(box) {
    if (!A.data && !A.busy && !A.pesan) muatAbsen();
    if (A.pesan) { box.innerHTML = '<div class="banner">' + esc(A.pesan) + ' <button type="button" class="btn-s" id="a-ulang">Coba lagi</button></div>'; box.querySelector("#a-ulang").onclick = muatAbsen; return; }
    if (!A.data) { box.innerHTML = kerangka(2); return; }
    var hi = S.data.hariIni || S.data.tanggal, aktif = A.data.karyawan.filter(function (k) { return k.status !== "Nonaktif"; });
    if (!A.nama || !aktif.some(function (k) { return k.nama === A.nama; })) A.nama = aktif.length ? aktif[0].nama : null;
    A.bln = A.bln || hi.slice(0, 7);
    var kar = A.data.karyawan.filter(function (k) { return k.nama === A.nama; })[0];
    // Hari ini: semua orang di satu layar, sekali pencet per orang (dipencet lagi = dikosongkan)
    var hr = function (n) { return ((A.data.absen[n] || {})[hi] || [""])[0]; }, kosong = aktif.filter(function (k) { return !hr(k.nama); });
    var h = '<div class="m ab-h"><div class="mh"><b>Hari ini</b><small class="hint">' + (aktif.length - kosong.length) + ' dari ' + aktif.length + ' orang</small></div>' +
      aktif.map(function (k, i) { var st = hr(k.nama), b = function (v, t) { return '<button type="button" data-ah="' + i + '" data-v="' + v + '" aria-pressed="' + (st === v) + '" aria-label="' + esc(k.nama) + ' ' + t.toLowerCase() + '" class="' + (st === v ? v : "") + '">' + t + '</button>'; }; return '<div class="ab-r"><b>' + esc(k.nama) + '</b>' + b("m", "Masuk") + b("l", "Libur") + '</div>'; }).join("") +
      (kosong.length > 1 ? '<button type="button" class="pay" id="a-semua">' + (kosong.length === aktif.length ? "Semua masuk" : "Sisanya masuk semua") + '</button>' : '') + '</div>';
    h += '<div class="m"><b class="lbl-k">Kalender dan gaji</b><div class="who-k">' + aktif.map(function (k) { return '<button type="button" data-an="' + esc(k.nama) + '" class="' + (k.nama === A.nama ? "on" : "") + '">' + esc(k.nama) + '</button>'; }).join("") + '</div>';
    if (kar) {
      var p = A.bln.split("-").map(Number), awal = new Date(p[0], p[1] - 1, 1), n = new Date(p[0], p[1], 0).getDate(), ab = A.data.absen[kar.nama] || {};
      h += '<div class="nav-k"><button type="button" class="btn-s" id="a-prev" aria-label="Bulan sebelumnya">‹</button><b>' + BLN[p[1] - 1] + " " + p[0] + '</b><button type="button" class="btn-s" id="a-next" aria-label="Bulan berikutnya"' + (A.bln >= hi.slice(0, 7) ? " disabled" : "") + '>›</button></div>' +
        '<p class="hint">Pencet tanggal: sekali Masuk, dua kali Libur, tiga kali kosong.</p><div class="cal">' +
        ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"].map(function (d) { return '<span class="ch">' + d + '</span>'; }).join("");
      for (var b = 0; b < awal.getDay(); b++) h += '<span></span>';
      for (var t = 1; t <= n; t++) {
        var iso = A.bln + "-" + ("0" + t).slice(-2), x = ab[iso], st = x ? x[0] : "";
        h += '<button type="button" data-at="' + iso + '" class="' + st + '"' + (iso > hi ? " disabled" : "") + ' aria-label="' + t + " " + BLN[p[1] - 1] + ": " + (st === "m" ? "masuk" : st === "l" ? "libur" : "belum diisi") + '">' + t + '<small>' + (st === "m" ? "Masuk" : st === "l" ? "Libur" : "") + '</small></button>';
      }
      var g = hitungGaji(kar.nama, A.bln);
      h += '</div></div><div class="m"><div class="mh"><b>Gaji ' + esc(kar.nama) + ' · ' + BLN[p[1] - 1] + '</b><span class="tag">' + rp(kar.gaji) + '/hari</span></div><div class="calc">' +
        '<div class="r"><span>Masuk</span><span>' + g.m + ' hari</span></div><div class="r"><span>Libur</span><span>' + g.l + ' hari</span></div>' +
        '<div class="r"><span>Gaji bulan ini</span><span>' + rp(g.gaji) + '</span></div><div class="r minus"><span>Diambil bulan ini</span><span>' + rp(-g.ambil) + '</span></div>' +
        '<div class="r tot"><span>Belum diambil (semua)</span><span>' + rp(g.semua) + '</span></div></div>' +
        '<div class="step on1"><span>Ambil gaji</span><input type="text" inputmode="numeric" id="a-jml" placeholder="Rp" aria-label="Jumlah gaji diambil"></div>' +
        '<button type="button" class="pay" id="a-ambil"' + (A.busy ? " disabled" : "") + '>Catat ambil gaji</button>';
      var riw = (A.data.ambil[kar.nama] || []).filter(function (x) { return x[0].slice(0, 7) === A.bln; });
      if (riw.length) h += '<div class="calc">' + riw.map(function (x) { return '<div class="r"><span>Ambil ' + esc(x[0].slice(8)) + " " + BLN[p[1] - 1].slice(0, 3) + '</span><span>' + rp(x[1]) + '</span></div>'; }).join("") + '</div>';
      h += '</div>';
    }
    h += '<details class="m"><summary><b>Atur nama & gaji harian</b></summary><table class="ktab"><thead><tr><th>Nama</th><th>Gaji/hari</th><th>Status</th></tr></thead><tbody>' +
      A.data.karyawan.concat([{ nama: "", gaji: "", status: "Aktif" }]).map(function (k, i) {
        return '<tr><td><input data-ak="' + i + '" data-k="0" value="' + esc(k.nama) + '" placeholder="Nama baru"></td><td><input inputmode="numeric" data-ak="' + i + '" data-k="1" value="' + k.gaji + '"></td><td><select data-ak="' + i + '" data-k="2">' + opsi(["Aktif", "Nonaktif"], k.status) + '</select></td></tr>';
      }).join("") + '</tbody></table><p class="hint">Gaji baru berlaku untuk hari yang dicentang setelah ini. Hari yang sudah tercatat tetap pakai gaji lama.</p><button type="button" class="pay" id="a-kar">Simpan</button></details>';
    box.innerHTML = h;
    box.querySelectorAll("[data-an]").forEach(function (b) { b.onclick = function () { A.nama = b.dataset.an; render(); }; });
    var geser = function (d) { var q = A.bln.split("-").map(Number), x = new Date(q[0], q[1] - 1 + d, 1); A.bln = x.getFullYear() + "-" + ("0" + (x.getMonth() + 1)).slice(-2); render(); };
    if (box.querySelector("#a-prev")) { box.querySelector("#a-prev").onclick = function () { geser(-1); }; box.querySelector("#a-next").onclick = function () { geser(1); }; }
    var setAbsen = function (k, t, st) {
      var nama = k.nama, ab = A.data.absen[nama] || (A.data.absen[nama] = {}), lama = ab[t];
      if (st) ab[t] = [st, st === "m" ? (lama && lama[1]) || k.gaji : 0]; else delete ab[t];
      api("kelolaAbsenSet", { nama: nama, tanggal: t, status: st }).then(function (res) {
        if (sesiHabis(res)) return;
        if (!res.ok) { if (lama) ab[t] = lama; else delete ab[t]; toast(res.pesan || "Gagal menyimpan."); render(); }
      }).catch(function () { if (lama) ab[t] = lama; else delete ab[t]; toast("Tidak ada sinyal, absen belum tersimpan."); render(); });
    };
    box.querySelectorAll("[data-at]").forEach(function (b) {
      b.onclick = function () { var t = b.dataset.at, lama = (A.data.absen[kar.nama] || {})[t]; setAbsen(kar, t, !lama ? "m" : lama[0] === "m" ? "l" : ""); render(); };
    });
    box.querySelectorAll("[data-ah]").forEach(function (b) { b.onclick = function () { var k = aktif[+b.dataset.ah]; setAbsen(k, hi, hr(k.nama) === b.dataset.v ? "" : b.dataset.v); render(); }; });
    var sm = box.querySelector("#a-semua"); if (sm) sm.onclick = function () { kosong.forEach(function (k) { setAbsen(k, hi, "m"); }); render(); };
    var am = box.querySelector("#a-ambil");
    if (am) am.onclick = function () {
      var j = parseInt(box.querySelector("#a-jml").value.replace(/\D/g, ""), 10), nama = kar.nama;
      if (!j) { toast("Isi jumlahnya dulu."); return; }
      A.busy = true; render();
      api("kelolaAmbilGaji", { nama: nama, jumlah: j }).then(function (res) {
        A.busy = false; if (sesiHabis(res)) return;
        if (!res.ok) { toast(res.pesan); render(); return; }
        toast(nama + " ambil gaji " + rp(j)); A.data = null; muatAbsen();
      }).catch(function () { A.busy = false; toast("Tidak ada sinyal. Coba lagi."); render(); });
    };
    box.querySelector("#a-kar").onclick = function () {
      var rows = []; box.querySelectorAll("[data-ak]").forEach(function (i) { var r = +i.dataset.ak; rows[r] = rows[r] || []; rows[r][+i.dataset.k] = i.dataset.k === "1" ? +i.value.replace(/\D/g, "") : i.value.trim(); });
      rows = rows.filter(function (r) { return r && r[0]; });
      api("kelolaKaryawan", { rows: rows }).then(function (res) { if (sesiHabis(res)) return; toast(res.ok ? "Data gaji disimpan" : res.pesan); if (res.ok) { A.data = null; muatAbsen(); } })
        .catch(function () { toast("Tidak ada sinyal. Coba lagi."); });
    };
  }

  /* ---------- Kelola (khusus owner) ---------- */
  var K = { data: null, sub: "mitra", q: "", edit: null, busy: false, pesan: "", link: "" };
  function nomorBaris(D, o) {
    var g = o.rows.length ? D.mitra[o.rows[0]] : null, no = g ? g.nomor : null;
    return '<div class="r"><span>Nomor nota</span><span>' + (no != null ? noTag(no) : '<span class="hint">belum ada</span>') +
      (S.sesi.peran === "owner" && g ? ' <button type="button" class="btn-s" id="k-nomor" data-gn="' + esc(g.nama) + '" data-on="' + esc(o.nama) + '" data-no="' + (no == null ? "" : no) + '">Ganti</button>' : '') + '</span></div>';
  }
  function muatKelola() { muatCepat(K, "kelola", "kelolaData", {}, "Tidak ada sinyal. Menu Kelola butuh internet."); }
  function kirimKelola(aksi, isi, pesan, sesudah) {
    K.busy = true; render();
    isi = isi || {};
    api(aksi, isi).then(function (res) {
      K.busy = false;
      if (sesiHabis(res)) return;
      if (!res.ok) { toast(res.pesan || "Gagal menyimpan."); render(); return; }
      toast(pesan); if (sesudah) sesudah(res);
      PR.data = null; muatKelola(); muatHari();
    }).catch(function () { K.busy = false; toast("Tidak ada sinyal. Coba lagi."); render(); });
  }
  function opsi(list, val) { return list.map(function (o) { return '<option' + (String(o) === String(val) ? " selected" : "") + '>' + esc(o) + '</option>'; }).join(""); }
  // Nama mirip (tanpa sapaan): "Kue sus" vs "Ibu Kue Sus" → kemungkinan orang/jajanan yang sama
  function kataInti(n) { return String(n).toLowerCase().replace(/[()]/g, " ").split(/[^a-z0-9]+/).filter(function (w) { return w.length > 1 && ["ibu", "bu", "pa", "pak", "teh", "aa", "om", "mang", "bi", "kang", "neng", "mbak", "mas", "a"].indexOf(w) < 0; }); }
  function namaMirip(baru, daftar) {
    var a = kataInti(baru); if (!a.length) return [];
    return daftar.filter(function (n) { var b = kataInti(n), sama = a.filter(function (w) { return b.indexOf(w) >= 0; }).length; return sama && sama >= Math.min(2, a.length, b.length); });
  }
  function orangDari(n) { return String(n).replace(/\s*\(.*\)\s*$/, "").trim(); }
  function produkKatalog(nama) {
    if (!PR.data) { if (!PR.busy) muatProduk(); return "memuat…"; }
    var L = PR.data.produk.filter(function (x) { return x.mitra === orangDari(nama); });
    return L.length ? L.map(function (x) { return x.produk + (x.status !== "Produk utama" ? " (" + x.status.toLowerCase() + ")" : ""); }).join(", ") : "belum ada";
  }
  function linkNota(nomor) { return linkMitra("").replace(/mitra\.html\?k=$/, "nota.html?n=" + nomor); }
  function linkMitra(kode) { return location.href.split("?")[0].split("#")[0].replace(/[^/]*$/, "") + "mitra.html?k=" + kode; }
  function infoHarga(D, uk) { var z = D.harga.filter(function (x) { return x[0] === uk; })[0]; return z ? "Ukuran " + esc(uk) + ": setor ke mitra <b>" + rp(z[1]) + "</b> · harga jual " + rp(z[2]) + " per pcs" : ""; }
  function namaSusun(sp, pg, pr) { var n = [sp, pg].map(function (x) { return (x || "").trim(); }).filter(Boolean).join(" "); pr = (pr || "").trim(); return n ? n + (pr ? " (" + pr + ")" : "") : pr; }
  /* ---------- Mitra per orang (menggantikan Kelola → Mitra per baris) ---------- */
  // Satu orang = baris-baris laporan dengan kode sama atau nama orang sama; tiap baris = satu golongan harga
  function orangKelola(D) {
    var G = {}, urut = [], kodeOrang = {};
    D.mitra.forEach(function (m, i) {
      var o = orangDari(m.nama), k = (m.kode && kodeOrang["k" + m.kode]) || kodeOrang["o" + o] || o;
      kodeOrang["o" + o] = k; if (m.kode) kodeOrang["k" + m.kode] = k;
      if (!G[k]) { G[k] = { nama: o, rows: [] }; urut.push(k); } G[k].rows.push(i);
    });
    return urut.map(function (k) { return G[k]; });
  }
  function golNama(n) { var m = String(n).match(/\(([^)]*)\)\s*$/); return m ? m[1].trim() : ""; }
  function hargaUk(D, uk) { return D.harga.filter(function (z) { return z[0] === uk; })[0] || [uk, 0, 0]; }
  function dasarOrang(D, o) { var m = D.mitra[o.rows[0]]; return { sapaan: m.sapaan, panggilan: m.panggilan || (m.sapaan ? "" : o.nama), cara: m.cara, status: m.status, wa: m.wa, bank: m.bank, rek: m.rek, an: m.an, kode: m.kode }; }
  function viewMitraOrang(D) {
    var semua = orangKelola(D), h = "";
    if (!PR.data && !PR.busy) muatProduk();
    var produkOf = function (nama) { return PR.data ? PR.data.produk.filter(function (x) { return x.mitra === nama; }) : []; };
    var o = K.orang ? semua.filter(function (x) { return x.nama === K.orang; })[0] : null;
    if (K.form === "baru") return formMitraBaru(D);
    if (!o) {
      var q = K.q.toLowerCase(), f = K.fm || "aktif";
      var cocok = semua.filter(function (x) {
        var b = dasarOrang(D, x), np = produkOf(x.nama).length;
        var lolos = f === "aktif" ? b.status !== "Berhenti" : f === "tr" ? b.cara === "Transfer" : f === "kosong" ? !np && b.status !== "Berhenti" : b.status === "Berhenti";
        var no = x.rows.length ? D.mitra[x.rows[0]].nomor : null;
        return lolos && (cocokMitra(x.nama, no, q, true) || nomorDari(q) == null && x.rows.some(function (i) { return cocokNama(D.mitra[i].nama, q); }));
      });
      var hitungF = function (ff) { var K0 = K.fm; K.fm = ff; var n = 0; semua.forEach(function (x) { var b = dasarOrang(D, x), np = produkOf(x.nama).length; if (ff === "aktif" ? b.status !== "Berhenti" : ff === "tr" ? b.cara === "Transfer" : ff === "kosong" ? !np && b.status !== "Berhenti" : b.status === "Berhenti") n++; }); K.fm = K0; return n; };
      h += '<div class="m"><div class="mh"><b>Mitra</b><button type="button" class="btn-s" id="k-baru">+ Mitra baru</button></div>' +
        '<input type="search" id="k-q" placeholder="Cari nama, nomor, atau produk…" value="' + esc(K.q) + '">' +
        '<div class="who-k">' + [["aktif", "Aktif"], ["tr", "Transfer"], ["kosong", "Belum ada produk"], ["off", "Berhenti"]].map(function (z) { return '<button type="button" data-fm="' + z[0] + '" class="' + (f === z[0] ? "on" : "") + '">' + z[1] + ' ' + hitungF(z[0]) + '</button>'; }).join("") + '</div>' +
        '<div class="pk-hasil">' + cocok.map(function (x) {
          var b = dasarOrang(D, x), np = produkOf(x.nama).length, gols = x.rows.map(function (i) { return golNama(D.mitra[i].nama) || D.mitra[i].ukuran; });
          return '<button type="button" data-ko="' + esc(x.nama) + '"><span>' + noTag(x.rows.length ? D.mitra[x.rows[0]].nomor : null) + esc(x.nama) + ketemu(x.nama, K.q, true) + '<br><small class="hint">' + esc(gols.join(" · ")) + ' · ' + (PR.data ? (np ? np + " produk" : '<span style="color:var(--warn)">belum ada daftar produk</span>') : "…") + '</small></span><span class="tag ' + (b.status === "Berhenti" ? "wt" : b.cara === "Transfer" ? "tr" : "ok") + '">' + (b.status === "Berhenti" ? "Berhenti" : b.cara) + '</span></button>';
        }).join("") + (cocok.length ? "" : '<p class="hint">Tidak ada mitra.</p>') + '</div></div>';
      return h;
    }
    if (K.form === "diri") return formDiri(D, o);
    if (K.form && K.form.g != null) return formGolongan(D, o, K.form.g);
    var b = dasarOrang(D, o), u = linkWa(b.wa), link = b.kode ? linkMitra(b.kode) : "";
    h += '<div class="m"><div class="ps-act"><button type="button" class="btn-s" id="k-kembali">‹ Semua mitra</button></div>' +
      '<div class="mh"><b class="big">' + esc(o.nama) + '</b><span class="tag ' + (b.status === "Berhenti" ? "wt" : "ok") + '">' + esc(b.status) + '</span></div>' +
      '<b class="lbl-k">Data diri</b><div class="calc">' + nomorBaris(D, o) + '<div class="r"><span>No WA</span><span>' + (b.wa ? esc(b.wa) : '<span class="hint">belum diisi</span>') + '</span></div><div class="r"><span>Cara bayar</span><span>' + esc(b.cara) + '</span></div>' +
      (b.cara === "Transfer" ? '<div class="r"><span>Rekening</span><span>' + (b.rek ? esc(b.bank + " " + b.rek + (b.an ? " a.n. " + b.an : "")) : '<span class="hint">belum diisi</span>') + '</span></div>' : '') + '</div>' +
      '<div class="ps-act">' + (u ? '<a class="wa-btn" target="_blank" rel="noopener" href="' + u + '">Chat WA</a>' : '') +
        (link ? '<button type="button" class="wa-btn" data-sp="' + encodeURIComponent(pesanLink(o.nama, link)) + '">Salin pesan + link</button>' + '<button type="button" class="btn-s" data-sl="' + esc(link) + '">Salin link</button>' : '') +
        (u ? '<a class="btn-s" target="_blank" rel="noopener" href="' + waTeks(u, "Halo " + o.nama + ", kami lagi merapikan daftar produk di Pusat Jajanan Aa Jidun. Boleh kirim daftar semua produk yang bisa dibuat, termasuk yang jarang dititip? Sekalian harganya kalau beda. Terima kasih.") + '">Minta daftar produk</a>' : '') +
        '<button type="button" class="btn-s" id="k-diri">Ubah data diri</button></div></div>';
    h += '<div class="m"><b class="lbl-k">Harga dan produknya</b>';
    var pr = produkOf(o.nama), dipakai = {};
    o.rows.forEach(function (i) {
      var m = D.mitra[i], hz = hargaUk(D, m.ukuran), L = pr.filter(function (x) { return x.golongan === m.nama; });
      L.forEach(function (x) { dipakai[x.baris] = 1; });
      h += '<div class="golk">' + kepalaHarga(m, hz[1], hz[2], L.length) + '<div class="mh"><small class="hint">Kresek ' + m.kresek + (m.kresekPusat ? ' (ditanggung pusat)' : '') + '</small><button type="button" class="btn-s" data-kg="' + i + '">Ubah harga</button></div>' +
        '<label class="sepakat"><input type="checkbox" data-kpu="' + i + '"' + (m.kresekPusat ? ' checked' : '') + (K.busy ? ' disabled' : '') + '> Kresek ditanggung pusat (tidak dipotong dari mitra)</label>' +
        '<div class="chips2">' + (L.length ? L.map(function (x) { return '<span class="' + (x.status === "Produk utama" ? "" : "k") + '">' + esc(x.produk) + (x.status === "Produk utama" ? "" : " · " + esc(x.status.toLowerCase())) + '</span>'; }).join("") : '<span class="hint">belum ada produk</span>') + '</div>' +
        kotakTambah(m.nama, hz[2]) + '</div>';
    });
    var lain = pr.filter(function (x) { return !dipakai[x.baris]; });
    if (lain.length) h += '<div class="golk"><b>Produk lain</b><div class="chips2">' + lain.map(function (x) { return '<span class="k">' + esc(x.produk) + (x.harga ? " · " + rp(x.harga) : "") + '</span>'; }).join("") + '</div></div>';
    h += '<button type="button" class="link-b" id="k-gbaru">+ Tambah golongan harga</button>' +
      '<p class="hint">Harga setor cuma bisa diubah lewat tombol <b>Ubah harga</b>, dengan konfirmasi sudah disepakati dengan mitra.</p></div>';
    return h;
  }
  function pilihUkuran(D, uk) { return D.harga.map(function (z) { return '<option value="' + esc(z[0]) + '"' + (z[0] === uk ? " selected" : "") + '>' + esc(z[0]) + ' (setor ' + rp(z[1]) + ')</option>'; }).join(""); }
  function formMitraBaru(D) {
    var ukKresek = D.kresek.map(function (k) { return k[0]; });
    return '<div class="m"><button type="button" class="btn-s" id="k-kembali" style="align-self:flex-start">‹ Kembali</button><b>Mitra baru</b>' +
      '<b class="lbl-k">Data diri</b><div class="frm"><label>Sapaan<select id="k-sp">' + opsi(["", "Ibu", "Teh", "Pa", "A", "Mang", "Mama", "Om", "Neng"], "Ibu") + '</select></label>' +
      '<label class="w2">Nama panggilan<input id="k-pg"></label><label class="w3">No WhatsApp<input id="k-wa" inputmode="tel"></label>' +
      '<label class="w15">Cara bayar<select id="k-cb">' + opsi(["Cash", "Transfer"], "Cash") + '</select></label><label class="w15">Status<select id="k-st">' + opsi(["Aktif", "Berhenti"], "Aktif") + '</select></label></div>' +
      '<details><summary class="hint">Rekening (kalau transfer)</summary><div class="frm"><label class="w15">Bank / e-wallet<input id="k-bk"></label><label class="w15">No rekening<input id="k-rk" inputmode="numeric"></label><label class="w3">Atas nama<input id="k-an"></label></div></details>' +
      '<b class="lbl-k">Harga dan produk pertama</b><div class="frm"><label class="w3">Produknya (boleh beberapa, pisahkan koma)<input id="k-pr" placeholder="mis. Risol, Pastel"></label>' +
      '<label class="w15">Ukuran<select id="k-uk">' + pilihUkuran(D, "Standard") + '</select></label><label class="w15">Kresek<select id="k-kr">' + opsi(ukKresek, 18) + '</select></label></div>' +
      '<div class="pk-pilih"><span class="hint">Nama di laporan:</span> <b id="k-nm">–</b></div>' +
      '<label class="sepakat"><input type="checkbox" id="k-sepakat"> Harga setor sudah disepakati dengan mitra</label>' +
      '<button type="button" class="pay" id="k-simpan"' + (K.busy ? " disabled" : "") + '>' + (K.busy ? "Menyimpan…" : "Simpan mitra") + '</button>' +
      '<p class="hint">Mitra baru langsung bisa setor hari ini, dan link laporannya langsung dibuat. Harga kedua dan produk lain ditambah dari halaman mitra.</p></div>';
  }
  function formDiri(D, o) {
    var b = dasarOrang(D, o);
    return '<div class="m"><button type="button" class="btn-s" id="k-batal" style="align-self:flex-start">‹ ' + esc(o.nama) + '</button><b>Ubah data diri</b>' +
      '<div class="frm"><label>Sapaan<select id="d-sp">' + opsi(["", "Ibu", "Teh", "Pa", "A", "Mang", "Mama", "Om", "Neng"], b.sapaan) + '</select></label>' +
      '<label class="w2">Nama panggilan<input id="d-pg" value="' + esc(b.panggilan) + '"></label><label class="w3">No WhatsApp<input id="d-wa" inputmode="tel" value="' + esc(b.wa) + '"></label>' +
      '<label class="w15">Cara bayar<select id="d-cb">' + opsi(["Cash", "Transfer"], b.cara) + '</select></label><label class="w15">Status<select id="d-st">' + opsi(["Aktif", "Berhenti"], b.status) + '</select></label>' +
      '<label class="w15">Bank / e-wallet<input id="d-bk" value="' + esc(b.bank) + '"></label><label class="w15">No rekening<input id="d-rk" inputmode="numeric" value="' + esc(b.rek) + '"></label><label class="w3">Atas nama<input id="d-an" value="' + esc(b.an) + '"></label></div>' +
      '<div class="banner">Berlaku untuk <b>semua golongan</b> ' + esc(o.nama) + ' (' + o.rows.length + '). Ganti nama/cara bayar mulai hari ini; status Berhenti mulai minggu depan.</div>' +
      '<button type="button" class="pay" id="d-simpan"' + (K.busy ? " disabled" : "") + '>' + (K.busy ? "Menyimpan…" : "Simpan data diri") + '</button></div>';
  }
  function formGolongan(D, o, g) {
    var baru = g === "baru", m = baru ? null : D.mitra[g], ukKresek = D.kresek.map(function (k) { return k[0]; });
    return '<div class="m"><button type="button" class="btn-s" id="k-batal" style="align-self:flex-start">‹ ' + esc(o.nama) + '</button><b>' + (baru ? "Tambah golongan harga" : "Ubah golongan " + esc(golNama(m.nama) || m.nama)) + '</b>' +
      '<div class="frm"><label class="w3">' + (baru ? "Produk di harga ini (boleh beberapa, pisahkan koma)" : "Nama di laporan harian") + '<input id="g-nm" value="' + esc(baru ? "" : golNama(m.nama)) + '" placeholder="mis. Risol, Pastel"></label>' +
      '<label class="w15">Ukuran<select id="g-uk">' + pilihUkuran(D, baru ? "Standard" : m.ukuran) + '</select></label><label class="w15">Kresek<select id="g-kr">' + opsi(ukKresek, baru ? 18 : m.kresek) + '</select></label></div>' +
      (baru ? '' : '<p class="hint">Ini cuma nama barisnya di laporan. Mau nambah produk? Jangan di sini, isi di kotak <b>Tambah</b> di halaman mitra.</p>') +
      '<p class="hint" id="g-info">' + infoHarga(D, baru ? "Standard" : m.ukuran) + '</p>' +
      '<label class="sepakat"><input type="checkbox" id="g-sepakat"> Harga setor sudah disepakati dengan ' + esc(o.nama) + '</label>' +
      '<p class="hint">' + (baru ? "Wajib dicentang untuk golongan baru." : "Wajib dicentang kalau ukuran (harga) diganti. Hari-hari sebelumnya tetap pakai harga lama.") + '</p>' +
      '<button type="button" class="pay" id="g-simpan"' + (K.busy ? " disabled" : "") + '>' + (K.busy ? "Menyimpan…" : "Simpan golongan") + '</button>' +
      (baru ? '' : K.hapus ? '<div class="banner">Yakin hapus golongan <b>' + esc(m.nama) + '</b>? Cuma bisa kalau minggu ini belum pernah setor. <div class="acts" style="margin-top:8px"><button type="button" class="hold" id="k-hapus-ya">Ya, hapus</button><button type="button" class="hold" id="k-hapus-tidak">Batal</button></div></div>'
        : '<button type="button" class="hold k-hapus" id="k-hapus">Hapus golongan ini</button>') + '</div>';
  }
  var KI = { teks: null, busy: false };
  // Login Google (owner): email Google mana boleh masuk sebagai akun siapa
  var KG = { akun: null, busy: false, pesan: "", pin: null };
  function kelolaGoogle(isi) {
    KG.busy = true; renderLatar();
    api("kelolaGoogle", isi || {}).then(function (res) {
      KG.busy = false; if (sesiHabis(res)) return;
      if (!res.ok) { KG.pesan = res.pesan || "Gagal."; render(); return; }
      KG.akun = res.akun; KG.pesan = ""; if (isi && isi.email) toast(isi.cabut ? "Email dicabut" : "Email didaftarkan"); render();
    }).catch(function () { KG.busy = false; KG.pesan = "Tidak ada sinyal. Coba lagi."; render(); });
  }
  function viewGoogle() {
    if (!KG.akun && !KG.busy && !KG.pesan) kelolaGoogle();
    var h = '<div class="m"><b>Login Google</b><p class="hint">Email Google yang boleh masuk aplikasi, per akun. Dicabut = langsung keluar dari aplikasi. Masuk aplikasi cuma lewat Google, tanpa PIN. Gmail baru juga harus ditambahkan di Test users Google Cloud.</p>';
    if (KG.pesan) h += '<div class="banner">' + esc(KG.pesan) + '</div>';
    if (KG.pin) h += '<div class="banner">PIN baru ' + esc(KG.pin.nama) + ': <b style="font-size:22px;letter-spacing:3px">' + esc(KG.pin.pin) + '</b><br>Catat sekarang dan kasih langsung ke ' + esc(KG.pin.nama) + '. PIN ini tidak bisa dilihat lagi. <button type="button" class="btn-s" id="kg-pin-ok">Sudah dicatat</button></div>';
    if (!KG.akun) return h + '<p class="hint">' + (KG.busy ? "Memuat…" : "") + '</p></div>';
    var peran = { owner: "Owner", petugas: "Petugas", cabang: "Cabang" };
    KG.akun.forEach(function (a) {
      h += '<div class="kg-r"><span><b>' + esc(a.nama) + '</b> <small class="hint">' + (peran[a.peran] || esc(a.peran)) + '</small></span><span>' +
        (a.email.length ? a.email.map(function (e) { return '<span class="kg-e">' + esc(e) + ' <button type="button" class="btn-s" data-gc="' + esc(e) + '" aria-label="Cabut ' + esc(e) + '">Cabut</button></span>'; }).join("") : '<small class="hint">belum ada email</small>') + '</span></div>';
    });
    h += '<div class="kg-add"><input type="email" id="kg-email" placeholder="nama@gmail.com" autocomplete="off" autocapitalize="off"><select id="kg-akun">' +
      KG.akun.map(function (a) { return '<option value="' + a.id + '">' + esc(a.nama) + '</option>'; }).join("") + '</select>' +
      '<button type="button" class="pay" id="kg-tambah"' + (KG.busy ? " disabled" : "") + '>Daftarkan</button></div></div>';
    return h;
  }
  /* ---------- Kabari mitra (owner): WA satu per satu, pesannya sudah terisi ---------- */
  // Tanda "sudah dikabari" disimpan di HP ini saja: { kode: { n: nomor yang dikabarkan, t: tanggal } }. Nomornya ganti = balik jadi belum.
  // shortcut: tanda per HP, pindahkan ke server kalau yang ngabarin lebih dari satu orang
  var K_KABAR = P_SIMPAN + "kabar", K_KABUKA = P_SIMPAN + "kabarBuka", KB = { f: "belum", tahan: {} };
  function daftarKabar(D) {
    var T = baca(K_KABAR) || {};
    return orangKelola(D).map(function (o) {
      var b = dasarOrang(D, o), no = D.mitra[o.rows[0]].nomor;
      // Nama dari data diri, bukan dari nama harga yang bisa beda (mis. "Cookies"); huruf depannya dibesarkan
      var nm = orangDari(((b.sapaan || "") + " " + b.panggilan).trim() || o.nama).replace(/(^|\s)([a-z])/g, function (x) { return x.toUpperCase(); });
      return { orang: o.nama, nama: nm, nomor: no, kode: b.kode, wa: linkWa(b.wa), hp: b.wa, off: b.status === "Berhenti", t: T[b.kode] };
    }).filter(function (x) { return !x.off && x.nomor != null && x.kode; }).map(function (x) {
      x.sudah = !!x.t && +x.t.n === +x.nomor; x.teks = pesanNomor(x.nama, x.nomor, linkMitra(x.kode)); return x;
    }).sort(function (a, b) { return !a.wa - !b.wa || a.nomor - b.nomor; });
  }
  function kartuKabar(D) {
    var L = daftarKabar(D), n = L.filter(function (x) { return x.sudah; }).length;
    return L.length ? '<div class="m"><div class="mh"><b>Kabari mitra</b><span class="tag' + (n === L.length ? " ok" : "") + '">' + n + ' dari ' + L.length + '</span></div><p class="hint">WA tiap mitra soal nomornya, contoh nota, dan link laporannya. Pesannya sudah terisi.</p><button type="button" class="pay" id="kb-buka">Kabari satu per satu</button></div>' : "";
  }
  function viewKabar(D) {
    var L = daftarKabar(D), sudah = L.filter(function (x) { return x.sudah; }).length, kini = L.filter(function (x) { return (KB.f === "sudah") === x.sudah || KB.tahan[x.kode]; }), c = L.filter(function (x) { return !x.sudah; })[0] || L[0], batas = false;
    var h = '<div class="m kb"><div class="ps-act"><button type="button" class="btn-s" id="kb-balik">‹ Link</button></div><div class="mh"><b class="big">Kabari mitra</b><span class="tag">' + sudah + ' dari ' + L.length + '</span></div>' +
      (/aplikasi-lapak-uji/i.test(location.pathname) ? '<div class="banner">Ini versi uji. Jangan dikirim ke mitra dulu, link di pesannya belum yang asli.</div>' : '') +
      '<p class="hint">Pencet Kirim WA, lalu kirim di WhatsApp. Balik ke sini buat mitra berikutnya.</p>' +
      (c ? '<details class="kb-c"><summary>Lihat isi pesannya</summary><p>' + esc(c.teks) + '</p></details>' : '') +
      '<div class="who-k">' + [["belum", "Belum", L.length - sudah], ["sudah", "Sudah", sudah]].map(function (z) { return '<button type="button" data-kbf="' + z[0] + '" class="' + (KB.f === z[0] ? "on" : "") + '">' + z[1] + ' ' + z[2] + '</button>'; }).join("") + '</div>';
    kini.forEach(function (x) {
      if (!x.wa && !batas) { batas = true; h += '<b class="lbl-k">HP-nya belum ada</b>'; }
      h += '<div class="pr-row"><span><b>' + noTag(x.nomor) + esc(x.nama) + '</b><small class="hint">' + (x.sudah ? "✓ Dikabari " + tglPendek(x.t.t) : x.t ? "Nomornya ganti, dulu " + esc(x.t.n) : x.wa ? esc(x.hp) : "Salin pesannya, atau isi HP-nya") + '</small></span><span class="pr-act">' +
        (x.wa ? '<a class="' + (x.sudah ? "btn-s" : "wa-btn") + '" target="_blank" rel="noopener" data-kbw="' + esc(x.kode) + '" href="' + waTeks(x.wa, x.teks) + '">' + (x.sudah ? "Kirim lagi" : "Kirim WA") + '</a>'
          : '<button type="button" class="' + (x.sudah ? "btn-s" : "wa-btn") + '" data-kbs="' + esc(x.kode) + '">' + (x.sudah ? "Salin lagi" : "Salin pesan") + '</button>' + (x.sudah ? '' : '<button type="button" class="btn-s" data-kbh="' + esc(x.orang) + '">Isi HP</button>')) +
        (x.sudah ? '<button type="button" class="btn-s" data-kbx="' + esc(x.kode) + '">Batal</button>' : '') + '</span></div>';
    });
    return h + (kini.length ? '' : '<p class="hint">' + (KB.f === "sudah" ? "Belum ada yang dikabari." : "Semua sudah dikabari.") + '</p>') + '</div>';
  }
  function ikatKabar(box, D) {
    var el = function (id) { return box.querySelector("#" + id); }, cari = function (k) { return daftarKabar(D).filter(function (x) { return x.kode === k; })[0]; };
    var tandai = function (x, ya) { var T = baca(K_KABAR) || {}; if (ya) T[x.kode] = { n: x.nomor, t: isoOf(new Date()) }; else delete T[x.kode]; KB.tahan[x.kode] = true; tulis(K_KABAR, T); };
    if (el("kb-buka")) el("kb-buka").onclick = function () { K.sub = "kabar"; KB = { f: "belum", tahan: {} }; keAtas(); render(); };
    if (el("kb-balik")) el("kb-balik").onclick = function () { K.sub = "link"; keAtas(); render(); };
    box.querySelectorAll("[data-kbf]").forEach(function (b) { b.onclick = function () { KB = { f: b.dataset.kbf, tahan: {} }; render(); }; });
    // Barisnya tetap di tempat sampai pindah saringan, supaya pencetan berikutnya tidak kena mitra lain. iPhone bisa memuat ulang aplikasi waktu balik dari WA: K_KABUKA membuka layar ini lagi.
    box.querySelectorAll("[data-kbw]").forEach(function (b) { b.onclick = function () { tandai(cari(b.dataset.kbw), true); tulis(K_KABUKA, Date.now()); setTimeout(render, 60); }; });
    box.querySelectorAll("[data-kbs]").forEach(function (b) { b.onclick = function () {
      var x = cari(b.dataset.kbs), gagal = function () { toast("Gagal menyalin. Coba lagi."); };
      if (navigator.clipboard) navigator.clipboard.writeText(x.teks).then(function () { tandai(x, true); toast("Pesan tersalin. Tempel di chat " + x.nama + "."); render(); }, gagal); else gagal();
    }; });
    box.querySelectorAll("[data-kbx]").forEach(function (b) { b.onclick = function () { var x = cari(b.dataset.kbx); if (confirm("Tandai " + x.nama + " belum dikabari?")) { tandai(x, false); render(); } }; });
    box.querySelectorAll("[data-kbh]").forEach(function (b) { b.onclick = function () { K.sub = "mitra"; K.orang = b.dataset.kbh; K.form = "diri"; keAtas(); render(); }; });
  }
  function viewKelola(box) {
    if (!K.data && !K.busy && !K.pesan) { muatKelola(); }
    var h = '<div class="seg3 s4">' + [["mitra", "Mitra"], ["link", "Link"], ["harga", "Harga"], ["lain", "Pack/kresek"]].map(function (x) {
      return '<button type="button" data-ks="' + x[0] + '" class="' + (K.sub === x[0] || K.sub === "kabar" && x[0] === "link" ? "on" : "") + '">' + x[1] + '</button>'; }).join("") + '</div>';
    if (K.pesan) h += '<div class="banner">' + esc(K.pesan) + ' <button type="button" class="btn-s" id="k-ulang">Coba lagi</button></div>';
    if (!K.data) { box.innerHTML = h + (K.pesan ? "" : '<p class="hint">Memuat data…</p>'); ikatKelola(box); return; }
    var D = K.data;
    if (K.link) h += '<div class="m done"><b>Link laporan mitra baru</b><p class="hint" style="word-break:break-all">' + esc(K.link) + '</p><button type="button" class="pay" id="k-salin">Salin link</button></div>';
    if (K.sub === "mitra") h += viewMitraOrang(D);
    if (K.sub === "kabar" && S.sesi.peran === "owner") h += viewKabar(D);
    if (K.sub === "link") {
      // Kumpulan link: aplikasi petugas + laporan semua mitra (satu kode bisa beberapa produk)
      var app = linkMitra("x").replace(/mitra\.html\?k=x$/, ""), grup = {}, urut = [], ql = (K.ql || "").toLowerCase();
      // Orang yang sama (nama depan sama) digabung walau kodenya terlanjur beda; link mana pun menampilkan semua produknya
      var kodeOrang = {};
      D.mitra.forEach(function (m) { if (!m.kode) return; var o = orangDari(m.nama), kd = kodeOrang[o] || m.kode; kodeOrang[o] = kd; if (!grup[kd]) { grup[kd] = []; urut.push(kd); } grup[kd].push(m); });
      var tanpa = D.mitra.filter(function (m) { return !m.kode; });
      if (S.sesi.peran === "owner") h += kartuKabar(D);
      if (S.sesi.peran === "owner") h += '<a class="m" href="semua-link.html" target="_blank" rel="noopener" style="text-decoration:none;color:inherit"><b>Semua link (khusus owner) ›</b><p class="hint">Brand book, logo, simulasi cabang, contoh form pesanan, panduan, catatan ide: semua di satu halaman.</p></a>';
      if (S.sesi.peran === "owner") h += viewGoogle();
      h += '<div class="m"><b>Aplikasi petugas</b><p class="hint" style="word-break:break-all">' + esc(app) + '</p><div class="ps-act"><button type="button" class="btn-s" data-sl="' + esc(app) + '">Salin</button></div>' +
        '<p class="hint">Buka di HP petugas, lalu Tambah ke Layar Utama. Masuk dengan Google, akunnya didaftarkan dulu di Login Google.</p></div>' +
        '<div class="m"><div class="mh"><b>Link laporan mitra</b><span class="tag">' + urut.length + ' link</span></div>' +
        '<input type="search" id="k-ql" placeholder="Cari nama, nomor, atau produk…" value="' + esc(K.ql || "") + '">' +
        '<p class="hint">Link ini rahasia, kirim ke mitranya masing-masing. Jangan dibagikan di grup.</p>';
      urut.forEach(function (kd) {
        var L = grup[kd], nm = L[0].nama.replace(/\s*\(.*\)\s*$/, ""), m = L[0], u = linkMitra(kd);
        if (ql && L.every(function (x) { return !cocokMitra(x.nama, x.nomor, ql) && !cocokMitra(nm, x.nomor, ql, true); })) return;
        // Nama dan kode bisa dipencet: buka laporan mitra di tab baru, aplikasi tetap terbuka
        h += '<div class="pr-row"><a class="pr-link" href="' + esc(u) + '" target="_blank" rel="noopener"><b>' + noTag(m.nomor) + esc(nm) + '</b>' + ketemu(nm, ql, true) + '<small class="hint">' + (L.length > 1 ? L.map(function (x) { return esc((x.nama.match(/\(([^)]*)\)\s*$/) || [0, x.nama])[1]); }).join(", ") + " · " : "") + esc(kd) + ' · <span class="buka">Buka laporan ›</span></small></a><span class="pr-act"><button type="button" class="wa-btn" data-sp="' + encodeURIComponent(pesanLink(nm, u)) + '">Salin pesan</button></span></div>';
      });
      if (tanpa.length) h += '<p class="hint">Belum punya link laporan: ' + tanpa.map(function (m) { return esc(m.nama); }).join(", ") + '.</p>';
      h += '</div>';
    } else if (K.sub === "harga") {
      h += '<div class="m"><b>Harga setor per ukuran</b><p class="hint">Setor = dibayar ke mitra per pcs laku. Jual = harga di lapak.</p><table class="ktab"><thead><tr><th>Ukuran</th><th>Setor</th><th>Jual</th><th>Lapak</th></tr></thead><tbody>' +
        D.harga.concat([["", "", ""]]).map(function (z, i) { return '<tr><td><input data-h="' + i + '" data-k="0" value="' + esc(z[0]) + '" placeholder="Ukuran baru"></td><td><input inputmode="numeric" data-h="' + i + '" data-k="1" value="' + z[1] + '"></td><td><input inputmode="numeric" data-h="' + i + '" data-k="2" value="' + z[2] + '"></td><td class="hint">' + (z[0] ? (z[2] - z[1]).toLocaleString("id-ID") : "") + '</td></tr>'; }).join("") +
        '</tbody></table><div class="banner">Berlaku <b>mulai hari ini</b> untuk <b>semua mitra</b> di ukuran itu. Penjualan hari sebelumnya dikunci di harga lama.</div><label class="sepakat"><input type="checkbox" id="k-hsep"> Perubahan harga sudah disepakati dengan mitra-mitranya</label><button type="button" class="pay" id="k-sh"' + (K.busy ? " disabled" : "") + '>' + (K.busy ? "Menyimpan…" : "Simpan harga") + '</button></div>';
      if (S.sesi.peran === "owner") {
        if (KI.teks == null && !KI.busy) { KI.busy = true; api("formInfo").then(function (res) { KI.busy = false; KI.teks = res.infoBayar || ""; render(); }).catch(function () { KI.busy = false; }); }
        h += '<div class="m"><b>Info pembayaran untuk pembeli</b><p class="hint">Dipakai di pesan konfirmasi pesanan dan form pesanan pembeli. Tidak tersimpan di kode.</p>' +
          '<textarea id="ki-teks" rows="3" placeholder="mis. Pembayaran bisa transfer atau QRIS. Transfer ke BCA … a.n. …">' + esc(KI.teks || "") + '</textarea>' +
          '<button type="button" class="pay" id="ki-simpan"' + (KI.teks == null ? " disabled" : "") + '>Simpan info pembayaran</button></div>';
      }
    } else if (K.sub === "lain") {
      h += '<div class="m"><b>Harga packaging</b><table class="ktab"><thead><tr><th>Barang</th><th>Modal</th><th>Jual</th><th>Batas</th></tr></thead><tbody>' +
        D.pkg.concat([["", "", "", ""]]).map(function (z, i) { return '<tr><td>' + (z[0] ? esc(z[0]) : '<input data-p="' + i + '" data-k="0" placeholder="Barang baru">') + '</td><td><input inputmode="numeric" data-p="' + i + '" data-k="1" value="' + z[1] + '"></td><td><input inputmode="numeric" data-p="' + i + '" data-k="2" value="' + z[2] + '"></td><td><input inputmode="numeric" data-p="' + i + '" data-k="3" value="' + z[3] + '"></td></tr>'; }).join("") +
        '</tbody></table><div class="banner">Harga baru untuk catatan mulai sekarang. Catatan yang sudah ada tetap pakai harga lama.</div><button type="button" class="pay" id="k-sp2"' + (K.busy ? " disabled" : "") + '>Simpan packaging</button></div>' +
        '<div class="m"><b>Harga kresek per lembar</b><table class="ktab"><thead><tr><th>Ukuran</th><th>Harga</th></tr></thead><tbody>' +
        D.kresek.concat([["", ""]]).map(function (z, i) { return '<tr><td><input inputmode="numeric" data-r="' + i + '" data-k="0" value="' + z[0] + '" placeholder="Ukuran baru"></td><td><input inputmode="numeric" data-r="' + i + '" data-k="1" value="' + z[1] + '"></td></tr>'; }).join("") +
        '</tbody></table><div class="banner">Ukuran kresek tiap mitra diatur di menu Mitra. Berlaku untuk hitungan Jumat ini.</div><button type="button" class="pay" id="k-sk"' + (K.busy ? " disabled" : "") + '>Simpan kresek</button></div>';
    }
    h += '<p class="hint" style="text-align:center">Versi aplikasi: ' + VERSI_APP + ' · versi server: ' + esc(S.data.server || "lama (belum diperbarui)") + '</p>';
    box.innerHTML = h; ikatKelola(box);
  }
  function ikatKelola(box) {
    var D = K.data, el = function (id) { return box.querySelector("#" + id); }, val = function (id) { var e = el(id); return e ? e.value : ""; };
    box.querySelectorAll("[data-ks]").forEach(function (b) { b.onclick = function () { K.sub = b.dataset.ks; K.form = null; K.orang = null; K.link = ""; render(); }; });
    if (D) ikatKabar(box, D);
    if (el("k-ulang")) el("k-ulang").onclick = muatKelola;
    if (el("kg-tambah")) el("kg-tambah").onclick = function () {
      var em = val("kg-email").trim().toLowerCase(), id = +val("kg-akun"), nm = ((KG.akun || []).filter(function (x) { return x.id === id; })[0] || {}).nama;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { toast("Tulis email Google yang benar."); return; }
      if (!nm) { toast("Pilih akunnya."); return; }
      if (confirm(em + " boleh masuk aplikasi sebagai " + nm + "?")) kelolaGoogle({ email: em, petugas: id });
    };
    if (el("kg-pin-ok")) el("kg-pin-ok").onclick = function () { KG.pin = null; render(); };
    box.querySelectorAll("[data-pinbaru]").forEach(function (b) { b.onclick = function () {
      var id = +b.dataset.pinbaru, nm = ((KG.akun || []).filter(function (x) { return x.id === id; })[0] || {}).nama || "petugas ini";
      if (!confirm("Buat PIN baru untuk " + nm + "? PIN lama langsung tidak bisa dipakai, dan " + nm + " keluar dari aplikasi.")) return;
      KG.busy = true; renderLatar();
      api("kelolaPinPetugas", { petugas: id }).then(function (res) {
        KG.busy = false; if (sesiHabis(res)) return;
        if (!res.ok) { toast(res.pesan || "Gagal."); render(); return; }
        KG.pin = { nama: res.nama, pin: res.pin }; render();
      }).catch(function () { KG.busy = false; toast("Tidak ada sinyal. Coba lagi."); render(); });
    }; });
    box.querySelectorAll("[data-gc]").forEach(function (b) { b.onclick = function () {
      if (confirm("Cabut " + b.dataset.gc + "? Kalau sedang masuk, langsung keluar.")) kelolaGoogle({ email: b.dataset.gc, cabut: true }); }; });
    if (el("k-salin")) el("k-salin").onclick = function () { var t = K.link; if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { toast("Link tersalin"); }, function () { toast(t); }); else toast(t); };
    if (el("k-q")) el("k-q").oninput = function () { K.q = this.value; var p = this.selectionStart; render(); var n = document.getElementById("k-q"); if (n) { n.focus(); n.setSelectionRange(p, p); } };
    // Mitra per orang
    var Okel = K.orang ? orangKelola(D || { mitra: [] }).filter(function (x) { return x.nama === K.orang; })[0] : null;
    box.querySelectorAll("[data-fm]").forEach(function (b) { b.onclick = function () { K.fm = b.dataset.fm; render(); }; });
    box.querySelectorAll("[data-ko]").forEach(function (b) { b.onclick = function () { K.orang = b.dataset.ko; K.form = null; K.link = ""; keAtas(); render(); }; });
    if (el("k-baru")) el("k-baru").onclick = function () { K.form = "baru"; K.link = ""; render(); };
    if (el("k-kembali")) el("k-kembali").onclick = function () { if (K.form === "baru") K.form = null; else K.orang = null; K.hapus = false; render(); };
    if (el("k-batal")) el("k-batal").onclick = function () { K.form = null; K.hapus = false; render(); };
    if (el("k-diri")) el("k-diri").onclick = function () { K.form = "diri"; render(); };
    if (el("k-nomor")) el("k-nomor").onclick = function () {
      var b = el("k-nomor"), baru = prompt("Nomor nota untuk " + b.dataset.on + " (sekarang " + (b.dataset.no || "belum ada") + "):", b.dataset.no || "");
      if (baru == null || !String(baru).trim()) return;
      api("kelolaNomor", { nama: b.dataset.gn, nomor: String(baru).trim() }).then(function (res) {
        if (sesiHabis(res)) return;
        if (!res.ok) { alert(res.pesan || "Gagal."); return; }
        toast("Nomor " + b.dataset.on + " sekarang " + res.nomor); muatKelola(); muatHari();
      }).catch(function () { toast("Tidak ada sinyal. Coba lagi."); });
    };
    if (el("k-gbaru")) el("k-gbaru").onclick = function () { K.form = { g: "baru" }; K.hapus = false; render(); };
    box.querySelectorAll("[data-kpu]").forEach(function (b) { b.onchange = function () {
      var m = D.mitra[+b.dataset.kpu], nm = golNama(m.nama) || m.nama;
      kirimKelola("kelolaKresekPusat", { nama: m.nama, pusat: b.checked }, b.checked ? "Kresek " + nm + " ditanggung pusat" : "Kresek " + nm + " dipotong lagi tiap Jumat");
    }; });
    box.querySelectorAll("[data-kg]").forEach(function (b) { b.onclick = function () { K.form = { g: +b.dataset.kg }; K.hapus = false; render(); }; });
    if (Okel) ikatTambah(box, Okel.nama);
    var ukLama = el("g-uk") && el("g-uk").value;
    if (el("g-uk")) el("g-uk").onchange = function () { el("g-info").innerHTML = infoHarga(D, this.value); };
    if (el("k-uk") && el("k-hg")) el("k-uk").onchange = function () { el("k-hg").innerHTML = infoHarga(D, val("k-uk")); };
    if (el("g-simpan")) el("g-simpan").onclick = function () {
      var g = K.form.g, baru = g === "baru", m0 = baru ? null : D.mitra[g], b = dasarOrang(D, Okel), gn = val("g-nm").trim(), uk = val("g-uk");
      if ((baru || uk !== m0.ukuran) && !el("g-sepakat").checked) { toast("Centang dulu: harga sudah disepakati dengan mitra."); return; }
      if (!gn && baru) { toast("Isi nama produknya dulu."); return; }
      if (baru) {
        var punya = Okel.rows.map(function (i) { return D.mitra[i].nama; }), mirip = namaMirip(gn, punya.map(function (n) { return golNama(n) || n; }));
        if (mirip.length && !confirm(Okel.nama + " sudah punya \"" + mirip.join("\", \"") + "\".\n\nKalau \"" + gn + "\" jajanan yang sama, JANGAN tambah golongan (nanti dobel di laporan). Isi saja di baris yang sudah ada.\n\nTetap tambah golongan baru?")) return;
      }
      var m = { lama: baru ? "" : m0.nama, sapaan: b.sapaan, panggilan: b.panggilan, produk: gn, ukuran: uk, kresek: +val("g-kr"), cara: b.cara, status: b.status, wa: b.wa, bank: b.bank, rek: b.rek, an: b.an };
      kirimKelola("kelolaMitra", { m: m }, baru ? "Golongan " + gn + " ditambahkan" : "Golongan disimpan", function () { K.form = null; });
    };
    if (el("d-simpan")) el("d-simpan").onclick = function () {
      var sp = val("d-sp"), pg = val("d-pg").trim(); if (!sp && !pg) { toast("Isi nama panggilan dulu."); return; }
      var list = Okel.rows.map(function (i) { var m = D.mitra[i]; return { lama: m.nama, sapaan: sp, panggilan: pg, produk: golNama(m.nama), ukuran: m.ukuran, kresek: m.kresek, cara: val("d-cb"), status: val("d-st"), wa: val("d-wa").trim(), bank: val("d-bk").trim(), rek: val("d-rk").trim(), an: val("d-an").trim() }; });
      var namaBaru = namaSusun(sp, pg, "");
      kirimKelola("kelolaMitraBanyak", { list: list }, "Data diri " + namaBaru + " disimpan", function () { K.form = null; K.orang = namaBaru; });
    };
    if (el("k-hapus")) el("k-hapus").onclick = function () { K.hapus = true; render(); };
    if (el("k-hapus-tidak")) el("k-hapus-tidak").onclick = function () { K.hapus = false; render(); };
    if (el("k-hapus-ya")) el("k-hapus-ya").onclick = function () {
      var n = D.mitra[K.form.g].nama, sisa = Okel.rows.length - 1;
      kirimKelola("kelolaHapus", { nama: n }, n + " dihapus", function () { K.form = null; K.hapus = false; if (!sisa) K.orang = null; });
    };
    // Salin pesan lengkap (untuk ditempel di WhatsApp biasa kalau tombol WA malah membuka WA Business)
    box.querySelectorAll("[data-sp]").forEach(function (b) { b.onclick = function () { var t = decodeURIComponent(b.dataset.sp); if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { toast("Pesan + link tersalin. Tempel di chat WA mitranya."); }, function () { toast("Gagal menyalin. Pakai tombol Salin link."); }); else toast("Gagal menyalin. Pakai tombol Salin link."); }; });
    box.querySelectorAll("[data-sl]").forEach(function (b) { b.onclick = function () { var t = b.dataset.sl; if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { toast("Link tersalin"); }, function () { toast(t); }); else toast(t); }; });
    if (el("k-ql")) el("k-ql").oninput = function () { K.ql = this.value; var p = this.selectionStart; render(); var n = document.getElementById("k-ql"); if (n) { n.focus(); n.setSelectionRange(p, p); } };
    ["k-sp", "k-pg", "k-pr"].forEach(function (id) { if (el(id)) el(id).oninput = function () { el("k-nm").textContent = namaSusun(val("k-sp"), val("k-pg"), val("k-pr")) || "–"; }; });
    if (el("k-simpan")) el("k-simpan").onclick = function () {
      var m = { lama: "", sapaan: val("k-sp"), panggilan: val("k-pg").trim(), produk: val("k-pr").trim(), ukuran: val("k-uk"), kresek: +val("k-kr"),
        cara: val("k-cb"), status: val("k-st"), wa: val("k-wa").trim(), bank: val("k-bk").trim(), rek: val("k-rk").trim(), an: val("k-an").trim() };
      if (!namaSusun(m.sapaan, m.panggilan, m.produk)) { toast("Isi nama panggilan atau produk dulu."); return; }
      if (!el("k-sepakat").checked) { toast("Centang dulu: harga setor sudah disepakati dengan mitra."); return; }
      var mirip2 = namaMirip(namaSusun(m.sapaan, m.panggilan, m.produk), D.mitra.map(function (x) { return x.nama; }));
      if (mirip2.length && !confirm("Sudah ada mitra dengan nama mirip: " + mirip2.slice(0, 5).join(", ") + ".\n\nKalau orangnya sama, JANGAN tambah mitra baru (nanti dobel). Buka mitra itu di daftar, lalu tambah golongan di sana.\n\nTetap tambah sebagai mitra baru?")) return;
      kirimKelola("kelolaMitra", { m: m }, "Mitra baru ditambahkan", function (res) { K.form = null; K.orang = namaSusun(m.sapaan, m.panggilan, ""); if (res.link) K.link = res.link; });
    };
    var tabel = function (attr, n) { var rows = []; box.querySelectorAll("[" + attr + "]").forEach(function (i) { var r = +i.getAttribute(attr); rows[r] = rows[r] || []; rows[r][+i.dataset.k] = i.dataset.k === "0" ? i.value.trim() : +i.value.replace(/\D/g, ""); }); return rows.filter(Boolean); };
    if (el("ki-simpan")) el("ki-simpan").onclick = function () {
      var t = el("ki-teks").value.trim(); KI.teks = t; if (PS.data) PS.data.infoBayar = t;
      api("pesananSet", { op: "infoBayar", teks: t }).then(function (res) { if (sesiHabis(res)) return; toast(res.ok ? "Info pembayaran disimpan" : res.pesan); }).catch(function () { toast("Tidak ada sinyal. Coba lagi."); });
    };
    if (el("k-sh")) el("k-sh").onclick = function () { if (!el("k-hsep").checked) { toast("Centang dulu: perubahan harga sudah disepakati."); return; } kirimKelola("kelolaHarga", { rows: tabel("data-h").filter(function (z) { return z[0]; }) }, "Harga setor berlaku mulai hari ini"); };
    if (el("k-sp2")) el("k-sp2").onclick = function () {
      var rows = tabel("data-p").map(function (z, i) { return [D.pkg[i] ? D.pkg[i][0] : z[0], z[1], z[2], z[3]]; }).filter(function (z) { return z[0]; });
      kirimKelola("kelolaPkg", { rows: rows }, "Harga packaging disimpan");
    };
    if (el("k-sk")) el("k-sk").onclick = function () { kirimKelola("kelolaKresek", { rows: tabel("data-r").filter(function (z) { return z[0] && z[1]; }) }, "Harga kresek disimpan"); };
  }
  function ikatAtas() {
    ikatTanyaKresek();
    document.getElementById("keluar").onclick = function () {
      if (S.antre.length) { toast("Masih ada " + S.antre.length + " data belum terkirim. Tunggu sinyal dulu sebelum keluar."); return; }
      S.sesi = null; S.data = null; LP.data = null; tulis(K_SESI, null); tulis(K_HARI, null); tulis("lapak-laporan", null);
      try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf(P_SIMPAN + "c.") === 0) localStorage.removeItem(k); }); } catch (e) {}
      KS.data = PS.data = PR.data = K.data = T.data = A.data = null; KM = {}; if (window.LapakCabang) LapakCabang.reset(); render();
    };
    document.getElementById("muat").onclick = function () { if (S.antre.length) kirim(); else muatHari(); if (S.tab === "buku") setTimeout(muatBuku, S.antre.length ? 1500 : 0); };
    var hr = document.getElementById("hari-ini"); if (hr) hr.onclick = popTugas;
    var t = document.getElementById("tgl");
    if (t) t.onchange = function () {
      if (S.antre.length) { toast("Tunggu data terkirim dulu sebelum ganti tanggal."); t.value = S.data.tanggal; return; }
      S.tanggal = t.value; S.data = null; S.saring = null; render(); muatHari();
    };
  }
  // Urutan dihitung sekali waktu tab dibuka/dimuat ulang (bukan tiap ketik), supaya kartu tidak loncat saat diisi
  function urutan(L, nilai) {
    var key = S.tab + "|" + S.data.tanggal;
    if (!S.urut || S.urut.key !== key) { var m = {}; L.forEach(function (x, i) { m[x.row] = nilai(x) * 1000 + i; }); S.urut = { key: key, m: m }; }
    var m2 = S.urut.m; return L.slice().sort(function (a, b) { return (m2[a.row] == null ? 9e9 : m2[a.row]) - (m2[b.row] == null ? 9e9 : m2[b.row]); });
  }
  // Sudah sampai mana satu mitra di layar Sisa: 0 = belum isi sisa, 1 = belum dibayar tunai, 2 = beres (atau transfer)
  function tahapSisa(x) { return (x.kirim && x.sisa == null) || !cabSisaLengkap(x) ? 0 : x.tipe === "cash" && !x.status && hitung(x).bayar !== 0 ? 1 : 2; }
  // Tombol saring di Masuk dan Sisa. Isi daftarnya dikunci waktu tombolnya dipencet, supaya kartu tidak hilang saat sedang diisi.
  function tombolSaring(e, L, pilihan) {
    var f = S.saring ? S.saring.f : "", satu = pilihan.length === 1;   // satu pilihan: pencet = nyala, pencet lagi = mati
    e.innerHTML = (satu ? [] : [["", "Semua", L.length]]).concat(pilihan).map(function (z) { return '<button type="button" data-sf="' + z[0] + '" aria-pressed="' + (f === z[0]) + '" class="' + (f === z[0] ? "on" : "") + '">' + z[1] + ' <span class="rk-n ' + (z[4] && z[2] ? z[4] : "") + '">' + z[2] + '</span></button>'; }).join("");
    e.querySelectorAll("[data-sf]").forEach(function (b) { b.onclick = function () {
      var z = satu && f ? null : pilihan.filter(function (p) { return p[0] === b.dataset.sf; })[0], grup = {}, rows = {};
      if (z) { L.filter(z[3]).forEach(function (x) { grup[x.grup || x.nama] = 1; }); L.forEach(function (x) { if (grup[x.grup || x.nama]) rows[x.row] = 1; }); }   // satu mitra beberapa produk ikut semua, supaya totalnya utuh
      S.saring = z ? { f: z[0], rows: rows } : null; S.urut = null; daftar();
    }; });
  }
  function daftar() {
    var l = document.getElementById("list"), q = S.q.trim().toLowerCase(), D = S.data;
    l.innerHTML = ""; l.classList.add("satu"); l.classList.remove("satu-m");
    var cari = function (x) { return q ? cocokMitra(x.nama, x.nomor, q) : !S.saring || S.saring.rows[x.row]; };   // mencari selalu ke semua mitra
    if (S.tab === "pagi") {
      var setor = D.mitra.filter(function (x) { return x.kirim; }).length, pcs = D.mitra.reduce(function (a, x) { return a + (x.kirim || 0); }, 0), pcsCab = D.mitra.reduce(function (a, x) { return a + cabBawa(x); }, 0);
      var belumSetor = function (x) { return !x.kirim && !cabBawa(x) && x.kemarin; };   // kemarin setor, hari ini belum
      ringkas(pcs.toLocaleString("id-ID") + ' <em>pcs</em>', "masuk hari ini" + (pcsCab ? " + cabang " + pcsCab : ""), [[setor, "mitra setor"]]);
      var sudahSetor = function (x) { return !!x.kirim; };
      tombolSaring(document.getElementById("saring"), D.mitra, [["belum", "Belum datang", D.mitra.filter(belumSetor).length, belumSetor, "wt"], ["sudah", "Sudah", setor, sudahSetor, "ok"]]);
      // Yang kemarin setor di atas (kemungkinan besar setor lagi hari ini)
      // Mitra yang 7 hari terakhir tidak pernah setor disembunyikan di bawah tombol, supaya daftar pendek.
      // Kalau dicari namanya, tetap muncul.
      var jarang = function (x) { return !x.kirim && !x.kemarin && x.seminggu === 0; };
      var semua = urutan(D.mitra, function (x) { return x.kemarin ? 0 : 1; }).filter(cari);
      var sembunyi = q || S.semuaMitra || S.saring ? [] : semua.filter(jarang);
      semua.forEach(function (x) { if (sembunyi.indexOf(x) < 0) l.appendChild(rowPagi(x)); });
      if (sembunyi.length || S.semuaMitra && !q && !S.saring) {
        var bt = document.createElement("button"); bt.type = "button"; bt.className = "btn-s semua-mitra";
        bt.textContent = S.semuaMitra ? "Sembunyikan mitra yang jarang setor" : "Tampilkan " + sembunyi.length + " mitra lain (seminggu ini belum setor)";
        bt.onclick = function () { S.semuaMitra = !S.semuaMitra; daftar(); };
        l.appendChild(bt);
      }
    } else {
      muatPsnSisa();
      var aktif = D.mitra.filter(function (x) { return x.kirim || x.saldo || cabBawa(x) > 0; });
      var isi = aktif.filter(function (x) { return (!x.kirim || x.sisa != null) && cabSisaLengkap(x); }).length;
      var belumIsi = function (x) { return tahapSisa(x) === 0; }, belumBayar = function (x) { return tahapSisa(x) === 1 && statusRekap(x)[0] !== "ok"; }, beres = function (x) { return tahapSisa(x) === 2 && statusRekap(x)[0] === "ok"; };
      var tunai = tunaiBelum().rp;
      ringkas(rp(tunai), "tunai belum dibayar", [[isi + "/" + aktif.length, "sisa terisi"]], Math.round(isi / Math.max(1, aktif.length) * 100));
      if (Object.keys(GERAK.kartu).length) angkaGerak(document.getElementById("rg-b"), GERAK.tunai, tunai);   // hanya setelah ada yang dibayar, bukan tiap ketik sisa
      GERAK.tunai = tunai;
      tombolSaring(document.getElementById("saring"), aktif, [["isi", "Belum isi", aktif.filter(belumIsi).length, belumIsi, "bad"], ["bayar", "Bayar tunai", aktif.filter(belumBayar).length, belumBayar, "wt"], ["beres", "Beres", aktif.filter(beres).length, beres, "ok"]]);
      // Produk satu mitra (beda harga) dijejerkan, lalu ditutup kotak total gabungan
      // Belum isi sisa paling atas, lalu belum dibayar, yang beres di bawah
      var tampil = urutan(aktif, tahapSisa).filter(cari), urut = [], sudah = {};
      tampil.forEach(function (x) { var g = x.grup || x.nama; if (sudah[g]) return; sudah[g] = 1; tampil.forEach(function (y) { if ((y.grup || y.nama) === g) urut.push(y); }); });
      urut.forEach(function (x, i) {
        var g = x.grup || x.nama, akhir = !urut[i + 1] || (urut[i + 1].grup || urut[i + 1].nama) !== g;
        var anggota = urut.filter(function (y) { return (y.grup || y.nama) === g; });
        l.appendChild(rowSisa(x, anggota.length === 1));
        if (akhir && anggota.length > 1) l.appendChild(rowGrup(anggota));
      });
      GERAK.kartu = {};
      // Yang ketemu cuma satu mitra: kartunya dibesarkan, dan setelah beres tinggal pencet "Mitra berikutnya"
      var satu = !!q && urut.length > 0 && urut.every(function (x) { return orangDari(x.nama) === orangDari(urut[0].nama); });
      l.classList.toggle("satu-m", satu);
      ["saring", "tf", "lm"].forEach(function (id) { var e = document.getElementById(id); if (e) e.style.display = satu ? "none" : ""; });
      if (satu) {
        var nx = document.createElement("button"), siap = !urut.some(belumIsi) && !urut.some(belumBayar);
        nx.type = "button"; nx.className = siap ? "pay" : "hold"; nx.id = "m-lanjut"; nx.textContent = siap ? "Mitra berikutnya" : "Cari mitra lain"; nx.onclick = cariLagi; l.appendChild(nx);
      }
    }
    // Dicari namanya tapi hari ini nggak setor: tunjukkan setoran hari lalunya
    if (q && S.tab === "sisa") mitraLama().filter(function (x) { return cari(x) && aktif.indexOf(x) < 0; }).forEach(function (x) {
      var b = document.createElement("button"); b.type = "button"; b.className = "btn-s semua-mitra"; b.dataset.lama = x.row; b.textContent = x.nama + " · hari lalu belum dibayar " + rp(x.lama) + " ›"; l.appendChild(b); ikatLama(l);
    });
    if (!l.children.length) l.innerHTML = '<p class="hint">' + (q ? "Tidak ada mitra dengan nama itu." : S.saring ? "Tidak ada, sudah beres semua ✓" : "Belum ada mitra yang setor hari ini.") + '</p>';
  }

  // Kartu muncul berurutan hanya waktu pindah tab atau baru masuk (bukan tiap ketik angka)
  var animT;
  function animasi() { var a = document.getElementById("app"); a.classList.add("anim"); clearTimeout(animT); animT = setTimeout(function () { a.classList.remove("anim"); }, 250); }
  // Layar digambar ulang tiap ada data baru, jadi yang boleh bergerak hanya yang ditandai di sini. Tanpa tanda, semua kartu ikut berkedip.
  var GERAK = { kartu: {}, lebar: {}, tunai: null, omset: null };   // kartu: { row: "baru" (dibayar/ditahan) | "tolak" (angka ditolak) }
  function lebarGerak(k, w) { var d = GERAK.lebar[k]; GERAK.lebar[k] = w; return "width:" + w + "%" + (d != null && d !== w ? ";--dari:" + d + "%;animation:isi .3s var(--ease)" : ""); }
  // Rupiah bergulir sebentar dari angka lama ke angka baru. Isi akhirnya sudah tertulis sebelum bergerak.
  function angkaGerak(e, dari, ke) {
    if (!e || dari == null || dari === ke || !window.requestAnimationFrame || !window.matchMedia || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var t0 = null;
    requestAnimationFrame(function maju(t) {
      if (t0 == null) t0 = t;
      var p = Math.min(1, (t - t0) / 350);
      e.textContent = rp(p < 1 ? Math.round((dari + (ke - dari) * (1 - Math.pow(1 - p, 3))) / 500) * 500 : ke);
      if (p < 1 && e.isConnected) requestAnimationFrame(maju);
    });
  }
  document.addEventListener("touchstart", function () {}, { passive: true });   // tanpa ini Safari iPhone tidak menjalankan :active (tombol ambles waktu ditekan)
  // Layar digambar ulang dari data. Kalau petugas sedang mengetik di sebuah kotak, gambar ulang dari latar (data tersimpan,
  // data baru dari server) ditunda sampai selesai mengetik, supaya angka yang sedang diketik tidak hilang dan keyboard tidak menutup.
  function sedangKetik() {
    var e = document.activeElement, a = document.getElementById("app");
    return !!(e && a && a.contains(e) && (e.tagName === "TEXTAREA" || e.tagName === "SELECT" || e.tagName === "INPUT" && !/^(checkbox|radio|button|submit)$/i.test(e.type)));
  }
  // alat untuk cabang.js (menu Cabang & akun cabang)
  function alat() {
    return { api: api, daftarCabang: daftarCabang, statusCabang: statusCabang, titikCabang: titikCabang, esc: esc, rp: rp, toast: toast, render: render, renderLatar: renderLatar, sesiHabis: sesiHabis, S: S, versi: VERSI_NO,
      salin: salinTeks,
      // buka tanggal lain (dipakai Laporan cabang › ketuk satu hari)
      bukaTanggal: function (t) { if (S.antre.length) { toast("Tunggu data terkirim dulu sebelum ganti tanggal."); return false; } S.tanggal = t; S.data = null; render(); muatHari(); return true; },
      keluar: function () { S.sesi = null; S.data = null; tulis(K_SESI, null); tulis(K_HARI, null); if (window.LapakCabang) LapakCabang.reset(); render(); } };
  }
  function renderLatar() { if (sedangKetik() || S.pindah) { S.tunda = true; return; } render(); }
  document.addEventListener("focusout", function () {
    // jeda sebentar: kalau jarinya pindah ke kotak lain, tetap ditunda; kalau memencet tombol, tombolnya sempat terpencet dulu
    setTimeout(function () { if (S.tunda && !sedangKetik()) render(); }, 300);
    // iPhone: setelah keyboard turun, menu bawah kadang tertinggal di tengah layar; geser 0 px supaya Safari menghitung ulang
    setTimeout(function () { if (!sedangKetik()) { if (hpCangkang()) window.scrollTo(0, 0); else window.scrollTo(window.pageXOffset || 0, window.pageYOffset || 0); } }, 120);
  });
  // Layar HP (< 1024 px): halaman tidak digulir, hanya kotak isi (.wrap) yang digulir, dan menu bawah ditaruh di bawah
  // kotak itu sebagai bagian biasa dari halaman. Bilah browser iPhone jadi tidak muncul-hilang, dan tidak ada yang
  // "menempel" ke layar yang bisa tergeser setelah keyboard ditutup.
  function hpCangkang() { return !window.matchMedia || window.matchMedia("(max-width:1023px)").matches; }
  function keAtas() { var w = document.querySelector(".wrap"); if (w) w.scrollTop = 0; window.scrollTo(0, 0); }
  function aturMenuBawah() {
    var b = document.body; if (!b || !b.children) return;
    for (var i = b.children.length - 1; i >= 0; i--) { var c = b.children[i]; if (c.classList && c.classList.contains("bnav")) b.removeChild ? b.removeChild(c) : c.remove(); }
    var nb = document.querySelector("#app .bnav");
    if (nb && hpCangkang()) b.appendChild(nb);
  }
  if (window.matchMedia) { var mqHp = window.matchMedia("(max-width:1023px)"); if (mqHp.addListener) mqHp.addListener(function () { render(); }); }
  function render() {
    S.tunda = false;
    var a = document.getElementById("app");
    if (!window.API_URL && !S.sesi) { a.innerHTML = '<div class="pin"><h1>Lapak Pasir Koja</h1><p class="hint">Aplikasi belum disambungkan ke server. Isi alamat server di config.js.</p></div>'; return; }
    if (!S.sesi) viewPin(a); else if (S.sesi.peran === "cabang") { if (window.LapakCabang) LapakCabang.saya(a, alat()); else a.innerHTML = '<p class="hint">Menu cabang gagal dimuat. Tutup lalu buka lagi aplikasinya.</p>'; } else viewApp(a);
    if (S.versiBaru && !document.getElementById("versi-baru")) a.insertAdjacentHTML("afterbegin", bannerVersi());
    ikatVersi();
    var pp = document.getElementById("tugasPop"); if (pp) isiPop(pp);
    aturMenuBawah();
    tulisanBesar();
  }
  // Tulisan, tombol, dan kotak angka lebih besar khusus akun Rama (permintaan owner). Akun lain di HP yang sama tetap ukuran biasa.
  function tulisanBesar() { document.body.className = S.sesi && S.sesi.nama === "Rama" ? "besar" : ""; }

  // Versi baru: begitu HP selesai mengunduh versi baru, muncul tulisan "Ada versi baru"; diketuk = muat ulang.
  // Dicek juga tiap aplikasi dibuka lagi dari latar (iPhone sering cuma melanjutkan aplikasi, tidak membuka ulang).
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").then(function (reg) {
    var adaLama = !!navigator.serviceWorker.controller;
    reg.addEventListener("updatefound", function () {
      var w = reg.installing; if (!w) return;
      w.addEventListener("statechange", function () { if ((w.state === "installed" || w.state === "activated") && adaLama && !S.versiBaru) { S.versiBaru = true; renderLatar(); } });
    });
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") reg.update().catch(function () {}); });
  }).catch(function () {});
  function bannerVersi() { return S.versiBaru ? '<button type="button" class="banner versi-baru" id="versi-baru">Ada versi baru aplikasi. <b>Ketuk di sini</b> untuk memakainya.</button>' : ''; }
  function ikatVersi() { var b = document.getElementById("versi-baru"); if (b) b.onclick = function () { location.reload(); }; }
  if (S.sesi && S.sesi.peran === "owner" && Date.now() - (baca(K_KABUKA) || 0) < 600000) { S.tab = "kelola"; K.sub = "kabar"; }
  tulis(K_KABUKA, null);
  render(); animasi();
  if (S.sesi) { if (S.antre.length) kirim(); else muatHari(); }
  window.__lapak = { S: S, KS: KS, U: U, hitung: hitung, bulat: bulat }; // untuk uji coba
})();

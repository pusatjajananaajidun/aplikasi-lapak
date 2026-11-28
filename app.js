/* Aplikasi Lapak Aa Jidun: layar petugas (PIN, setoran pagi, sisa & bayar).
 * Data disimpan dulu di HP (antrean), lalu dikirim ke Google Sheets lewat Apps Script.
 * Kalau sinyal putus, antrean menunggu dan terkirim sendiri waktu sinyal kembali. */
(function () {
  "use strict";
  var K_SESI = "lapak.sesi", K_HARI = "lapak.hari", K_ANTRE = "lapak.antre";
  var S = { sesi: baca(K_SESI), data: baca(K_HARI), antre: baca(K_ANTRE) || [], kirimId: [], tab: "pagi", q: "",
            pin: "", err: "", offline: !navigator.onLine, sibuk: false, muat: false, pesan: "", tanggal: null };

  function baca(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function tulis(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function rp(n) { return (n < 0 ? "− " : "") + "Rp " + Math.abs(Math.round(n)).toLocaleString("id-ID"); }
  function esc(s) { var d = document.createElement("div"); d.textContent = s == null ? "" : String(s); return d.innerHTML; }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
  // Aturan kresek sama dengan Apps Script: < Rp5.000 dibulatkan ke atas ke Rp500, >= Rp5.000 dibulatkan normal ke Rp500
  function bulat(x) { return x < 5000 ? Math.ceil(x / 500) * 500 : Math.round(x / 500) * 500; }
  var tt;
  function toast(t) { var e = document.getElementById("toast"); e.textContent = t; e.classList.add("show"); clearTimeout(tt); tt = setTimeout(function () { e.classList.remove("show"); }, 2200); }

  /* ---------- Server ---------- */
  function api(aksi, isi) {
    isi = isi || {}; isi.aksi = aksi; if (S.sesi) isi.token = S.sesi.token;
    // Tanpa header Content-Type (jadi text/plain) supaya tidak perlu izin CORS tambahan dari Apps Script
    return fetch(window.API_URL, { method: "POST", body: JSON.stringify(isi), redirect: "follow" })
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
    if (op.jenis === "kirim") { x.kirim = op.nilai; if (x.sisa != null && x.sisa > x.kirim) x.sisa = x.kirim; }
    else if (op.jenis === "sisa") x.sisa = Math.min(op.nilai, x.kirim || 0);
    else if (op.jenis === "bayar") x.status = "Lunas Cash";
    else if (op.jenis === "tahan") x.status = "Belum Bayar";
    else if (op.jenis === "batal") x.status = "";
  }
  function terapkanPkg(data, op) {
    var P = data.pkg || (data.pkg = { barang: [], hariIni: [] });
    var brg = P.barang.filter(function (b) { return b.nama === op.barang; })[0];
    if (op.jenis === "packaging") {
      if (P.hariIni.some(function (e) { return e.id === op.id; })) return;
      P.hariIni.push({ id: op.id, nama: op.nama, barang: op.barang, pack: op.pack, total: (brg ? brg.harga : 0) * op.pack, cara: op.cara });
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
    render();
    clearTimeout(tunda); tunda = setTimeout(kirim, 700);
  }
  function muatHari() {
    if (!window.API_URL) return;
    S.muat = true; render();
    api("hari", { tanggal: S.tanggal }).then(function (res) {
      S.muat = false;
      if (sesiHabis(res)) return;
      if (!res.ok) { S.pesan = res.pesan || "Gagal memuat data."; render(); return; }
      res.mitra.forEach(function (m) { m._lakuSrv = m.kirim != null && m.sisa != null ? Math.max(0, m.kirim - m.sisa) : 0; });
      S.antre.forEach(function (op) { terapkan(res, op); });
      S.data = res; S.pesan = ""; S.offline = false; S.tanggal = res.tanggal;
      tulis(K_HARI, res); render();
    }).catch(function () { S.muat = false; S.offline = true; render(); });
  }

  /* ---------- Antrean simpan ---------- */
  var tunda;
  function catat(x, jenis, nilai, label) {
    var op = { id: uid(), tanggal: S.data.tanggal, row: x.row, nama: x.nama, jenis: jenis, nilai: nilai };
    // Pencetan beruntun untuk angka yang sama cukup dikirim yang terakhir
    if (jenis === "kirim" || jenis === "sisa") {
      S.antre = S.antre.filter(function (o) { return !(o.row === op.row && o.jenis === jenis && o.tanggal === op.tanggal && S.kirimId.indexOf(o.id) < 0); });
    }
    S.antre.push(op); tulis(K_ANTRE, S.antre);
    terapkan(S.data, op); tulis(K_HARI, S.data);
    if (label) toast(label + (S.offline ? " · disimpan di HP" : ""));
    render();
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
      if (!res.ok) { S.pesan = res.pesan || "Gagal menyimpan."; render(); return; }
      var selesai = {}, gagal = [];
      res.hasil.forEach(function (h) { selesai[h.id] = 1; if (!h.ok) gagal.push(h.pesan); });
      S.antre = S.antre.filter(function (o) { return !selesai[o.id]; });
      tulis(K_ANTRE, S.antre); S.offline = false;
      if (gagal.length) toast(gagal[0]);
      if (S.antre.length) kirim(); else muatHari();
    }).catch(function () { S.sibuk = false; S.kirimId = []; S.offline = true; render(); });
  }
  setInterval(function () { if (S.antre.length) kirim(); }, 15000);
  window.addEventListener("online", function () { S.offline = false; kirim(); if (!S.antre.length) muatHari(); });
  window.addEventListener("offline", function () { S.offline = true; render(); });

  /* ---------- Hitungan ---------- */
  function hitung(x) {
    var laku = x.kirim != null && x.sisa != null ? Math.max(0, x.kirim - x.sisa) : null;
    var hak = (laku || 0) * x.harga, kres = 0, kr = null;
    if (S.data.kresek && x.kresek) {
      var lakuMg = x.kresek.laku - x._lakuSrv + (laku || 0);
      kres = lakuMg > 0 ? bulat(lakuMg * x.kresek.harga) : 0;
      kr = { laku: lakuMg, uk: x.kresek.uk, harga: x.kresek.harga, mentah: lakuMg * x.kresek.harga };
    }
    return { laku: laku, hak: hak, kres: kres, kr: kr, bayar: x.saldo + hak - kres };
  }

  /* ---------- Tampilan: PIN ---------- */
  function viewPin(a) {
    var dots = ""; for (var i = 0; i < 6; i++) dots += '<span class="' + (i < S.pin.length ? "on" : "") + '"></span>';
    var keys = "";
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "OK"].forEach(function (k) { keys += '<button type="button" data-k="' + k + '" aria-label="' + (k === "⌫" ? "Hapus" : k) + '">' + k + '</button>'; });
    a.innerHTML = '<div class="pin"><h1>Lapak Pasir Koja</h1><p class="hint">Masukkan PIN kamu, lalu pencet OK</p><div class="dots">' + dots +
      '</div><div class="err">' + esc(S.err) + '</div><div class="keys">' + keys + '</div></div>';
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
    if (!window.API_URL) { S.err = "Aplikasi belum disambungkan ke spreadsheet."; render(); return; }
    var pin = S.pin; S.pin = ""; S.err = "Mengecek PIN…"; render();
    api("login", { pin: pin }).then(function (res) {
      if (!res.ok) { S.err = res.pesan; render(); return; }
      S.sesi = { token: res.token, nama: res.nama, peran: res.peran }; tulis(K_SESI, S.sesi);
      S.err = ""; S.tanggal = null; render(); muatHari();
    }).catch(function () { S.err = "Tidak ada sinyal. PIN butuh internet untuk masuk pertama kali."; render(); });
  }

  /* ---------- Tampilan: aplikasi ---------- */
  function rowPagi(x) {
    var d = document.createElement("div"); d.className = "m" + (x.kirim ? " done" : "");
    d.innerHTML = '<div class="mh"><b>' + esc(x.nama) + '</b>' + (x.tipe === "transfer" ? '<span class="tag tr">Transfer</span>' : '') + '</div>' +
      '<div class="step"><span>Kirim</span><button type="button" aria-label="Kurangi">−</button>' + kotak(x.kirim, "Kirim " + x.nama) + '<button type="button" aria-label="Tambah">+</button></div>';
    var b = d.querySelectorAll(".step button"), v = function () { return x.kirim || 0; };
    b[0].onclick = function () { if (v() > 0) catat(x, "kirim", v() - 1); };
    b[1].onclick = function () { catat(x, "kirim", v() + 1); };
    ketik(d, function (n) { catat(x, "kirim", n, x.nama + " kirim " + n); });
    return d;
  }
  function rowSisa(x) {
    var c = hitung(x), d = document.createElement("div"), st = x.status;
    var bayar = st === "Lunas Cash", tahan = st === "Belum Bayar";
    d.className = "m" + (bayar || tahan ? " done" : "");
    var tag = x.tipe === "transfer" ? '<span class="tag tr">Transfer</span>' : bayar ? '<span class="tag ok">Dibayar ✓</span>' : tahan ? '<span class="tag wt">Ditahan ke besok</span>' : st ? '<span class="tag wt">' + esc(st) + '</span>' : '';
    var h = '<div class="mh"><b>' + esc(x.nama) + '</b>' + tag + '</div>' +
      '<div class="step"><span>Sisa (kirim ' + (x.kirim || 0) + ')</span><button type="button" aria-label="Kurangi">−</button>' + kotak(x.sisa, "Sisa " + x.nama) + '<button type="button" aria-label="Tambah">+</button></div>';
    if (c.laku != null || (!x.kirim && x.saldo)) {
      h += '<div class="calc">';
      if (x.saldo) h += '<div class="r"><span>' + (x.saldo > 0 ? "Belum diambil sebelumnya" : "Potongan packaging/kresek") + '</span><span>' + rp(x.saldo) + '</span></div>';
      if (c.laku != null) h += '<div class="r"><span>Laku ' + c.laku + ' × ' + rp(x.harga) + '</span><span>' + rp(c.hak) + '</span></div>';
      if (c.kr) h += '<div class="fribox"><div class="r minus"><span>Kresek minggu ini</span><span>' + rp(-c.kres) + '</span></div><small>Ukuran ' + c.kr.uk + ' · ' + c.kr.laku + ' pcs × Rp' + c.kr.harga + ' = Rp' + c.kr.mentah.toLocaleString("id-ID") + ' → ' + rp(c.kres) + '</small></div>';
      h += x.tipe === "transfer"
        ? '<div class="r tot"><span>Saldo transfer s.d. hari ini</span><span>' + rp(c.bayar) + '</span></div>'
        : '<div class="r tot"><span>Bayar</span><span>' + rp(Math.max(c.bayar, 0)) + '</span></div>';
      h += '</div>';
      if (x.tipe === "cash" && !st) {
        h += c.bayar > 0
          ? '<div class="acts"><button type="button" class="pay">Sudah dibayar ' + rp(c.bayar) + '</button><button type="button" class="hold">Belum diambil</button></div>'
          : '<button type="button" class="pay" disabled>Tidak ada yang dibayar</button>' + (c.bayar < 0 ? '<p class="hint">Kresek ' + rp(-c.bayar) + ' dipotong dari setoran berikutnya.</p>' : '');
      }
      if (x.tipe === "cash" && st) h += '<button type="button" class="hold" data-batal>Batalkan</button>';
      var pk = potongHariIni(x.nama);
      if (pk) h += '<p class="hint">Packaging hari ini ' + rp(pk) + ' dipotong dari setoran berikutnya.</p>';
    } else {
      h += '<p class="hint">Isi sisa dulu, baru muncul jumlah bayarnya.</p>';
    }
    d.innerHTML = h;
    var b = d.querySelectorAll(".step button");
    b[0].onclick = function () { catat(x, "sisa", x.sisa == null ? 0 : Math.max(0, x.sisa - 1)); };
    b[1].onclick = function () { catat(x, "sisa", x.sisa == null ? 0 : Math.min(x.kirim || 0, x.sisa + 1)); };
    ketik(d, function (n) { catat(x, "sisa", Math.min(n, x.kirim || 0), x.nama + " sisa " + Math.min(n, x.kirim || 0)); });
    var p = d.querySelector(".pay:not([disabled])"); if (p) p.onclick = function () { catat(x, "bayar", null, x.nama + " dibayar " + rp(c.bayar)); };
    var t = d.querySelector(".hold:not([data-batal])"); if (t) t.onclick = function () { catat(x, "tahan", null, x.nama + " ditahan ke besok"); };
    var u = d.querySelector("[data-batal]"); if (u) u.onclick = function () { catat(x, "batal", null, x.nama + " dibatalkan"); };
    return d;
  }
  function potongHariIni(nama) {
    return ((S.data.pkg || {}).hariIni || []).filter(function (e) { return e.nama === nama && e.cara === "potong"; })
      .reduce(function (a, e) { return a + e.total; }, 0);
  }
  function kotak(v, label) { return '<input type="text" inputmode="numeric" pattern="[0-9]*" placeholder="–" aria-label="' + esc(label) + '" value="' + (v == null ? "" : v) + '">'; }
  function ketik(d, set) {
    var inp = d.querySelector(".step input");
    inp.onfocus = function () { inp.select(); };
    inp.onkeydown = function (e) { if (e.key === "Enter") inp.blur(); };
    inp.onchange = function () { var n = parseInt(inp.value.replace(/\D/g, ""), 10); if (isNaN(n)) render(); else set(n); };
  }

  function viewApp(a) {
    var D = S.data, owner = S.sesi.peran === "owner";
    var n = S.antre.length;
    var sync = n ? n + " data belum terkirim" + (S.offline ? " · terkirim sendiri waktu sinyal kembali" : " · mengirim…")
                 : S.offline ? "Sinyal putus · input tetap bisa" : S.muat ? "Memuat data…" : "Semua data sudah terkirim";
    var h = '<div class="top"><div><h1>Halo, ' + esc(S.sesi.nama) + '</h1><small>' + (D ? esc(D.sheet) + (D.kresek ? " · tutup buku" : "") : "") + '</small></div>' +
      '<div class="topb"><button type="button" class="btn-s" id="muat" aria-label="Muat ulang">↻</button><button type="button" class="btn-s" id="keluar">Keluar</button></div></div>';
    if (owner && D) h += '<label class="datepick">Tanggal <input type="date" id="tgl" value="' + D.tanggal + '"></label>';
    if (D && D.tanggal !== D.hariIni) h += '<div class="banner">Kamu sedang membuka tanggal ' + esc(D.sheet) + ', bukan hari ini.</div>';
    h += '<div class="sync' + (n || S.offline ? " wait" : "") + '"><i></i><span>' + sync + '</span></div>';
    if (S.pesan) h += '<div class="banner">' + esc(S.pesan) + '</div>';
    if (!D) { a.innerHTML = h + '<p class="hint">' + (S.offline ? "Belum ada data tersimpan di HP ini. Sambungkan internet dulu." : "Memuat…") + '</p>'; ikatAtas(); return; }
    h += '<div class="tabs" role="tablist"><button class="tab" role="tab" type="button" id="t-pagi" aria-selected="' + (S.tab === "pagi") + '">Setoran pagi</button>' +
      '<button class="tab" role="tab" type="button" id="t-sisa" aria-selected="' + (S.tab === "sisa") + '">Sisa & bayar</button>' +
      '<button class="tab" role="tab" type="button" id="t-pkg" aria-selected="' + (S.tab === "pkg") + '">Packaging</button></div>';
    if (S.tab === "pkg") { a.innerHTML = h + '<div id="pkg" class="list"></div>'; ikatTab(); ikatAtas(); viewPkg(document.getElementById("pkg")); return; }
    h += '<div class="prog" id="prog"></div><input type="search" id="q" placeholder="Cari nama mitra…" aria-label="Cari nama mitra" value="' + esc(S.q) + '"><div class="list" id="list"></div>';
    a.innerHTML = h;
    ikatAtas(); ikatTab();
    var q = document.getElementById("q"); q.oninput = function () { S.q = q.value; daftar(); };
    daftar();
  }
  function ikatTab() {
    ["pagi", "sisa", "pkg"].forEach(function (t) { document.getElementById("t-" + t).onclick = function () { S.tab = t; render(); }; });
  }

  /* ---------- Packaging ---------- */
  var F = { mitra: "", barang: "", pack: 1, cara: "potong", stokBarang: "", stokPack: 1 };
  function viewPkg(box) {
    var P = S.data.pkg || { barang: [], hariIni: [] }, h = "";
    var restock = P.barang.filter(function (b) { return b.restock; });
    if (restock.length) h += '<div class="banner"><b>Perlu restock:</b> ' + restock.map(function (b) { return esc(b.nama) + " (sisa " + b.sisa + " pack)"; }).join(", ") + '</div>';
    var brg = P.barang.filter(function (b) { return b.nama === F.barang; })[0];
    h += '<div class="m"><div class="mh"><b>Mitra ambil packaging</b></div>' +
      '<label class="datepick" style="flex-direction:column;align-items:stretch">Mitra<select id="pk-mitra"><option value="">Pilih mitra…</option>' +
      S.data.mitra.map(function (x) { return '<option value="' + x.row + '"' + (String(x.row) === F.mitra ? " selected" : "") + '>' + esc(x.nama) + '</option>'; }).join("") + '</select></label>' +
      '<div class="pk-grid">' + P.barang.map(function (b) {
        return '<button type="button" class="pk-b' + (b.nama === F.barang ? " on" : "") + '" data-b="' + esc(b.nama) + '"><b>' + esc(b.nama) + '</b><small>' + rp(b.harga) + ' · sisa ' + b.sisa + (b.restock ? " ⚠" : "") + '</small></button>';
      }).join("") + '</div>' +
      '<div class="step"><span>Jumlah pack</span><button type="button" aria-label="Kurangi">−</button>' + kotak(F.pack, "Jumlah pack") + '<button type="button" aria-label="Tambah">+</button></div>' +
      '<div class="acts2"><button type="button" class="pk-c' + (F.cara === "potong" ? " on" : "") + '" data-c="potong">Potong setoran besok</button><button type="button" class="pk-c' + (F.cara === "cash" ? " on" : "") + '" data-c="cash">Bayar cash sekarang</button></div>' +
      '<div class="calc"><div class="r tot"><span>' + (brg ? F.pack + " pack × " + rp(brg.harga) : "Total") + '</span><span>' + rp(brg ? brg.harga * F.pack : 0) + '</span></div></div>' +
      '<button type="button" class="pay" id="pk-simpan"' + (F.mitra && brg && F.pack > 0 ? "" : " disabled") + '>Simpan</button></div>';
    h += '<p class="prog"><span>Packaging hari ini</span><span>' + rp(P.hariIni.reduce(function (a, e) { return a + e.total; }, 0)) + '</span></p>';
    if (!P.hariIni.length) h += '<p class="hint">Belum ada packaging yang diambil hari ini.</p>';
    P.hariIni.slice().reverse().forEach(function (e) {
      h += '<div class="m"><div class="mh"><b>' + esc(e.nama) + '</b><span class="tag ' + (e.cara === "potong" ? "wt" : "ok") + '">' + (e.cara === "potong" ? "Potong setoran" : "Cash") + '</span></div>' +
        '<div class="calc"><div class="r"><span>' + esc(e.barang) + " · " + e.pack + ' pack</span><span>' + rp(e.total) + '</span></div></div>' +
        (e.id ? '<button type="button" class="hold" data-hapus="' + esc(e.id) + '">Batalkan</button>' : '') + '</div>';
    });
    if (S.data.stok) {
      h += '<div class="m"><div class="mh"><b>Barang datang (stok masuk)</b></div><label class="datepick" style="flex-direction:column;align-items:stretch">Barang<select id="st-barang"><option value="">Pilih barang…</option>' +
        P.barang.map(function (b) { return '<option' + (b.nama === F.stokBarang ? " selected" : "") + '>' + esc(b.nama) + '</option>'; }).join("") + '</select></label>' +
        '<div class="step" id="st-step"><span>Jumlah pack datang</span><button type="button" aria-label="Kurangi">−</button>' + kotak(F.stokPack, "Jumlah pack datang") + '<button type="button" aria-label="Tambah">+</button></div>' +
        '<button type="button" class="pay" id="st-simpan"' + (F.stokBarang && F.stokPack > 0 ? "" : " disabled") + '>Tambah stok</button></div>';
      h += '<div class="m" id="opname"><div class="mh"><b>Hitung stok (sisa fisik)</b></div><p class="hint">Isi jumlah pack yang benar-benar ada di rak. Barang yang dikosongkan tidak berubah. Barang yang sudah habis isi 0.</p>' +
        P.barang.map(function (b) { return '<div class="step on1"><span>' + esc(b.nama) + '<br><small>tercatat ' + b.sisa + ' pack</small></span><input type="text" inputmode="numeric" pattern="[0-9]*" placeholder="–" data-op="' + esc(b.nama) + '" aria-label="Sisa fisik ' + esc(b.nama) + '"></div>'; }).join("") +
        '<button type="button" class="pay" id="op-simpan">Simpan hitungan</button></div>';
    }
    box.innerHTML = h;
    box.querySelector("#pk-mitra").onchange = function (e) { F.mitra = e.target.value; render(); };
    box.querySelectorAll("[data-b]").forEach(function (b) { b.onclick = function () { F.barang = b.dataset.b; render(); }; });
    box.querySelectorAll("[data-c]").forEach(function (b) { b.onclick = function () { F.cara = b.dataset.c; render(); }; });
    var steps = box.querySelectorAll(".m")[0];
    var sb = steps.querySelectorAll(".step button");
    sb[0].onclick = function () { if (F.pack > 1) { F.pack--; render(); } };
    sb[1].onclick = function () { F.pack++; render(); };
    ketik(steps, function (n) { F.pack = Math.max(1, n); render(); });
    box.querySelector("#pk-simpan").onclick = function () {
      var x = S.data.mitra.filter(function (m) { return String(m.row) === F.mitra; })[0];
      catatOp({ row: x.row, nama: x.nama, jenis: "packaging", barang: F.barang, pack: F.pack, cara: F.cara },
        x.nama + " ambil " + F.pack + " pack " + F.barang);
      F.mitra = ""; F.barang = ""; F.pack = 1; F.cara = "potong"; render();
    };
    box.querySelectorAll("[data-hapus]").forEach(function (b) { b.onclick = function () { catatOp({ jenis: "hapusPackaging", ref: b.dataset.hapus }, "Catatan packaging dibatalkan"); }; });
    if (S.data.stok) {
      box.querySelector("#st-barang").onchange = function (e) { F.stokBarang = e.target.value; render(); };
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
      box.querySelector("#st-simpan").onclick = function () {
        catatOp({ jenis: "stokMasuk", barang: F.stokBarang, pack: F.stokPack }, F.stokBarang + " +" + F.stokPack + " pack");
        F.stokBarang = ""; F.stokPack = 1; render();
      };
    }
  }
  function ikatAtas() {
    document.getElementById("keluar").onclick = function () {
      if (S.antre.length) { toast("Masih ada " + S.antre.length + " data belum terkirim. Tunggu sinyal dulu sebelum keluar."); return; }
      S.sesi = null; S.data = null; tulis(K_SESI, null); tulis(K_HARI, null); render();
    };
    document.getElementById("muat").onclick = function () { if (S.antre.length) kirim(); else muatHari(); };
    var t = document.getElementById("tgl");
    if (t) t.onchange = function () {
      if (S.antre.length) { toast("Tunggu data terkirim dulu sebelum ganti tanggal."); t.value = S.data.tanggal; return; }
      S.tanggal = t.value; S.data = null; render(); muatHari();
    };
  }
  function daftar() {
    var l = document.getElementById("list"), q = S.q.trim().toLowerCase(), D = S.data;
    l.innerHTML = "";
    var cari = function (x) { return !q || x.nama.toLowerCase().indexOf(q) >= 0; };
    if (S.tab === "pagi") {
      var setor = D.mitra.filter(function (x) { return x.kirim; }).length;
      document.getElementById("prog").innerHTML = '<span>' + setor + ' mitra sudah setor</span><span>Pencet angka untuk ketik</span>';
      D.mitra.filter(cari).forEach(function (x) { l.appendChild(rowPagi(x)); });
    } else {
      var aktif = D.mitra.filter(function (x) { return x.kirim || x.saldo; });
      var isi = aktif.filter(function (x) { return !x.kirim || x.sisa != null; }).length;
      document.getElementById("prog").innerHTML = '<span>Sisa terisi ' + isi + ' dari ' + aktif.length + '</span><span>' + (isi < aktif.length ? "Belum lengkap" : "Lengkap ✓") + '</span>';
      aktif.filter(cari).forEach(function (x) { l.appendChild(rowSisa(x)); });
    }
    if (!l.children.length) l.innerHTML = '<p class="hint">' + (q ? "Tidak ada mitra dengan nama itu." : "Belum ada mitra yang setor hari ini.") + '</p>';
  }

  function render() {
    var a = document.getElementById("app");
    if (!window.API_URL && !S.sesi) { a.innerHTML = '<div class="pin"><h1>Lapak Pasir Koja</h1><p class="hint">Aplikasi belum disambungkan ke spreadsheet. Isi alamat Apps Script di config.js.</p></div>'; return; }
    if (!S.sesi) viewPin(a); else viewApp(a);
  }

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
  render();
  if (S.sesi) { if (S.antre.length) kirim(); else muatHari(); }
  window.__lapak = { S: S, hitung: hitung, bulat: bulat }; // untuk uji coba
})();

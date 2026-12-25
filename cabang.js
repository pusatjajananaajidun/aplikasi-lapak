/* Cabang "[Nama] by Aa Jidun": layar akun cabang (PIN sendiri) dan menu Cabang di aplikasi pusat.
 * Alur: pagi pusat isi "bawa" per mitra -> cabang isi sisa & basi -> jam 12 pusat "Terima" (uang + sisa)
 * -> bagian mitra masuk saldo mitra, jadi mitra dibayar sekali bareng setoran pusat.
 * Semua butuh internet (tidak ada antrean offline). Ditulis ES5 supaya jalan di Safari iPhone lama. */
(function () {
  "use strict";
  // Cari mitra pakai nomor nota ("12", "No. 12", "#12") atau nama; pakai versi app.js kalau ada
  function cocok(nama, nomor, q) {
    if (window.cocokMitra) return window.cocokMitra(nama, nomor, q);
    q = String(q || "").trim().toLowerCase(); if (!q) return true;
    var n = q.match(/^(?:no\.?\s*|#)?(\d{1,4})$/i); if (n && nomor != null) return +nomor === +n[1];
    return String(nama || "").toLowerCase().indexOf(q) >= 0;
  }
  function cocokP(p, nama, q) { return window.cocokProduk ? window.cocokProduk(p, nama, q) : p.toLowerCase().indexOf(q) >= 0; }
  var A = null;          // alat dari app.js: api, esc, rp, toast, render, renderLatar, sesiHabis, S, keluar
  var CS = { data: null, busy: false, pesan: "", q: "", tambah: [] };          // akun cabang
  var CP = { sub: "hari", cab: null, data: null, busy: false, pesan: "", q: "", tambah: [], telat: false, uang: "",
             lap: null, lapBusy: false, rentang: "7", atur: null, aturBusy: false, form: null, hm: {} };   // pusat

  function esc(s) { return A.esc(s); }
  function rp(n) { return A.rp(n || 0); }
  function ic(n) { return '<svg aria-hidden="true"><use href="#i-' + n + '"/></svg>'; }
  function angka(v) { var n = parseInt(String(v == null ? "" : v).replace(/\D/g, ""), 10); return isNaN(n) ? null : n; }
  function tgl(iso) { var b = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"], p = String(iso).split("-"); return +p[2] + " " + b[+p[1] - 1]; }
  // Daftar barang (golongan harga) dari server: produk, harga setor cabang, aman atau belum. Diurutkan nama produk seperti kertas cabang.
  // Pusat memakai daftar dari app.js; akun cabang dari cabangSaya (tanpa harga mitra), kalau server belum mengirim: nama saja.
  function daftar(X) {
    if (X !== CS) return A.daftarCabang();
    return X.data.daftar || (X.data.daftar = (X.data.mitra || []).map(function (m) { return { gid: m.gid, nama: m.nama, orang: m.nama, nomor: m.nomor, produk: [], aman: true }; }));
  }
  function dariDaftar(X, gid) { return daftar(X).filter(function (g) { return g.gid === gid; })[0]; }
  function namaBarang(g) { return g.produk.length ? g.produk.join(", ") : g.nama; }
  function pilihBarang(X, ada, attr) {
    var q = X.q.trim().toLowerCase(), h = "", L = daftar(X).filter(function (g) {
      return !ada[g.gid] && X.tambah.indexOf(g.gid) < 0 && (q ? cocok(g.nama, g.nomor, q) || g.produk.some(function (p) { return cocokP(p, g.nama, q); }) : X.semua && A.statusCabang(g) === "ok" && g.rutin);
    }).sort(function (a, b) { return namaBarang(a).toLowerCase() < namaBarang(b).toLowerCase() ? -1 : 1; });
    if (!q) h += '<button type="button" class="btn-s" data-ksm="1">' + (X.semua ? "Tutup daftar" : (X === CS ? "Lihat semua barang" : "Lihat semua barang untuk cabang")) + '</button>';
    if (L.length) h += '<div class="pk-hasil">' + L.map(function (g) {
      // yang dicari ditulis duluan, sisanya cukup jumlahnya
      var s = A.statusCabang(g), P = q ? g.produk.filter(function (p) { return cocokP(p, g.nama, q); }) : [], sisa = g.produk.length - P.length;
      return '<button type="button" ' + attr + '="' + g.gid + '"><span><b>' + esc(P.length ? P.join(", ") : namaBarang(g)) + (X === CS ? '' : A.titikCabang(s)) + '</b>' + (P.length && sisa ? ' <small class="hint">+' + sisa + ' produk lain</small>' : '') + '<br><small class="hint">' + (g.nomor != null ? "No. " + g.nomor + " · " : "") + esc(g.orang) + (g.bayar ? ' · setor ' + rp(g.bayar) : '') + '</small></span><span class="tag ' + (s === "ok" ? "ok" : "wt") + '">' + (s === "ok" || X !== CS ? "+ Tambah" : "Tanya pusat dulu") + '</span></button>';
    }).join("") + '</div>';
    else if (q) h += '<p class="hint">Tidak ketemu. Coba ketik nama mitranya.</p>';
    return h;
  }
  function ikatSemua(box, X) { box.querySelectorAll("[data-ksm]").forEach(function (b) { b.onclick = function () { X.semua = !X.semua; A.render(); }; }); }
  function produkKecil(X, r) { var g = dariDaftar(X, r.gid); return g && g.produk.some(function (p) { return r.nama.toLowerCase().indexOf(p.toLowerCase()) < 0; }) ? '<p class="hint">' + esc(g.produk.join(", ")) + '</p>' : ''; }
  function gagal(X, k) { return function () { X[k || "busy"] = false; A.toast("Tidak ada sinyal. Coba lagi."); A.renderLatar(); }; }
  function kotak(v, label, attr, mati) {
    return '<input type="text" inputmode="numeric" pattern="[0-9]*" placeholder="–" aria-label="' + esc(label) + '" ' + attr + ' value="' + (v == null ? "" : v) + '"' + (mati ? " disabled" : "") + '>';
  }
  // Kresek cabang otomatis: Rp85 per pcs laku, seminggu Sabtu–Jumat, diganti pusat lewat potongan setoran Jumat
  function barisKresek(T, D) {
    var K = D.kresekAuto || {};
    return '<div class="r"><span>Setoran barang laku</span><span>' + rp(T.setor) + '</span></div>' +
      (T.kresek ? '<div class="r minus"><span>Kresek seminggu diganti pusat (' + (K.pcs || 0) + ' pcs × ' + rp(K.perPcs) + ')</span><span>' + rp(-T.kresek) + '</span></div>' : '');
  }
  // Laporan satu hari cabang untuk dikirim/diarsip: rincian per mitra + yang harus disetor
  function laporanTeks(D) {
    var T = D.total, HR = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"], d = new Date(D.tanggal + "T00:00:00");
    var t = "Laporan " + (/^cabang\b/i.test(D.nama) ? D.nama : "Cabang " + D.nama) + ", " + HR[d.getDay()] + " " + tgl(D.tanggal) + (D.status === "diterima" ? " (sudah diterima)" : "") + "\n";
    D.baris.filter(function (r) { return r.bawa; }).forEach(function (r) {
      t += "\n• " + r.nama + ": bawa " + r.bawa + (r.sisa == null ? ", sisa belum diisi" : ", sisa " + r.sisa) + (r.basi ? ", basi " + r.basi : "") +
        (r.laku != null ? ", laku " + r.laku + " × " + rp(r.bayar) + " = " + rp(r.laku * r.bayar) : "");
    });
    t += "\n\nLaku " + T.laku + " dari " + T.bawa + " bawa" + (T.basi ? " (basi " + T.basi + ")" : "") +
      "\nSetoran barang laku " + rp(T.setor) + (T.kresek ? "\nKresek diganti pusat (dikurangi) " + rp(T.kresek) : "") + "\n*Harus disetor " + rp(T.harus) + "*" +
      (D.status === "diterima" ? "\nUang diterima " + rp(D.uang) : "") + (T.belum ? "\n\n" + T.belum + " mitra belum diisi sisanya." : "");
    return t;
  }
  function infoKresek(T, D) {
    var K = D.kresekAuto; if (!K || T.kresek) return '';
    return '<p class="hint">Kresek minggu ini sejauh ini: ' + (K.mingguPcs || 0) + ' pcs laku × ' + rp(K.perPcs) + ' = ' + rp(K.mingguRp) + '. Diganti pusat lewat potongan setoran Jumat ' + tgl(K.jumat) + '.</p>';
  }
  function ikatAngka(box, sel, fn) {
    box.querySelectorAll(sel).forEach(function (i) {
      i.onfocus = function () { i.select(); };
      i.onkeydown = function (e) { if (e.key === "Enter") i.blur(); };
      i.onchange = function () { fn(i, i.value.trim() === "" ? null : angka(i.value)); };
    });
  }

  /* ================= Akun cabang ================= */
  function muatSaya() {
    CS.busy = true; CS.pesan = "";
    A.api("cabangSaya", {}).then(function (res) {
      CS.busy = false; if (A.sesiHabis(res)) return;
      if (!res.ok) CS.pesan = res.pesan; else CS.data = res;
      A.renderLatar();
    }).catch(function () { CS.busy = false; CS.pesan = "Tidak ada sinyal. Menu cabang butuh internet."; A.renderLatar(); });
  }
  function simpanSisa(gid, isi, lalu) {
    isi.gid = gid; isi.tanggal = CS.data.hari.tanggal;
    A.api("cabangSisa", isi).then(function (res) {
      if (A.sesiHabis(res)) return;
      if (!res.ok) { A.toast(res.pesan); muatSaya(); return; }
      if (lalu) lalu();
      CS.data.hari = res.hari; A.toast("Tersimpan"); A.renderLatar();
    }).catch(function () { A.toast("Tidak ada sinyal, belum tersimpan. Coba lagi."); A.renderLatar(); });
  }
  function saya(a, alat) {
    A = alat;
    if (!CS.data && !CS.busy && !CS.pesan) muatSaya();
    var nama = A.S.sesi.nama.replace(/^Cabang\s+/i, "");
    var h = '<header class="hdr"><img src="logo-putih.png" alt="Pusat Jajanan Aa Jidun"><div class="who"><b>' + esc(nama) + ' by Aa Jidun</b><small>Akun cabang · v' + A.versi + '</small></div>' +
      '<button type="button" class="hb" id="cs-muat" aria-label="Muat ulang">' + ic("refresh") + '</button><button type="button" class="hb" id="cs-keluar" aria-label="Keluar">' + ic("logout") + '</button></header>';
    if (CS.pesan) h += '<div class="banner">' + esc(CS.pesan) + '</div>';
    if (!CS.data) { a.innerHTML = h + '<p class="hint">' + (CS.busy ? "Memuat…" : "") + '</p>'; ikatSaya(a); return; }
    var D = CS.data.hari, T = D.total, tutup = D.status === "diterima";
    h += '<div class="m"><div class="mh"><b class="big">Hari ini, ' + tgl(D.tanggal) + '</b><span class="tag ' + (tutup ? "ok" : "wt") + '">' + (tutup ? "Sudah diterima pusat" : "Berjalan") + '</span></div>' +
      '<p class="hint">Pagi: isi barang dari <b>nota mitra</b> (nomor mitra dan jumlahnya). Sebelum balik ke pusat jam 12: isi <b>sisa</b> (tidak laku) dan <b>basi</b> (rusak/basi, difoto). Isi 0 kalau habis.</p></div>'
    // Brosur siap kirim (halaman terpisah, tab baru)
    h += '<a class="m" href="brosur.html" target="_blank" rel="noopener" style="display:block;text-decoration:none;color:inherit"><b>Brosur ›</b><p class="hint">Ada yang mau pesan atau buka cabang? Buka brosurnya, lalu kirim ke WA.</p></a>';
    var ada = {}; D.baris.forEach(function (r) { ada[r.gid] = 1; });
    var namaM = function (m) { return (m.nomor != null ? "No. " + m.nomor + " · " : "") + m.nama; };
    if (!tutup) {
      h += '<div class="m"><b>Tambah dari nota</b><input type="search" id="cs-q" placeholder="Nomor, nama, atau produk…" aria-label="Cari mitra dari nota pakai nomor, nama, atau produk" value="' + esc(CS.q) + '">';
      h += pilihBarang(CS, ada, "data-kct");
      h += '</div>';
    }
    var tambah = CS.tambah.filter(function (g) { return !ada[g]; });
    tambah.forEach(function (g) {
      var x = dariDaftar(CS, g), nm = x ? namaM(x) : "#" + g;
      h += '<div class="m"><div class="mh"><b>' + esc(nm) + '</b><span class="tag wt">isi jumlah di nota</span></div>' + produkKecil(CS, { gid: g, nama: nm }) +
        '<div class="step"><span>Jumlah di nota</span><span></span>' + kotak(null, "Jumlah di nota " + nm, 'data-kcw="' + g + '"', false) + '<span></span></div></div>';
    });
    D.baris.forEach(function (r) {
      h += '<div class="m' + (r.sisa != null ? " done" : "") + '"><div class="mh"><b>' + esc(r.nama) + '</b></div>' + produkKecil(CS, r) +
        '<div class="step"><span>Bawa (nota)</span><span></span>' + kotak(r.bawa, "Bawa " + r.nama, 'data-kcw="' + r.gid + '"', tutup) + '<span></span></div>' +
        '<div class="step"><span>Sisa</span><button type="button" data-kcm="' + r.gid + '" aria-label="Kurangi sisa"' + (tutup ? " disabled" : "") + '>−</button>' + kotak(r.sisa, "Sisa " + r.nama, 'data-kcs="' + r.gid + '"', tutup) +
        '<button type="button" data-kcp="' + r.gid + '" aria-label="Tambah sisa"' + (tutup ? " disabled" : "") + '>+</button></div>' +
        '<div class="step"><span>Basi / rusak</span><span></span>' + kotak(r.basi || 0, "Basi " + r.nama, 'data-kcb="' + r.gid + '"', tutup) + '<span></span></div>' +
        (r.laku != null ? '<div class="calc"><div class="r"><span>Laku ' + r.laku + ' × ' + rp(r.bayar) + '</span><span>' + rp(r.laku * r.bayar) + '</span></div></div>' : '') + '</div>';
    });
    if (D.baris.length) {
      h += '<div class="m"><b>Setoran ke pusat</b><div class="calc"><div class="r"><span>Dibawa</span><span>' + T.bawa + ' pcs</span></div><div class="r"><span>Laku</span><span>' + T.laku + ' pcs</span></div>' +
        (T.basi ? '<div class="r"><span>Basi / rusak</span><span>' + T.basi + ' pcs</span></div>' : '') + barisKresek(T, D) +
        '<div class="r tot"><span>' + (tutup ? "Harus disetor" : "Setor jam 12") + '</span><span>' + rp(T.harus) + '</span></div></div>' +
        infoKresek(T, D) +
        (T.belum ? '<p class="hint">' + T.belum + ' mitra belum diisi sisanya.</p>' : '') +
        (tutup ? '<p class="hint">Diterima ' + esc(D.diterimaOleh || "") + (D.diterimaJam ? " jam " + esc(D.diterimaJam) : "") + ', uang ' + rp(D.uang) + '.</p>' : '<p class="hint">Sisa yang balik lewat jam 12 dihitung laku.</p>') + '</div>';
    }
    var R = CS.data.riwayat || [];
    if (R.length) {
      h += '<div class="m"><b>30 hari terakhir</b><div class="calc">' + R.map(function (x) {
        return '<div class="r"><span>' + tgl(x.tanggal) + ' · laku ' + x.laku + (x.status !== "diterima" ? ' · <b>belum diterima</b>' : '') + '</span><span>' + rp(x.status === "diterima" ? x.uang : x.harus) + '</span></div>';
      }).join("") + '</div></div>';
    }
    a.innerHTML = h; ikatSaya(a);
    var cari = function (g) { return D.baris.filter(function (r) { return r.gid === g; })[0]; };
    ikatAngka(a, "[data-kcs]", function (i, n) { simpanSisa(+i.getAttribute("data-kcs"), { sisa: n }); });
    ikatAngka(a, "[data-kcw]", function (i, n) {
      var g = +i.getAttribute("data-kcw");
      simpanSisa(g, { bawa: n == null ? 0 : n }, function () { CS.tambah = CS.tambah.filter(function (x) { return x !== g; }); });
    });
    a.querySelectorAll("[data-kct]").forEach(function (b) { b.onclick = function () { CS.tambah.push(+b.getAttribute("data-kct")); CS.q = ""; A.render(); var i = document.querySelector('[data-kcw="' + b.getAttribute("data-kct") + '"]'); if (i) i.focus(); }; });
    ikatSemua(a, CS);
    var qi = a.querySelector("#cs-q");
    if (qi) qi.oninput = function () { CS.q = qi.value; var p = qi.selectionStart; A.render(); var n = document.getElementById("cs-q"); if (n) { n.focus(); try { n.setSelectionRange(p, p); } catch (e) {} } };
    ikatAngka(a, "[data-kcb]", function (i, n) { simpanSisa(+i.getAttribute("data-kcb"), { basi: n || 0 }); });
    ikatAngka(a, "[data-kkr]", function (i, n) {
      A.api("cabangSisa", { kresek: n || 0, tanggal: D.tanggal }).then(function (res) {
        if (A.sesiHabis(res)) return; if (!res.ok) { A.toast(res.pesan); muatSaya(); return; }
        CS.data.hari = res.hari; A.toast("Kresek tersimpan"); A.renderLatar();
      }).catch(function () { A.toast("Tidak ada sinyal, belum tersimpan. Coba lagi."); });
    });
    a.querySelectorAll("[data-kcm],[data-kcp]").forEach(function (b) {
      b.onclick = function () {
        var g = +(b.getAttribute("data-kcm") || b.getAttribute("data-kcp")), r = cari(g), naik = b.hasAttribute("data-kcp");
        var n = Math.max(0, Math.min(r.bawa - (r.basi || 0), (r.sisa == null ? (naik ? -1 : 1) : r.sisa) + (naik ? 1 : -1)));
        r.sisa = n; A.render(); simpanSisa(g, { sisa: n });
      };
    });
  }
  function ikatSaya(a) {
    a.querySelector("#cs-keluar").onclick = function () { CS.data = null; CS.pesan = ""; CS.q = ""; CS.tambah = []; A.keluar(); };
    a.querySelector("#cs-muat").onclick = function () { muatSaya(); A.render(); };
  }

  /* ================= Menu Cabang di aplikasi pusat ================= */
  function owner() { return A.S.sesi.peran === "owner"; }
  function bisaAtur() { return owner() || !!(CP.data && CP.data.atur) || !!(CP.atur && CP.atur.terbatas); }   // owner, atau petugas yang diberi izin atur cabang
  function tanggal() { return A.S.data ? A.S.data.tanggal : null; }
  function muatPusat() {
    CP.busy = true; CP.pesan = "";
    A.api("cabang", { cabang: CP.cab, tanggal: tanggal() }).then(function (res) {
      CP.busy = false; if (A.sesiHabis(res)) return;
      if (!res.ok) { CP.pesan = res.pesan; A.renderLatar(); return; }
      CP.data = res;
      if (!CP.cab && res.cabang.length) { var a1 = res.cabang.filter(function (c) { return c.aktif; })[0]; if (a1) { CP.cab = a1.id; muatPusat(); return; } }
      if (res.hari && !(CP.uang && CP.uangCab === CP.cab)) { CP.uang = ""; }
      A.renderLatar();
    }).catch(function () { CP.busy = false; CP.pesan = "Tidak ada sinyal. Menu cabang butuh internet."; A.renderLatar(); });
  }
  function kirimHari(aksi, isi, pesan) {
    isi.cabang = CP.cab; isi.tanggal = tanggal(); isi.langsung = true;   // isian pusat langsung masuk setoran mitra (server 18)
    return A.api(aksi, isi).then(function (res) {
      if (A.sesiHabis(res)) return res;
      if (!res.ok) { A.toast(res.pesan); muatPusat(); return res; }
      if (CP.data) { res.hari.pernah = CP.data.hari ? CP.data.hari.pernah : []; CP.data.hari = res.hari; }
      if (pesan) A.toast(pesan);
      A.renderLatar(); return res;
    }).catch(function () { A.toast("Tidak ada sinyal, belum tersimpan. Coba lagi."); A.renderLatar(); });
  }
  function pusat(box, alat) {
    A = alat;
    if (!owner() && CP.sub !== "hari" && !(CP.sub === "atur" && bisaAtur())) CP.sub = "hari";
    if (CP.data && CP.data.tanggal !== tanggal() && !CP.busy) CP.data = null;
    var h = '';
    if (bisaAtur()) h += '<div class="who-k">' + (owner() ? [["hari", "Hari ini"], ["lap", "Laporan"], ["atur", "Atur cabang"]] : [["hari", "Hari ini"], ["atur", "Atur cabang"]]).map(function (x) { return '<button type="button" data-csub="' + x[0] + '" class="' + (CP.sub === x[0] ? "on" : "") + '">' + x[1] + '</button>'; }).join("") + '</div>';
    if (CP.sub === "lap") { box.innerHTML = h + '<div id="c-isi" class="list"></div>'; ikatSub(box); viewLaporan(box.querySelector("#c-isi")); return; }
    if (CP.sub === "atur") { box.innerHTML = h + '<div id="c-isi" class="list"></div>'; ikatSub(box); viewAtur(box.querySelector("#c-isi")); return; }
    if (!CP.data && !CP.busy && !CP.pesan) muatPusat();
    if (CP.pesan) { box.innerHTML = h + '<div class="banner">' + esc(CP.pesan) + ' <button type="button" class="btn-s" id="c-ulang">Coba lagi</button></div>'; ikatSub(box); box.querySelector("#c-ulang").onclick = function () { CP.pesan = ""; muatPusat(); A.render(); }; return; }
    if (!CP.data) { box.innerHTML = h + '<p class="hint">Memuat cabang…</p>'; ikatSub(box); return; }
    var L = CP.data.cabang.filter(function (c) { return c.aktif; });
    if (!L.length) { box.innerHTML = h + '<div class="m"><b>Belum ada cabang</b><p class="hint">' + (bisaAtur() ? 'Buat cabang dan PIN-nya di <b>Atur cabang</b>.' : 'Owner belum membuat cabang.') + '</p></div>'; ikatSub(box); return; }
    if (L.length > 1) h += '<div class="who-k">' + L.map(function (c) { return '<button type="button" data-ccab="' + c.id + '" class="' + (CP.cab === c.id ? "on" : "") + '">' + esc(c.nama) + (c.status === "diterima" ? " ✓" : "") + '</button>'; }).join("") + '</div>';
    var D = CP.data.hari;
    if (!D || D.id !== CP.cab) { box.innerHTML = h + '<p class="hint">Memuat…</p>'; ikatSub(box); return; }
    h += kartuHari(D);
    box.innerHTML = h; ikatSub(box); ikatHari(box, D);
  }
  function ikatSub(box) {
    box.querySelectorAll("[data-csub]").forEach(function (b) { b.onclick = function () { CP.sub = b.getAttribute("data-csub"); A.render(); }; });
    box.querySelectorAll("[data-ccab]").forEach(function (b) { b.onclick = function () { CP.cab = +b.getAttribute("data-ccab"); CP.tambah = []; CP.q = ""; CP.telat = false; CP.uang = ""; if (CP.data) CP.data.hari = null; muatPusat(); A.render(); }; });
  }
  function kartuHari(D) {
    var T = D.total, tutup = D.status === "diterima", own = owner();
    var h = '<div class="m"><div class="mh"><b class="big">' + esc(D.nama) + ' by Aa Jidun</b><span class="tag ' + (tutup ? "ok" : "wt") + '">' + (tutup ? "Diterima" : "Berjalan") + '</span></div>' +
      '<p class="hint">' + (D.penjaga ? "Penjaga: " + esc(D.penjaga) + " · " : "") + tgl(D.tanggal) + '. Bawa diisi cabang dari nota mitra, sisa & basi juga dari HP cabang. Di sini bisa dicek dan dibetulkan.</p>';
    var ada = {}; D.baris.forEach(function (r) { ada[r.gid] = 1; });
    var kurang = D.baris.filter(function (r) { var g = dariDaftar(CP, r.gid); return g && A.statusCabang(g) !== "ok"; });
    h += (kurang.length ? '<p class="hint cb-no">' + A.titikCabang("nego") + kurang.length + ' mitra masih dinego atau belum ada nomor</p>' : '') + '</div>';
    var tambah = CP.tambah.filter(function (g) { return !ada[g]; });
    D.baris.concat(tambah.map(function (g) { var x = dariDaftar(CP, g); return { gid: g, nama: x ? x.nama : "#" + g, bawa: null, baru: true }; })).forEach(function (r) {
      var gd = dariDaftar(CP, r.gid);
      h += '<div class="m' + (r.sisa != null ? " done" : "") + '"><div class="mh"><b>' + esc(r.nama) + '</b>' + (r.laku != null ? '<span class="tag ok">laku ' + r.laku + '</span>' : r.baru ? '<span class="tag wt">isi bawa</span>' : '') + '</div>' + produkKecil(CP, r) +
        (gd && A.statusCabang(gd) !== "ok" ? '<p class="hint cb-no">' + A.titikCabang(A.statusCabang(gd)) + (gd.nomor == null ? 'Belum ada nomor' : 'Setor mitra ' + rp(gd.mitra) + ', cabang bayar ' + rp(gd.bayar)) + '</p>' : '') +
        '<div class="step"><span>Bawa</span><button type="button" data-kbm="' + r.gid + '" aria-label="Kurangi bawa"' + (tutup ? " disabled" : "") + '>−</button>' + kotak(r.bawa, "Bawa " + r.nama, 'data-kbw="' + r.gid + '"', tutup) +
        '<button type="button" data-kbp="' + r.gid + '" aria-label="Tambah bawa"' + (tutup ? " disabled" : "") + '>+</button></div>' +
        (r.baru ? '' : '<div class="step"><span>Sisa</span><span></span>' + kotak(r.sisa, "Sisa " + r.nama, 'data-kps="' + r.gid + '"', tutup) + '<span></span></div>' +
          '<div class="step"><span>Basi / rusak</span><span></span>' + kotak(r.basi || 0, "Basi " + r.nama, 'data-kpb="' + r.gid + '"', tutup) + '<span></span></div>') +
        (r.laku != null ? '<div class="calc"><div class="r"><span>Setor cabang ' + r.laku + ' × ' + rp(r.bayar) + '</span><span>' + rp(r.laku * r.bayar) + '</span></div>' +
          (own && r.mitra != null ? '<div class="r"><span>Untuk mitra ' + r.laku + ' × ' + rp(r.mitra) + '</span><span>' + rp(r.laku * r.mitra) + '</span></div>' : '') + '</div>' : '') + '</div>';
    });
    if (!tutup) {
      var pernah = D.pernah || [];
      h += '<div class="m"><b>Tambah mitra (kalau cabang lupa isi)</b>';
      var saran = pernah.filter(function (g) { return !ada[g] && CP.tambah.indexOf(g) < 0; });
      if (saran.length) h += '<div class="who-k"><span class="hint" style="align-self:center">Biasa dibawa</span>' + saran.slice(0, 12).map(function (g) { var x = dariDaftar(CP, g); return x ? '<button type="button" data-ktb="' + g + '">' + esc(x.nama) + '</button>' : ''; }).join("") + '</div>';
      h += '<input type="search" id="c-q" placeholder="Nomor, nama, atau produk…" aria-label="Cari mitra untuk cabang" value="' + esc(CP.q) + '">';
      h += pilihBarang(CP, ada, "data-ktb");
      h += '</div>';
    }
    if (D.baris.length) {
      var uang = CP.uang !== "" && CP.uangCab === CP.cab ? CP.uang : (tutup ? D.uang : T.harus);
      h += '<div class="m"><b>' + (tutup ? "Setoran diterima" : "Terima setoran (jam 12)") + '</b><div class="calc">' +
        '<div class="r"><span>Dibawa ' + T.bawa + ' · laku ' + T.laku + (T.basi ? ' · basi ' + T.basi : '') + '</span><span></span></div>' +
        '<div class="r"><span>Penjualan cabang (harga jual)</span><span>' + rp(T.jual) + '</span></div>' +
        barisKresek(T, D) +
        '<div class="r tot"><span>Harus disetor cabang</span><span>' + rp(T.harus) + '</span></div>' +
        (own && T.mitra != null ? '<div class="r"><span>Bagian mitra (masuk saldo mitra)</span><span>' + rp(T.mitra) + '</span></div><div class="r"><span>Untung pusat</span><span>' + rp(T.harus - T.mitra) + '</span></div>' : '') + '</div>';
      if (tutup) {
        var sel = (D.uang || 0) - T.harus;
        h += '<p class="hint">Diterima ' + esc(D.diterimaOleh || "") + (D.diterimaJam ? " jam " + esc(D.diterimaJam) : "") + (D.telat ? " · sisa telat, dihitung laku" : "") + '. Uang ' + rp(D.uang) + (sel ? (sel > 0 ? " (lebih " : " (kurang ") + rp(Math.abs(sel)) + ")" : " (pas)") + '. Bagian mitra sudah masuk ke Sisa/Laporan mitra.</p>';
        if (own) h += '<button type="button" class="hold" id="c-buka">Buka lagi (untuk membetulkan)</button>';
      } else {
        h += '<label class="tg"><input type="checkbox" id="c-telat"' + (CP.telat ? " checked" : "") + '><span><b>Sisa balik telat (lewat jam 12)</b><small class="hint">Sisa dihitung laku, cabang bayar semua kecuali basi.</small></span></label>' +
          '<label class="datepick" style="flex-direction:column;align-items:stretch">Uang yang diterima dari cabang' + kotak(uang, "Uang diterima", 'id="c-uang"') + '</label>' +
          (T.belum && !CP.telat ? '<p class="hint">' + T.belum + ' mitra belum diisi sisanya. Isi dulu (0 kalau habis).</p>' : '') +
          '<button type="button" class="pay" id="c-terima"' + (T.belum && !CP.telat || CP.kirim ? " disabled" : "") + '>Terima setoran ' + esc(D.nama) + '</button>' +
          '<p class="hint">Setelah diterima, angka dikunci, uangnya ikut dihitung di Cek kas, dan bagian mitra masuk ke saldo mitra (dibayar bareng setoran pusat).</p>';
      }
      h += '<button type="button" class="btn-s" id="c-salin">Salin laporan cabang hari ini</button>';
      h += '</div>';
    }
    return h;
  }
  function ikatHari(box, D) {
    var cari = function (g) { return D.baris.filter(function (r) { return r.gid === g; })[0]; };
    var bawa = function (g, n) {
      CP.kirim = true;
      kirimHari("cabangBawa", { gid: g, bawa: n }, n ? null : "Dihapus dari bawaan").then(function () { CP.kirim = false; CP.tambah = CP.tambah.filter(function (x) { return x !== g; }); A.renderLatar(); });
    };
    ikatAngka(box, "[data-kbw]", function (i, n) { bawa(+i.getAttribute("data-kbw"), n == null ? 0 : n); });
    ikatAngka(box, "[data-kps]", function (i, n) { kirimHari("cabangSisa", { gid: +i.getAttribute("data-kps"), sisa: n }); });
    ikatAngka(box, "[data-kpb]", function (i, n) { kirimHari("cabangSisa", { gid: +i.getAttribute("data-kpb"), basi: n || 0 }); });
    ikatAngka(box, "[data-kkr]", function (i, n) { CP.uang = ""; kirimHari("cabangSisa", { kresek: n || 0 }, "Kresek tersimpan"); });
    box.querySelectorAll("[data-kbm],[data-kbp]").forEach(function (b) {
      b.onclick = function () {
        var g = +(b.getAttribute("data-kbm") || b.getAttribute("data-kbp")), r = cari(g), naik = b.hasAttribute("data-kbp");
        var n = Math.max(0, (r && r.bawa || 0) + (naik ? 1 : -1));
        if (r) r.bawa = n; bawa(g, n);
      };
    });
    box.querySelectorAll("[data-ktb]").forEach(function (b) { b.onclick = function () { CP.tambah.push(+b.getAttribute("data-ktb")); CP.q = ""; A.render(); var i = box.ownerDocument.querySelector('[data-kbw="' + b.getAttribute("data-ktb") + '"]'); if (i) i.focus(); }; });
    ikatSemua(box, CP);
    var q = box.querySelector("#c-q");
    if (q) q.oninput = function () { CP.q = q.value; var p = q.selectionStart; A.render(); var n = document.getElementById("c-q"); if (n) { n.focus(); try { n.setSelectionRange(p, p); } catch (e) {} } };
    var t = box.querySelector("#c-telat"); if (t) t.onchange = function () { CP.telat = t.checked; A.render(); };
    var u = box.querySelector("#c-uang"); if (u) u.onchange = function () { CP.uang = angka(u.value); CP.uangCab = CP.cab; };
    var tr = box.querySelector("#c-terima");
    if (tr) tr.onclick = function () {
      var uang = angka((box.querySelector("#c-uang") || {}).value); if (uang == null) { A.toast("Isi uang yang diterima."); return; }
      var sel = uang - D.total.harus;
      if (!confirm("Terima setoran " + D.nama + "?\n\nUang diterima: " + rp(uang) + (sel ? "\n" + (sel > 0 ? "Lebih " : "Kurang ") + rp(Math.abs(sel)) + " dari yang harus disetor (" + rp(D.total.harus) + ")" : "") + (CP.telat ? "\nSisa telat: sisa dihitung laku." : "") + "\n\nSetelah ini angka dikunci.")) return;
      CP.kirim = true; A.render();
      kirimHari("cabangTerima", { uang: uang, telat: CP.telat }, "Setoran " + D.nama + " diterima " + rp(uang)).then(function () { CP.kirim = false; CP.uang = ""; CP.telat = false; A.renderLatar(); });
    };
    var sl = box.querySelector("#c-salin"); if (sl) sl.onclick = function () { A.salin(laporanTeks(D), "Laporan " + D.nama + " tersalin. Tempel di WA."); };
    var bk = box.querySelector("#c-buka");
    if (bk) bk.onclick = function () {
      if (!confirm("Buka lagi hari ini untuk " + D.nama + "?\n\nBagian mitra dari hari ini ditarik dulu dari saldo mitra (dicatat, tidak dihapus), lalu bisa dibetulkan dan diterima ulang.")) return;
      kirimHari("cabangBuka", {}, "Dibuka lagi. Betulkan angkanya lalu terima ulang.");
    };
  }

  /* ----- Laporan cabang (owner) ----- */
  function geser(iso, n) { var d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function muatLap() {
    var hi = (A.S.data && A.S.data.hariIni) || tanggal(), dari = CP.rentang === "bulan" ? hi.slice(0, 8) + "01" : geser(hi, -(+CP.rentang - 1));
    CP.lapBusy = true;
    A.api("cabangLaporan", { dari: dari, sampai: hi }).then(function (res) {
      CP.lapBusy = false; if (A.sesiHabis(res)) return;
      if (!res.ok) A.toast(res.pesan); else CP.lap = res; A.renderLatar();
    }).catch(gagal(CP, "lapBusy"));
  }
  function viewLaporan(box) {
    if (!CP.lap && !CP.lapBusy) muatLap();
    var h = '<div class="who-k">' + [["7", "7 hari"], ["30", "30 hari"], ["bulan", "Bulan ini"]].map(function (x) { return '<button type="button" data-kcr="' + x[0] + '" class="' + (CP.rentang === x[0] ? "on" : "") + '">' + x[1] + '</button>'; }).join("") + '</div>';
    if (!CP.lap) { box.innerHTML = h + '<p class="hint">Memuat laporan…</p>'; ikatLap(box); return; }
    var R = CP.lap, P = R.pusat || { laku: 0, jual: 0, hak: 0 }, cl = 0, cj = 0, cu = 0;
    R.cabang.forEach(function (c) { cl += c.laku; cj += c.jual; cu += c.untung; });
    h += '<div class="m"><div class="mh"><b class="big">Gabungan</b><span class="hint">' + tgl(R.dari) + ' – ' + tgl(R.sampai) + '</span></div><div class="calc">' +
      '<div class="r"><span>Pusat: laku ' + P.laku + '</span><span>' + rp(P.jual) + '</span></div>' +
      '<div class="r"><span>Semua cabang: laku ' + cl + '</span><span>' + rp(cj) + '</span></div>' +
      '<div class="r tot"><span>Total penjualan (' + (P.laku + cl) + ' pcs)</span><span>' + rp(P.jual + cj) + '</span></div>' +
      '<div class="r"><span>Untung pusat dari pusat</span><span>' + rp(P.jual - P.hak) + '</span></div>' +
      '<div class="r"><span>Untung pusat dari cabang</span><span>' + rp(cu) + '</span></div></div>' +
      '<p class="hint">Penjualan cabang dihitung dari harga jual. Untung dari cabang = setoran cabang − bagian mitra − kresek yang diganti.</p></div>';
    if (!R.cabang.length) h += '<p class="hint">Belum ada data cabang di rentang ini.</p>';
    R.cabang.forEach(function (c) {
      h += '<div class="m"><div class="mh"><b>' + esc(c.nama) + '</b><span class="tag">' + c.hari + ' hari</span></div><div class="calc">' +
        '<div class="r"><span>Dibawa ' + c.bawa + ' · laku ' + c.laku + (c.basi ? ' · basi ' + c.basi : '') + '</span><span>' + (c.bawa ? Math.round(c.laku / c.bawa * 100) + "%" : "") + '</span></div>' +
        '<div class="r"><span>Penjualan</span><span>' + rp(c.jual) + '</span></div>' +
        (c.kresek ? '<div class="r"><span>Kresek diganti pusat</span><span>' + rp(c.kresek) + '</span></div>' : '') +
        '<div class="r"><span>Harus disetor</span><span>' + rp(c.harus) + '</span></div>' +
        '<div class="r"><span>Uang diterima</span><span>' + rp(c.uang) + '</span></div>' +
        (c.selisih ? '<div class="r minus"><span>Selisih uang</span><span>' + rp(c.selisih) + '</span></div>' : '') +
        '<div class="r"><span>Bagian mitra</span><span>' + rp(c.mitra) + '</span></div>' +
        '<div class="r tot"><span>Untung pusat</span><span>' + rp(c.untung) + '</span></div></div>' +
        (c.belum ? '<p class="hint">' + c.belum + ' hari belum diterima.</p>' : '') +
        '<p class="hint" style="margin-top:6px"><b>Per hari</b> · ketuk untuk lihat rincian per mitra</p>' +
        (c.list || []).filter(function (x) { return x.total && x.total.bawa > 0; }).map(function (x) {
          var T = x.total, ok = x.status === "diterima";
          return '<button type="button" class="pr-row" data-kld="' + x.tanggal + '" data-klc="' + c.id + '"><span><b>' + hariTgl(x.tanggal) + '</b><small class="hint"> bawa ' + T.bawa + ' · laku ' + (T.laku || 0) + ' · setor ' + rp(T.harus) + (ok ? ' · uang ' + rp(x.uang) : T.belum ? ' · ' + T.belum + ' sisa belum diisi' : '') + '</small></span><span class="tag ' + (ok ? "ok" : "wt") + '">' + (ok ? "Diterima" : "Berjalan") + '</span></button>';
        }).join("") + '</div>';
    });
    box.innerHTML = h; ikatLap(box);
  }
  function hariTgl(iso) { var HR = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"]; return HR[new Date(iso + "T00:00:00").getDay()] + " " + tgl(iso); }
  function ikatLap(box) {
    box.querySelectorAll("[data-kld]").forEach(function (b) {
      b.onclick = function () {
        var t = b.getAttribute("data-kld"), cid = +b.getAttribute("data-klc");
        CP.cab = cid; CP.tambah = []; CP.q = ""; CP.telat = false; CP.uang = ""; CP.data = null; CP.sub = "hari"; A.S.tab = "cabang";   // dari menu Laporan pindah ke menu Cabang hari itu
        if (A.S.data && A.S.data.tanggal === t) { A.render(); return; }
        if (!A.bukaTanggal(t)) { CP.sub = "lap"; A.S.tab = "lap"; }
      };
    });
    box.querySelectorAll("[data-kcr]").forEach(function (b) { b.onclick = function () { CP.rentang = b.getAttribute("data-kcr"); CP.lap = null; A.render(); }; }); }

  /* ----- Atur cabang (owner): cabang & PIN, harga setor cabang, harga mitra di cabang ----- */
  function muatAtur() {
    CP.aturBusy = true;
    A.api("cabangAtur", {}).then(function (res) {
      CP.aturBusy = false; if (A.sesiHabis(res)) return;
      if (!res.ok) A.toast(res.pesan); else { CP.atur = res; CP.hm = {}; } A.renderLatar();
    }).catch(gagal(CP, "aturBusy"));
  }
  function simpanAtur(isi, pesan, lalu) {
    A.api("cabangKelola", isi).then(function (res) {
      if (A.sesiHabis(res)) return;
      if (!res.ok) { A.toast(res.pesan); return; }
      A.toast(pesan); if (lalu) lalu(res); if (res.pinBaru) CP.pinBaru = { pin: res.pinBaru, nama: isi.c ? isi.c.nama : "", wa: isi.c ? isi.c.wa : "" }; CP.data = null; muatAtur();
    }).catch(function () { A.toast("Tidak ada sinyal. Coba lagi."); });
  }
  function viewAtur(box) {
    if (!CP.atur && !CP.aturBusy) muatAtur();
    if (!CP.atur) { box.innerHTML = '<p class="hint">Memuat…</p>'; return; }
    var R = CP.atur, F = CP.form, h = '';
    if (F) {
      var c = F.id ? R.cabang.filter(function (x) { return x.id === F.id; })[0] : { nama: "", penjaga: "", wa: "", alamat: "", catatan: "", aktif: true, pin: false };
      h += '<div class="m"><b>' + (F.id ? "Ubah cabang" : "Cabang baru") + '</b>' +
        '<input type="text" id="ca-nama" placeholder="Nama cabang, mis. Teh Ani" maxlength="40" value="' + esc(c.nama) + '"><p class="hint">Tampil sebagai "<b>[nama] by Aa Jidun</b>".</p>' +
        '<input type="text" id="ca-penjaga" placeholder="Nama penjaga" maxlength="40" value="' + esc(c.penjaga) + '">' +
        '<input type="text" id="ca-wa" inputmode="tel" placeholder="No WA penjaga" maxlength="20" value="' + esc(c.wa) + '">' +
        '<input type="text" id="ca-alamat" placeholder="Lokasi / alamat" maxlength="120" value="' + esc(c.alamat) + '">' +
        (R.terbatas ? (F.id ? '<label class="tg"><input type="checkbox" id="ca-pinbaru"><span><b>Buat PIN baru</b><small class="hint">' + (c.pin ? 'PIN lama langsung tidak bisa dipakai.' : 'Cabang ini belum punya PIN.') + '</small></span></label>' : '<p class="hint">PIN cabang (6 angka) dibuat otomatis setelah disimpan.</p>') :
        '<input type="text" id="ca-pin" inputmode="numeric" pattern="[0-9]*" placeholder="' + (c.pin ? "PIN baru (kosongkan kalau tidak diganti)" : "PIN cabang 4–6 angka") + '" maxlength="6">') +
        '<p class="hint">PIN ini dipakai penjaga cabang masuk aplikasi. Dia hanya melihat menu cabangnya sendiri.</p>' +
        (F.id ? '<label class="tg"><input type="checkbox" id="ca-aktif"' + (c.aktif ? " checked" : "") + '><span><b>Cabang aktif</b><small class="hint">Kalau dimatikan, PIN cabang ikut mati.</small></span></label>' : '') +
        '<div class="acts"><button type="button" class="pay" id="ca-simpan">Simpan</button><button type="button" class="hold" id="ca-batal">Batal</button></div></div>';
      box.innerHTML = h;
      box.querySelector("#ca-batal").onclick = function () { CP.form = null; A.render(); };
      box.querySelector("#ca-simpan").onclick = function () {
        var v = function (id) { var e = box.querySelector("#" + id); return e ? e.value.trim() : ""; };
        var isi = { nama: v("ca-nama"), penjaga: v("ca-penjaga"), wa: v("ca-wa"), alamat: v("ca-alamat"), catatan: c.catatan || "" }, pin = v("ca-pin");
        if (!isi.nama) { A.toast("Isi nama cabang dulu."); return; }
        if (R.terbatas) { var pb = box.querySelector("#ca-pinbaru"); if (pb && pb.checked) isi.pinBaru = true; }
        else {
          if (pin && !/^\d{4,6}$/.test(pin)) { A.toast("PIN 4–6 angka."); return; }
          if (!F.id && !pin) { A.toast("Isi PIN untuk cabang baru."); return; }
          if (pin) isi.pin = pin;
        }
        if (F.id) isi.aktif = box.querySelector("#ca-aktif").checked;
        simpanAtur(F.id ? { cabang: F.id, c: isi } : { c: isi }, "Cabang " + isi.nama + " disimpan", function () { CP.form = null; });
      };
      return;
    }
    if (CP.pinBaru) {
      var P = CP.pinBaru, teksPin = "PIN aplikasi cabang " + P.nama + ": " + P.pin + "\nMasuk di link aplikasi lapak yang sama, ketik PIN ini.";
      h += '<div class="banner"><b>PIN cabang ' + esc(P.nama) + '</b><p style="font-size:28px;letter-spacing:4px;margin:6px 0"><b>' + esc(P.pin) + '</b></p>' +
        '<p class="hint">Kasih PIN ini ke penjaga cabang. Setelah ditutup, PIN tidak bisa dilihat lagi (bisa buat yang baru).</p><div class="acts">' +
        (P.wa ? '<a class="wa-btn" style="justify-content:center;padding:12px" target="_blank" rel="noopener" href="https://wa.me/' + waNo(P.wa) + '?text=' + encodeURIComponent(teksPin) + '">Kirim ke WA</a>' : '') +
        '<button type="button" class="pay" id="ca-salinpin">Salin</button><button type="button" class="hold" id="ca-tutuppin">Tutup</button></div></div>';
    }
    h += '<div class="m"><div class="mh"><b>Cabang</b><button type="button" class="btn-s" id="ca-baru">+ Cabang baru</button></div>' +
      (R.cabang.length ? R.cabang.map(function (c) {
        return '<div class="tg"><span><b>' + esc(c.nama) + ' by Aa Jidun</b><small class="hint">' + (c.penjaga ? esc(c.penjaga) + " · " : "") + (c.aktif ? (c.pin ? "PIN aktif" : "belum ada PIN") : "tidak aktif") + '</small></span><button type="button" class="btn-s" data-kca="' + c.id + '">Ubah</button></div>';
      }).join("") : '<p class="hint">Belum ada cabang.</p>') + '</div>';
    if (R.terbatas) { box.innerHTML = h + '<p class="hint">Harga setoran cabang diatur owner.</p>'; ikatAturCabang(box); return; }
    h += '<div class="m"><b>Setoran cabang per pcs laku</b><p class="hint">Yang dibayar cabang ke pusat untuk tiap pcs yang laku, menurut harga jual. Kalau harga mitranya lebih tinggi, setoran cabang jadi harga mitra + Rp500 (mitra 9.000 → cabang 9.500). Berlaku mulai hari ini.</p>' +
      R.hargaBayar.map(function (x, i) { return '<div class="step"><span>Harga jual ' + rp(x[0]) + '</span><span></span>' + kotak(x[1], "Setor untuk harga jual " + x[0], 'data-khb="' + i + '"') + '<span></span></div>'; }).join("") +
      '<button type="button" class="pay" id="ca-hb">Simpan setoran cabang</button></div>';
    var berubah = Object.keys(CP.hm).length;
    h += '<div class="m"><b>Harga untuk mitra dari cabang</b><p class="hint">Per pcs laku di cabang. Biasanya sama dengan di pusat. Isi hanya untuk mitra yang minta beda (mis. Pa Rizal: cabang 8.000, pusat tetap 9.000). Berlaku mulai hari ini.</p>' +
      '<input type="search" id="ca-q" placeholder="Cari nomor, nama mitra, atau produk…" value="' + esc(CP.hq || "") + '">' +
      R.mitra.filter(function (m) { var g = dariDaftar(CP, m.gid); return !CP.hq || cocok(m.nama, g ? g.nomor : null, CP.hq); }).slice(0, CP.hq ? 40 : 15).map(function (m) {
        var g = dariDaftar(CP, m.gid), v = CP.hm[m.gid] !== undefined ? CP.hm[m.gid] : (m.khusus ? m.mitra : null);
        return '<div class="step"><span>' + (window.noTagMitra ? window.noTagMitra(g ? g.nomor : null) : '') + esc(m.nama) + (window.ketemuProduk ? window.ketemuProduk(m.nama, CP.hq) : '') + '<small class="hint" style="display:block">pusat ' + rp(m.setor) + ' · cabang setor ' + rp(m.bayar) + '</small></span><span></span>' + kotak(v, "Harga mitra cabang " + m.nama, 'data-khm="' + m.gid + '"') + '<span></span></div>';
      }).join("") + (!CP.hq && R.mitra.length > 15 ? '<p class="hint">Cari dulu untuk mitra lain.</p>' : '') +
      '<label class="tg"><input type="checkbox" id="ca-sep"><span><b>Harga sudah disepakati dengan mitranya</b></span></label>' +
      '<button type="button" class="pay" id="ca-hm"' + (berubah ? "" : " disabled") + '>Simpan harga mitra' + (berubah ? " (" + berubah + ")" : "") + '</button></div>';
    box.innerHTML = h;
    ikatAturCabang(box);
    box.querySelector("#ca-hb").onclick = function () {
      var rows = []; box.querySelectorAll("[data-khb]").forEach(function (i) { var x = R.hargaBayar[+i.getAttribute("data-khb")], n = angka(i.value); if (n != null && n !== x[1]) rows.push([x[0], n]); });
      if (!rows.length) { A.toast("Tidak ada yang berubah."); return; }
      simpanAtur({ hargaBayar: rows }, "Setoran cabang disimpan");
    };
    ikatAngka(box, "[data-khm]", function (i, n) { CP.hm[+i.getAttribute("data-khm")] = n; A.renderLatar(); });
    var q = box.querySelector("#ca-q");
    q.oninput = function () { CP.hq = q.value; var p = q.selectionStart; A.render(); var n = document.getElementById("ca-q"); if (n) { n.focus(); try { n.setSelectionRange(p, p); } catch (e) {} } };
    box.querySelector("#ca-hm").onclick = function () {
      if (!box.querySelector("#ca-sep").checked) { A.toast("Centang dulu: harga sudah disepakati."); return; }
      var rows = Object.keys(CP.hm).map(function (g) { return [+g, CP.hm[g]]; });
      simpanAtur({ hargaMitra: rows }, "Harga mitra cabang disimpan");
    };
  }

  function ikatAturCabang(box) {
    box.querySelector("#ca-baru").onclick = function () { CP.pinBaru = null; CP.form = { id: null }; A.render(); };
    box.querySelectorAll("[data-kca]").forEach(function (b) { b.onclick = function () { CP.pinBaru = null; CP.form = { id: +b.getAttribute("data-kca") }; A.render(); }; });
    var sp = box.querySelector("#ca-salinpin"), tp = box.querySelector("#ca-tutuppin");
    if (sp) sp.onclick = function () { var t = CP.pinBaru ? CP.pinBaru.pin : ""; if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { A.toast("PIN " + t + " tersalin"); }, function () { A.toast("PIN: " + t); }); else A.toast("PIN: " + t); };
    if (tp) tp.onclick = function () { CP.pinBaru = null; A.render(); };
  }
  function waNo(w) { var n = String(w || "").replace(/\D/g, ""); return n.charAt(0) === "0" ? "62" + n.slice(1) : n; }

  window.LapakCabang = { saya: saya, pusat: pusat, laporan: function (box, alat) { A = alat; viewLaporan(box); }, _teks: laporanTeks, reset: function () { CS.data = null; CS.pesan = ""; CS.q = ""; CS.tambah = []; CP.data = null; CP.lap = null; CP.atur = null; CP.pinBaru = null; CP.cab = null; CP.tambah = []; } };
})();

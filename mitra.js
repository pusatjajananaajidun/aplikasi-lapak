/* Laporan mitra (link rahasia ?k=KODE). Data diambil dari server (Supabase).
 * Versi terakhir disimpan di HP supaya langsung tampil, lalu diperbarui di belakang. */
(function () {
  "use strict";
  var K = (new URLSearchParams(location.search).get("k") || "").trim();
  var P_SIMPAN = window.SIMPAN_AWAL || "lapak.";   // awalan data tersimpan di HP (lihat config.js)
  var SIMPAN = P_SIMPAN + "mitra." + K;
  var S = { D: null, tab: null, wi: -1, bln: null, lama: false, pesan: "" };
  // Mode owner: kalau HP ini sedang masuk aplikasi lapak dengan PIN owner, laporan bisa ganti-ganti mitra.
  // HP mitra tidak punya sesi owner, jadi bagi mitra tetap satu link satu orang.
  var SESI = null; try { SESI = JSON.parse(localStorage.getItem(P_SIMPAN + "sesi")); } catch (e) {}
  var OWNER = !!(SESI && SESI.peran === "owner" && SESI.token), O = { list: null, q: "" };
  var HR = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
  var BL = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  var BLP = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

  function rp(n) { return (n < 0 ? "− " : "") + "Rp " + Math.abs(Math.round(n)).toLocaleString("id-ID"); }
  function esc(s) { return (s == null ? "" : String(s)).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }   // kutip ikut diamankan: teks dipakai juga di dalam value="..."
  function tgl(iso) { var p = iso.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function iso(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function pendek(i) { var d = tgl(i); return HR[d.getDay()] + " " + d.getDate(); }
  function panjang(i) { var d = tgl(i); return d.getDate() + " " + BL[d.getMonth()]; }
  function rentang(w) { var a = tgl(w.mulai), b = tgl(w.jumat); return a.getDate() + (a.getMonth() === b.getMonth() ? "" : " " + BL[a.getMonth()]) + "–" + panjang(w.jumat); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  // Baris cabang dari server: "Nama (Produk) · cabang Ibu Neneng (basi 1)"
  function cab(it) { return / · cabang /.test(it.nama); }
  function cabNama(it) { var bg = it.nama.split(" · cabang "); return { dasar: bg[0], cabang: bg[1].replace(/\s*\(basi \d+\)\s*$/, ""), basi: +((bg[1].match(/\(basi (\d+)\)\s*$/) || [0, 0])[1]) }; }
  // Baris selisih harga pesanan dari server: "Nama (Produk) · pesanan Samuel" (rp = selisih, laku kosong)
  function psnB(it) { return / · pesanan /.test(it.nama); }
  function psnTeks(it) { var bg = it.nama.split(" · pesanan "); return produk(bg[0]) + "pesanan " + bg[1] + " · harga pesanan " + (it.rp < 0 ? "lebih murah" : "lebih mahal") + " dari titip"; }
  // Rincian per tempat: "Pusat Bandung Rp … · Cabang Otista Rp …" (per = {nama cabang: rupiah})
  var PUSAT = "Pusat Bandung";
  function namaCab(n) { n = String(n || "").trim(); return /^cabang\b/i.test(n) ? n : "Cabang " + n; }
  function tambahPer(per, it) { var n = namaCab(cabNama(it).cabang); per[n] = (per[n] || 0) + (it.rp || 0); }
  function bagian(jp, per) {
    var k = Object.keys(per || {}); if (!k.length) return "";
    return PUSAT + " " + rp(jp) + k.map(function (n) { return " · " + esc(n) + " " + rp(per[n]); }).join("");
  }
  // Mitra ini pernah titip di cabang? Kalau ya, baris pusat diberi label "Pusat Bandung"
  function adaCab() {
    if (S.D._cab == null) S.D._cab = S.D.minggu.some(function (w) { return w.hari.some(function (h) { return h.item.some(cab); }); });
    return S.D._cab;
  }
  function produk(n) { return S.D.produk.length > 1 ? (n.match(/\(([^)]*)\)\s*$/) || [0, n])[1] + " · " : ""; }

  /* ---------- Hitungan per minggu ---------- */
  function hitung(w) {
    var peta = {}, jual = 0, jc = 0, per = {}, laku = {}, kres = 0, kresItem = {}, pkgPotong = 0;
    w.hari.forEach(function (h) {
      peta[h.iso] = h;
      (h.pack || []).forEach(function (p) { if (p.cara !== "cash") pkgPotong += p.total; });
      h.item.forEach(function (it) {
        if (it.rp != null) { jual += it.rp; if (cab(it)) { jc += it.rp; tambahPer(per, it); } }
        if (cab(it)) return;   // kresek cabang diganti pusat, tidak dihitung ke iuran kresek mitra
        if (it.laku != null) laku[it.nama] = (laku[it.nama] || 0) + it.laku;
        if (h.iso === w.jumat && it.kresek) { kres += it.kresek; kresItem[it.nama] = it.kresek; }
      });
    });
    return { peta: peta, jual: jual, jc: jc, jp: jual - jc, per: per, laku: laku, kres: kres, kresItem: kresItem, pkg: pkgPotong, aktif: w.jumat >= S.D.kresekMulai, selesai: w.jumat <= S.D.hariIni && !!peta[w.jumat] || w.jumat < S.D.hariIni };
  }

  /* ---------- Potongan tampilan ---------- */
  function barisHari(i, h) {
    if (!h) return el("div", "day off", '<span class="d">' + pendek(i) + '</span><span class="q">Tidak setor</span><span class="v">–</span>');
    var frag = document.createDocumentFragment();
    if (!h.item.length) frag.appendChild(el("div", "day off", '<span class="d">' + pendek(i) + '</span><span class="q">Tidak setor</span><span class="v">–</span>'));
    h.item.forEach(function (it, n) {
      var q, cn;
      if (psnB(it)) q = psnTeks(it);
      else if (cab(it)) { cn = cabNama(it); q = namaCab(cn.cabang) + " · " + produk(cn.dasar) + "bawa " + (it.kirim || 0) + " · sisa " + (it.sisa || 0) + (cn.basi ? " · basi " + cn.basi : "") + " · laku " + (it.laku || 0); }
      else q = (adaCab() ? PUSAT + " · " : "") + produk(it.nama) + "kirim " + (it.kirim || 0) + (it.laku == null ? " · sisa belum diinput" : " · sisa " + (it.sisa || 0));
      var v = it.rp == null ? "–" : rp(it.rp) + (S.D.tipe === "cash" && it.status === "Lunas Cash" ? '<span class="tick">✓</span>' : "");
      frag.appendChild(el("div", "day", '<span class="d">' + (n ? "" : pendek(i)) + '</span><span class="q">' + esc(q) + '</span><span class="v">' + v + '</span>'));
    });
    (h.pack || []).forEach(function (p) {
      frag.appendChild(el("div", "day pk", '<span class="d"></span><span class="q">Ambil ' + esc(p.barang) + " · " + p.pack + " pack · " + ({ hari: "dipotong dari setoran hari itu", potong: "dipotong dari setoran berikutnya" }[p.cara] || "bayar cash") + '</span><span class="v">' + rp(p.total) + "</span>"));
    });
    return frag;
  }
  // Sama dengan pembulatan di spreadsheet: di bawah Rp5.000 dibulatkan ke atas ke Rp500, selebihnya ke Rp500 terdekat
  function bulatKresek(x) { return x < 5000 ? Math.ceil(x / 500) * 500 : Math.round(x / 500) * 500; }
  // Nama di arsip lama kadang tanpa "(produk)": pakai ukuran produk yang nama depannya sama
  function ukuranDari(n) {
    if (S.D.ukuran[n]) return S.D.ukuran[n];
    var dasar = function (x) { return x.replace(/\s*\(.*\)\s*$/, ""); }, k = Object.keys(S.D.ukuran).filter(function (x) { return dasar(x) === dasar(n); })[0];
    return k ? S.D.ukuran[k] : { uk: 18, harga: 85 };
  }
  function rincianKresek(c, nominal) {
    var h = "";
    Object.keys(c.laku).forEach(function (n) {
      var u = ukuranDari(n), l = c.laku[n] || 0; if (!l) return;
      h += '<p class="calc">' + esc(produk(n)) + "Ukuran " + u.uk + (u.uk === 26 ? " (menu bento)" : "") + " · " + l + " pcs × Rp" + u.harga + " = Rp" + (l * u.harga).toLocaleString("id-ID") + " → " + rp(nominal ? nominal[n] : bulatKresek(l * u.harga)) + "</p>";
    });
    return h;
  }
  // Golongan yang kreseknya ditanggung Aa (diatur owner di Kelola)
  function ditanggung(n) { return (S.D.kresekPusat || []).indexOf(n) >= 0; }
  function namaProduk(n) { return (n.match(/\(([^)]*)\)\s*$/) || [0, n])[1]; }
  function semuaDitanggung() { var p = S.D.kresekPusat || []; return p.length > 0 && S.D.produk.every(function (n) { return p.indexOf(n) >= 0; }); }
  function infoDitanggung() {
    var p = S.D.kresekPusat || []; if (!p.length) return "";
    return semuaDitanggung() ? "Kresekmu ditanggung Aa, tidak dipotong." : "Kresek " + p.map(namaProduk).join(", ") + " ditanggung Aa, tidak dipotong.";
  }
  function kotakJumat(w, c) {
    var hariIni = w.jumat === S.D.hariIni, kata = hariIni ? "hari ini" : "Jumat itu";
    var b = el("div", "fri"), f = c.peta[w.jumat], h = "<h2>Jumat " + panjang(w.jumat) + " · tutup buku</h2>";
    if (w.jumat > S.D.hariIni) { b.innerHTML = h + '<p class="q">Belum sampai hari Jumat. ' + (semuaDitanggung() ? "" : "Kresek minggu ini dihitung dan dipotong hari Jumat. ") + esc(infoDitanggung()) + '</p>'; return b; }
    var jualJumat = 0, pending = false;
    if (f) f.item.forEach(function (it) {
      if (psnB(it)) { jualJumat += it.rp || 0; h += '<p class="q">' + esc(psnTeks(it) + " · " + rp(it.rp)) + "</p>"; return; }
      if (it.laku == null) pending = true;
      if (it.rp != null) jualJumat += it.rp;
      if (cab(it)) { var cn = cabNama(it); h += '<p class="q">' + esc(namaCab(cn.cabang) + " · " + produk(cn.dasar) + "bawa " + (it.kirim || 0) + " · laku " + (it.laku || 0)) + "</p>"; }
      else if (it.kirim != null) h += '<p class="q">' + esc((adaCab() ? PUSAT + " · " : "") + produk(it.nama) + "kirim " + it.kirim + (it.laku == null ? " · sisa belum diinput" : " · sisa " + (it.sisa || 0) + " · laku " + it.laku)) + "</p>";
    });
    if (f) (f.pack || []).forEach(function (p) { h += '<p class="q">Ambil ' + esc(p.barang) + " · " + p.pack + " pack · " + rp(p.total) + ({ hari: " · dipotong dari setoran hari itu", potong: " · dipotong dari setoran berikutnya" }[p.cara] || " · cash") + "</p>"; });
    var setor = f && f.item.some(function (it) { return it.kirim != null; });
    if (!setor) h += '<p class="q">Tidak setor</p>';
    else h += '<div class="row"><span>Penjualan ' + kata + '</span><span>' + rp(jualJumat) + "</span></div>";
    if (c.jc) h += '<div class="row"><span>Seminggu di ' + PUSAT + '</span><span>' + rp(c.jp) + '</span></div>' + Object.keys(c.per).map(function (n) { return '<div class="row"><span>Seminggu di ' + esc(n) + '</span><span>' + rp(c.per[n]) + "</span></div>"; }).join("");
    if (S.D.tipe === "transfer") h += '<div class="row"><span>Penjualan seminggu</span><span>' + rp(c.jual) + "</span></div>";
    if (!c.aktif) {
      // Minggu sebelum iuran kresek berlaku: tampilkan sebagai gambaran saja, tidak dipotong
      var gamb = Object.keys(c.laku).reduce(function (a, n) { var u = ukuranDari(n); return a + (c.laku[n] ? bulatKresek(c.laku[n] * u.harga) : 0); }, 0);
      if (gamb) h += '<div class="row"><span>Kresek minggu itu (gambaran)</span><span>' + rp(gamb) + "</span></div>" + rincianKresek(c) +
        '<p class="note">Kresek minggu itu masih ditanggung Aa, tidak dipotong. Ini gambaran iuran kresekmu per minggu.</p>';
    }
    else if (pending) h += '<p class="q">Kresek muncul setelah rekap jam 13.00 selesai.</p>';
    else {
      var tg = {}, tgRp = 0;
      Object.keys(c.laku).forEach(function (n) { if (c.laku[n] > 0 && !c.kresItem[n] && ditanggung(n)) { tg[n] = c.laku[n]; tgRp += bulatKresek(c.laku[n] * ukuranDari(n).harga); } });
      if (c.kres || !tgRp) {
        h += '<div class="row minus"><span>Kresek minggu ini</span><span>' + rp(-c.kres) + "</span></div>";
        h += rincianKresek({ laku: Object.keys(c.kresItem).reduce(function (a, n) { a[n] = c.laku[n] || 0; return a; }, {}) }, c.kresItem);
      }
      if (tgRp) h += '<div class="row"><span>Kresek ditanggung Aa</span><span>' + rp(tgRp) + "</span></div>" + rincianKresek({ laku: tg }) +
        '<p class="note">' + (c.kres ? "Kresek " + Object.keys(tg).map(namaProduk).join(", ") + " ditanggung Aa" : "Kresek minggu ini ditanggung Aa") + ", tidak dipotong dari setoranmu.</p>";
    }
    if (S.D.tipe === "transfer") {
      h += '<div class="row tot"><span>' + (w.transfer ? "Ditransfer" : "Akan ditransfer") + "</span><span>" + rp(c.jual - c.kres) + (w.transfer ? ' <span class="tick">✓</span>' : "") + "</span></div>";
    } else if (setor && !pending) {
      var bersih = jualJumat - c.kres;
      h += bersih >= 0 ? '<div class="row tot"><span>Dibayar ' + kata + '</span><span>' + rp(bersih) + (f.item.some(function (it) { return it.status === "Lunas Cash"; }) ? ' <span class="tick">✓</span>' : "") + "</span></div>"
                       : '<p class="note">Kresek ' + rp(-bersih) + " dipotong dari setoran berikutnya.</p>";
    } else if (!setor && c.kres) h += '<p class="note">Kresek ' + rp(c.kres) + " dipotong dari setoran berikutnya.</p>";
    b.innerHTML = h; return b;
  }
  function ringkas(w, c) {
    if (S.D.tipe === "transfer") return el("div", "sum", "<small>" + (w.transfer ? "Ditransfer" : "Akan ditransfer") + "</small><b>" + rp(c.jual - c.kres) + '</b><span class="st">' + (w.transfer ? "Sudah ditransfer ✓" : "Ditransfer hari Jumat " + panjang(w.jumat)) + (c.jc ? "<br>" + bagian(c.jp, c.per) : "") + "</span>");
    var st = (!c.aktif ? "Kresek masih ditanggung Aa" : semuaDitanggung() ? "Kresek ditanggung Aa" : c.selesai ? "Sudah termasuk potongan kresek" : "Kresek dipotong hari Jumat") +
      (c.pkg ? " · packaging diambil " + rp(c.pkg) + " (dipotong dari setoran)" : "") + (c.jc ? "<br>" + bagian(c.jp, c.per) : "");
    return el("div", "sum", "<small>Penjualan " + (w.jumat >= S.D.hariIni ? "minggu ini" : "minggu itu") + "</small><b>" + rp(c.jual - (c.selesai ? c.kres : 0)) + '</b><span class="st">' + st + "</span>");
  }

  /* ---------- Grafik laku per hari: SVG biasa, tanpa library, dari angka yang sama dengan tabel ---------- */
  function lakuHari(h) {
    var p = 0, c = 0, ada = false;
    if (h) h.item.forEach(function (it) { if (psnB(it) || it.laku == null) return; ada = true; if (cab(it)) c += it.laku; else p += it.laku; });
    return { p: Math.max(0, p), c: Math.max(0, c), ada: ada };
  }
  function titikHari(i, h, nanti) { var l = lakuHari(h), d = tgl(i); l.hr = HR[d.getDay()]; l.tg = d.getDate(); l.iso = i; l.nanti = !!nanti; l.nama = pendek(i); return l; }
  // Rentang panjang (lebih dari 31 hari): dijumlah per minggu Sabtu–Jumat supaya batangnya tidak terlalu tipis
  function perMinggu(T) {
    var out = [], k = {};
    T.forEach(function (t) {
      var d = tgl(t.iso); d.setDate(d.getDate() - (d.getDay() + 1) % 7); var s = iso(d);
      if (!k[s]) { k[s] = { p: 0, c: 0, ada: false, hr: "", tg: d.getDate(), bl: BL[d.getMonth()], nama: "minggu " + panjang(s) }; out.push(k[s]); }
      k[s].p += t.p; k[s].c += t.c; k[s].ada = k[s].ada || t.ada;
    });
    return out;
  }
  function grafik(T, judul) {
    var n = T.length, tot = T.map(function (t) { return t.p + t.c; }), maks = Math.max.apply(null, tot.concat([0]));
    if (!n || !maks) return null;   // belum ada yang laku: tidak usah tampil grafik kosong
    var adaC = T.some(function (t) { return t.c > 0; }), dua = n <= 8, nilai = n <= 14;
    var W = 320, atas = nilai ? 16 : 6, bawah = dua ? 30 : 16, tinggi = 120, H = atas + tinggi + bawah, slot = W / n, lb = Math.min(34, slot * 0.64), lompat = Math.ceil(n / 10);
    var top = 0; tot.forEach(function (v, i) { if (v > tot[top]) top = i; });
    var g = '<line class="gs" x1="0" x2="' + W + '" y1="' + (atas + tinggi + .5) + '" y2="' + (atas + tinggi + .5) + '"/>';
    T.forEach(function (t, i) {
      var x = i * slot + (slot - lb) / 2, cx = (i * slot + slot / 2).toFixed(1), hp = t.p / maks * tinggi, hc = t.c / maks * tinggi, y0 = atas + tinggi;
      if (t.nanti) g += '<rect class="nanti" x="' + x.toFixed(1) + '" y="' + (y0 - 3) + '" width="' + lb.toFixed(1) + '" height="3" rx="1.5"/>';
      if (hp) g += '<rect class="bp" x="' + x.toFixed(1) + '" y="' + (y0 - hp).toFixed(1) + '" width="' + lb.toFixed(1) + '" height="' + hp.toFixed(1) + '" rx="2"/>';
      if (hc) g += '<rect class="bc" x="' + x.toFixed(1) + '" y="' + (y0 - hp - hc).toFixed(1) + '" width="' + lb.toFixed(1) + '" height="' + hc.toFixed(1) + '" rx="2"/>';
      if (nilai && tot[i]) g += '<text class="tv" x="' + cx + '" y="' + (y0 - hp - hc - 4).toFixed(1) + '" text-anchor="middle">' + tot[i] + '</text>';
      if (dua) g += '<text class="tx' + (i === top ? " top" : "") + '" x="' + cx + '" y="' + (y0 + 13) + '" text-anchor="middle">' + (t.hr || t.bl) + '</text><text class="tx' + (i === top ? " top" : "") + '" x="' + cx + '" y="' + (y0 + 26) + '" text-anchor="middle">' + t.tg + '</text>';
      else if (i % lompat === 0 || i === top) g += '<text class="tx' + (i === top ? " top" : "") + '" x="' + cx + '" y="' + (y0 + 13) + '" text-anchor="middle">' + t.tg + '</text>';
    });
    var kata = T.filter(function (t, i) { return tot[i]; }).map(function (t) { return t.nama + " " + (t.p + t.c) + " pcs"; }).join(", ");
    var b = el("div", "box gr", '<div class="gr-h"><p class="lbl">' + judul + '</p><small>Paling ramai: <b>' + esc(T[top].nama) + " · " + tot[top] + " pcs</b></small></div>" +
      '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(judul + ": " + kata) + '">' + g + "</svg>" +
      (adaC ? '<div class="gr-k"><span><i class="kp"></i>' + PUSAT + '</span><span><i class="kc"></i>Cabang</span></div>' : ""));
    return b;
  }
  function grafikMinggu(w, c) {
    var T = [], d = tgl(w.mulai);
    for (var k = 0; k < 7; k++, d.setDate(d.getDate() + 1)) { var i = iso(d); T.push(titikHari(i, c.peta[i], i > S.D.hariIni)); }
    return grafik(T, "Laku per hari");
  }

  /* ---------- Tab ---------- */
  function viewMinggu(v) {
    var W = S.D.minggu; if (S.wi < 0) S.wi = W.length - 1;
    var w = W[S.wi], c = hitung(w), akhir = S.wi === W.length - 1;
    var nav = el("div", "nav", '<button type="button" aria-label="Minggu sebelumnya">‹</button><div><b>' + rentang(w) + "</b><small>" + (akhir ? "Minggu ini" : "Minggu lalu") + '</small></div><button type="button" aria-label="Minggu berikutnya">›</button>');
    var bs = nav.querySelectorAll("button"); bs[0].disabled = S.wi === 0; bs[1].disabled = akhir;
    bs[0].onclick = function () { S.wi--; render(); }; bs[1].onclick = function () { S.wi++; render(); };
    var box = el("div", "box"), d = tgl(w.mulai), akhirHari = w.jumat > S.D.hariIni ? S.D.hariIni : iso(new Date(tgl(w.jumat).getTime() - 864e5));
    box.appendChild(el("p", "lbl", pendek(w.mulai).split(" ")[0] + "–Kamis"));
    var ada = false;
    for (; iso(d) <= akhirHari && iso(d) < w.jumat; d.setDate(d.getDate() + 1)) { box.appendChild(barisHari(iso(d), c.peta[iso(d)])); ada = true; }
    if (!ada) box.appendChild(el("p", "q", "Belum ada hari yang lewat di minggu ini."));
    var gr = grafikMinggu(w, c);
    v.append(nav, ringkas(w, c));
    if (gr) v.appendChild(gr);
    v.append(box, kotakJumat(w, c));
  }
  function viewHari(v) {
    var w = S.D.minggu[S.D.minggu.length - 1], c = hitung(w), hi = S.D.hariIni;
    if (hi === w.jumat) { v.appendChild(kotakJumat(w, c)); return; }
    var box = el("div", "box"); box.appendChild(el("p", "lbl", "Hari ini · " + panjang(hi)));
    if (hi < w.mulai || hi > w.jumat) box.appendChild(el("p", "q", "Belum ada data hari ini."));
    else {
      var h = c.peta[hi];
      if (!h) box.appendChild(el("p", "q", "Belum ada setoran tercatat hari ini. Kalau sudah setor, rekap muncul setelah jam 13.00."));
      else box.appendChild(barisHari(hi, h));
    }
    v.append(box, el("p", "foot", "Penjualan minggu ini sejauh ini: " + rp(c.jual) + (c.jc ? " (" + bagian(c.jp, c.per) + ")" : "")));
  }
  function viewBulan(v) {
    var W = S.D.minggu, kunci = [];
    W.forEach(function (w) { var k = w.jumat.slice(0, 7); if (kunci.indexOf(k) < 0) kunci.push(k); });
    if (!S.bln || kunci.indexOf(S.bln) < 0) S.bln = kunci[kunci.length - 1];
    var bi = kunci.indexOf(S.bln), p = S.bln.split("-"), nama = BLP[+p[1] - 1] + " " + p[0];
    var nav = el("div", "nav", '<button type="button" aria-label="Bulan sebelumnya">‹</button><div><b>' + nama + '</b><small>Minggu masuk ke bulan hari Jumat-nya</small></div><button type="button" aria-label="Bulan berikutnya">›</button>');
    var bs = nav.querySelectorAll("button"); bs[0].disabled = bi === 0; bs[1].disabled = bi === kunci.length - 1;
    bs[0].onclick = function () { S.bln = kunci[bi - 1]; render(); }; bs[1].onclick = function () { S.bln = kunci[bi + 1]; render(); };
    var box = el("div", "box", '<p class="lbl">Per minggu · pencet untuk lihat rincian harian</p>'), tj = 0, tk = 0, tc = 0, tper = {};
    W.forEach(function (w, i) {
      if (w.jumat.slice(0, 7) !== S.bln) return;
      var c = hitung(w), k = c.selesai ? c.kres : 0; tj += c.jual; tk += k; tc += c.jc; Object.keys(c.per).forEach(function (n) { tper[n] = (tper[n] || 0) + c.per[n]; });
      var b = el("button", "wk", "<span>" + rentang(w) + '</span><span class="v">' + rp(c.jual - k) + '</span><span class="q">Penjualan ' + rp(c.jual) + (c.aktif ? " · kresek " + rp(-k) : " · belum ada kresek") + (c.jc ? " · " + PUSAT + " " + rp(c.jp) + Object.keys(c.per).map(function (n) { return " · " + esc(n) + " " + rp(c.per[n]); }).join("") : "") + '</span><span class="go">Rincian ›</span>');
      b.type = "button"; b.onclick = function () { S.wi = i; S.tab = "minggu"; render(); };
      box.appendChild(b);
    });
    v.append(nav, el("div", "sum", "<small>" + (S.D.tipe === "transfer" ? "Diterima " : "Penjualan bersih ") + nama + "</small><b>" + rp(tj - tk) + '</b><span class="st">Penjualan ' + rp(tj) + " · kresek " + rp(-tk) + (tc ? "<br>" + bagian(tj - tc, tper) : "") + "</span>"), box);
  }

  /* ---------- Pilih tanggal: laporan dari tanggal berapa sampai tanggal berapa, plus nota pembayaran ---------- */
  function semuaHari() { var m = {}; S.D.minggu.forEach(function (w) { w.hari.forEach(function (h) { m[h.iso] = h; }); }); return m; }
  function tambahHari(i, n) { var d = tgl(i); d.setDate(d.getDate() + n); return iso(d); }
  function tglR(a, b) {
    var x = tgl(a), y = tgl(b);
    if (a === b) return panjang(b);
    return x.getDate() + (x.getMonth() !== y.getMonth() ? " " + BL[x.getMonth()] : "") + "–" + panjang(b);
  }
  function dibayarPada(isoHari) {   // nota yang mencakup hari ini (kalau ada)
    return (S.D.bayar || []).filter(function (b) { return (b.hari || []).some(function (h) { return h.tanggal === isoHari && (!h.ket || h.ket === "sebagian"); }); })[0];
  }
  function viewTanggal(v) {
    var hi = S.D.hariIni, awal = S.D.minggu[0].mulai;
    if (!S.rDari) {   // awal: minggu terakhir yang ada datanya (Sabtu–Jumat)
      var wl = S.D.minggu[S.D.minggu.length - 1];
      S.rDari = wl.mulai; S.rSampai = wl.hari.length ? wl.hari[wl.hari.length - 1].iso : hi;
    }
    if (S.rDari < awal) S.rDari = awal;
    var frm = el("div", "rng", '<label>Dari<input type="date" min="' + awal + '" max="' + hi + '" value="' + S.rDari + '"></label><label>Sampai<input type="date" min="' + awal + '" max="' + hi + '" value="' + S.rSampai + '"></label>');
    var ins = frm.querySelectorAll("input");
    ins[0].onchange = ins[1].onchange = function () {
      if (!ins[0].value || !ins[1].value) return;
      if (ins[0].value > ins[1].value) { ins[1].value = ins[0].value; }
      S.rDari = ins[0].value; S.rSampai = ins[1].value; render();
    };
    var peta = semuaHari(), box = el("div", "box"), jual = 0, jcab = 0, rper = {}, kres = 0, pkg = 0, kresList = [], ada = false;
    var T = [];
    for (var d = S.rDari; d <= S.rSampai; d = tambahHari(d, 1)) {
      var h = peta[d];
      T.push(titikHari(d, h));
      if (h) {
        ada = true; box.appendChild(barisHari(d, h));
        h.item.forEach(function (it) { if (it.rp != null) { jual += it.rp; if (cab(it)) { jcab += it.rp; tambahPer(rper, it); } } });
        (h.pack || []).forEach(function (p) { if (p.cara !== "cash") pkg += p.total; });
        if (tgl(d).getDay() === 5 && d >= S.D.kresekMulai) { var k = h.item.reduce(function (a, it) { return a + (it.kresek || 0); }, 0); if (k) { kres += k; kresList.push([d, k]); } }
        var b = dibayarPada(d); if (b) box.appendChild(el("div", "day pk", '<span class="d"></span><span class="q">Sudah dibayar · nota #' + b.id + '</span><span class="v"><span class="tick">✓</span></span>'));
      }
    }
    if (!ada) box.appendChild(el("p", "q", "Tidak ada setoran di tanggal itu."));
    var st = (kres ? "Kresek " + kresList.map(function (k) { return "Jumat " + panjang(k[0]) + " " + rp(-k[1]); }).join(", ") : "Tidak ada Jumat (tutup buku kresek) di tanggal ini") + (pkg ? " · packaging " + rp(-pkg) : "");
    var sum = el("div", "sum", "<small>Penjualan " + tglR(S.rDari, S.rSampai) + "</small><b>" + rp(jual) + '</b><span class="st">' + st + (kres || pkg ? "<br>Setelah potongan " + rp(jual - kres - pkg) : "") + (jcab ? "<br>" + bagian(jual - jcab, rper) : "") + "</span>");
    var gr = T.length > 1 ? (T.length > 31 ? grafik(perMinggu(T), "Laku per minggu") : grafik(T, "Laku per hari")) : null;
    v.append(frm, sum);
    if (gr) v.appendChild(gr);
    v.appendChild(box);
    var B = (S.D.bayar || []).filter(function (b) { return b.sampai >= S.rDari && b.dari <= S.rSampai; });
    v.appendChild(kotakBayar(B.length ? B : (S.D.bayar || []).slice(0, 5), B.length ? "Pembayaran di tanggal ini" : "Pembayaran terakhir"));
  }
  function kotakBayar(L, judul) {
    var b = el("div", "fri", "<h2>" + judul + "</h2>");
    if (!L.length) { b.appendChild(el("p", "q", "Belum ada nota pembayaran.")); return b; }
    L.forEach(function (x) {
      var buka = S.nota === x.id, w = el("div", "nota");
      var h = '<button type="button" class="wk"><span>Nota #' + x.id + " · " + tglR(x.dari, x.sampai) + '</span><span class="v">' + rp(x.total) + ' <span class="tick">✓</span></span><span class="q">Dibayar lewat ' + esc(String(x.lewat).toLowerCase()) + " · " + esc(x.waktu.slice(8, 10) + " " + BL[+x.waktu.slice(5, 7) - 1] + " " + x.waktu.slice(11)) + '</span><span class="go">' + (buka ? "Tutup" : "Rincian ›") + "</span></button>";
      if (buka) {
        (x.hari || []).filter(function (d) { return !d.ket || d.ket === "sebagian"; }).forEach(function (d) {
          h += '<div class="row"><span>' + pendek(d.tanggal) + (S.D.produk.length > 1 ? " · " + esc(produk(d.nama).replace(/ · $/, "")) : "") + ": kirim " + (d.kirim || 0) + ", sisa " + (d.sisa == null ? 0 : d.sisa) + ", laku " + (d.laku || 0) + "</span><span>" + rp(d.hak) + "</span></div>";
        });
        h += '<div class="row"><b>Penjualan</b><b>' + rp(x.penjualan) + "</b></div>";
        (x.minggu || []).forEach(function (m) { if (m.pilih && m.sisa > 0) h += '<div class="row minus"><span>Kresek ' + tglR(m.mulai, m.jumat) + "</span><span>" + rp(-m.sisa) + "</span></div>"; });
        if (x.packaging) h += '<div class="row minus"><span>Packaging</span><span>' + rp(-x.packaging) + "</span></div>";
        if (x.sebagian) h += '<div class="row minus"><span>Sudah dibayar sebelumnya</span><span>' + rp(-x.sebagian) + "</span></div>";
        h += '<div class="row tot"><span>Dibayar</span><span>' + rp(x.total) + "</span></div>";
        var tunda = (x.minggu || []).filter(function (m) { return !m.pilih && m.sisa > 0; });
        if (tunda.length) h += '<p class="note">Kresek ' + tunda.map(function (m) { return tglR(m.mulai, m.jumat); }).join(", ") + " belum dipotong di nota ini, nanti dipotong di pembayaran berikutnya.</p>";
      }
      w.innerHTML = h; w.querySelector("button").onclick = function () { S.nota = buka ? null : x.id; render(); };
      b.appendChild(w);
    });
    return b;
  }

  function render() {
    renderIsi();
    if (OWNER) { var a = document.getElementById("app"); a.insertBefore(barOwner(), a.firstChild); }
  }
  function barOwner() {
    var d = el("div", "own", '<div class="own-h"><b>Mode owner</b><small>' + (O.list ? O.list.length + " mitra" : "memuat daftar…") + '</small></div><input type="search" id="o-q" placeholder="Cari nomor, nama mitra, atau produk…" autocomplete="off" aria-label="Cari mitra lain"><div class="own-l"></div>');
    var inp = d.querySelector("input"), l = d.querySelector(".own-l");
    var isi = function () {
      var q = O.q.trim().toLowerCase(), no = q.match(/^(?:no\.?\s*|#)?(\d{1,4})$/), W = q.split(/\s+/);
      // nomor persis, atau semua kata ada di nama mitra / produknya
      var L = (O.list || []).filter(function (m) { var t = (m.nama + " " + m.produk).toLowerCase(); return q && (no && m.nomor != null ? +m.nomor === +no[1] : W.every(function (w) { return t.indexOf(w) >= 0; })); }).slice(0, 8);
      l.innerHTML = L.map(function (m) { return '<button type="button" data-k="' + esc(m.kode) + '"' + (m.kode === K ? ' class="on"' : "") + '><b>' + (m.nomor != null ? "No. " + m.nomor + " · " : "") + esc(m.nama) + '</b>' + (m.produk ? "<small>" + esc(m.produk) + "</small>" : "") + "</button>"; }).join("") ||
        (q ? '<p class="q">Tidak ketemu. Coba nomor, nama, atau produknya.</p>' : "");
      l.querySelectorAll("[data-k]").forEach(function (b) { b.onclick = function () { ganti(b.dataset.k); }; });
    };
    inp.value = O.q; inp.oninput = function () { O.q = inp.value; isi(); }; isi();
    return d;
  }
  function ganti(kode) {
    K = kode; SIMPAN = P_SIMPAN + "mitra." + K; O.q = "";
    S.D = null; S.pesan = ""; S.wi = -1; S.tab = null; S.rDari = S.rSampai = null; S.nota = null; S.hitung = false; S.lama = false;
    try { history.replaceState(null, "", "?k=" + encodeURIComponent(K)); } catch (e) {}
    window.scrollTo(0, 0); render(); muat();
  }
  function muatDaftar() {
    try { O.list = JSON.parse(localStorage.getItem(P_SIMPAN + "mitra.daftar")); } catch (e) {}
    window.kirimAPI({ aksi: "kelolaData", token: SESI.token })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (res.err === "sesi") { OWNER = false; render(); return; }
        if (!res.ok) return;
        var per = {}, L = [];
        res.mitra.forEach(function (m) {
          if (!m.kode) return;
          var orang = m.nama.replace(/\s*\(.*\)\s*$/, ""), pr = (m.nama.match(/\(([^)]*)\)\s*$/) || [])[1] || "";
          if (!per[m.kode]) { per[m.kode] = { kode: m.kode, nama: orang, nomor: m.nomor, produk: "" }; L.push(per[m.kode]); }
          if (pr) per[m.kode].produk += (per[m.kode].produk ? ", " : "") + pr;
        });
        L.sort(function (a, b) { return a.nama.localeCompare(b.nama); });
        O.list = L; try { localStorage.setItem(P_SIMPAN + "mitra.daftar", JSON.stringify(L)); } catch (e) {}
        render();
        // semua produk tiap mitra dari katalog (di atas baru yang tertulis di nama)
        return window.kirimAPI({ aksi: "produk", token: SESI.token }).then(function (r) { return r.json(); }).then(function (k) {
          if (!k.ok) return;
          L.forEach(function (m) { k.produk.forEach(function (x) { if (x.mitra === m.nama && x.status !== "Berhenti" && (", " + m.produk + ", ").toLowerCase().indexOf(", " + x.produk.toLowerCase() + ", ") < 0) m.produk += (m.produk ? ", " : "") + x.produk; }); });
          try { localStorage.setItem(P_SIMPAN + "mitra.daftar", JSON.stringify(L)); } catch (e) {}
        });
      }).catch(function () {});
  }
  function renderIsi() {
    var a = document.getElementById("app"); a.innerHTML = "";
    // Sebelum data datang: kerangka laporan berkilau (bukan tulisan "Memuat…"), supaya terasa cepat
    if (!S.D && !S.pesan) {
      a.innerHTML = '<header class="band"><img src="logo-putih.png" alt="Pusat Jajanan Aa Jidun"><div><div class="sk" style="width:140px;height:20px;background:rgba(255,255,255,.35)"></div><p>Menyiapkan laporanmu…</p></div></header>' +
        '<div class="tabs"><span class="sk" style="height:40px"></span><span class="sk" style="height:40px"></span><span class="sk" style="height:40px"></span><span class="sk" style="height:40px"></span></div>' +
        '<div class="sum"><small>Penjualan minggu ini</small><div class="sk" style="width:60%;height:34px;background:rgba(255,255,255,.35)"></div></div>' +
        '<div class="box"><div class="sk" style="height:16px;width:40%"></div><div class="sk" style="height:44px"></div><div class="sk" style="height:44px"></div><div class="sk" style="height:44px"></div></div>';
      return;
    }
    if (!S.D) { a.appendChild(el("div", "err", "<h1>Laporan Mitra</h1><p class=\"q\">" + esc(S.pesan) + "</p>")); return; }
    a.appendChild(el("header", "band", '<img src="logo-putih.png" alt="Pusat Jajanan Aa Jidun"><div><h1>' + esc(S.D.nama) + "</h1><p>" + (S.D.tipe === "transfer" ? "dibayar transfer tiap Jumat" : "dibayar cash tiap hari") + "</p>" + (S.D.nomor == null ? "" : '<p class="no">Nomor mitra kamu: ' + esc(S.D.nomor) + "</p>") + "</div>"));
    if (S.lama) a.appendChild(el("p", "note", "Tidak ada sinyal. Ini data terakhir yang tersimpan di HP."));
    // Mitra cash dibayar tiap hari, jadi langsung buka "Hari ini"; mitra transfer buka "Mingguan"
    if (!S.tab) S.tab = S.D.tipe === "cash" ? "hari" : "minggu";
    var tabs = el("div", "tabs", '<button class="tab" type="button" data-t="hari">Hari ini</button><button class="tab" type="button" data-t="minggu">Mingguan</button><button class="tab" type="button" data-t="bulan">Bulanan</button><button class="tab" type="button" data-t="tgl">Tanggal</button>');
    tabs.setAttribute("role", "tablist");
    tabs.querySelectorAll(".tab").forEach(function (t) {
      t.setAttribute("role", "tab"); t.setAttribute("aria-selected", t.dataset.t === S.tab);
      t.onclick = function () { S.tab = t.dataset.t; if (S.tab === "minggu") S.wi = S.D.minggu.length - 1; render(); };
    });
    a.appendChild(tabs);
    if (!S.D.minggu.length) { a.appendChild(el("div", "err", '<p class="q">Belum ada penjualan tercatat.</p>')); return; }
    var v = el("div"); v.style.cssText = "display:flex;flex-direction:column;gap:14px";
    if (S.tab === "hari") viewHari(v); else if (S.tab === "bulan") viewBulan(v); else if (S.tab === "tgl") viewTanggal(v); else viewMinggu(v);
    a.append(v, el("p", "foot", "Rincian ini khusus untukmu. Ada yang kurang tepat? Kabari Aa ya."));
    if (!S.hitung) { S.hitung = true; hitungNaik(a.querySelector(".sum b")); }
  }
  // Angka total "berlari" dari 0 sekali saja waktu laporan pertama tampil
  function hitungNaik(b) {
    if (!b || !window.requestAnimationFrame || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var akhir = b.textContent, n = Number(akhir.replace(/[^\d]/g, "")), neg = akhir.indexOf("−") >= 0 || akhir.indexOf("-") >= 0, t0 = null;
    if (!n) return;
    (function f(t) {
      t0 = t0 || t; var k = Math.min(1, (t - t0) / 700), x = Math.round(n * (1 - Math.pow(1 - k, 3)));
      b.textContent = k < 1 ? (neg ? "− " : "") + "Rp " + x.toLocaleString("id-ID") : akhir;
      if (k < 1) requestAnimationFrame(f);
    })(performance.now());
  }

  function muat() {
    if (!K) { S.pesan = OWNER ? "Pilih mitra lewat kotak cari di atas." : "Link tidak lengkap. Minta link laporan ke Aa."; render(); return; }
    try { var lama = JSON.parse(localStorage.getItem(SIMPAN)); if (lama) { S.D = lama; render(); } } catch (e) {}
    var kodeMinta = K;
    window.kirimAPI({ aksi: "mitra", k: K })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (kodeMinta !== K) return;   // owner sudah ganti mitra lain
        if (!res.ok) { S.D = null; S.pesan = res.pesan; try { localStorage.removeItem(SIMPAN); } catch (e) {} render(); return; }
        var pindah = !S.D; S.D = res; S.lama = false; if (pindah) S.wi = -1;
        try { localStorage.setItem(SIMPAN, JSON.stringify(res)); } catch (e) {}
        render();
      })
      .catch(function () { if (S.D) { S.lama = true; } else S.pesan = "Tidak ada sinyal. Coba buka lagi nanti."; render(); });
  }
  render(); muat(); if (OWNER) muatDaftar();
  window.__mitra = S; // untuk uji coba
})();

/**
 * Penghubung Aplikasi Lapak <-> Google Sheets (Pusat Jajanan Aa Jidun).
 * Dipasang sebagai Web App: Execute as "Me", Who has access "Anyone".
 * Semua permintaan dari aplikasi masuk lewat doPost dengan body JSON (Content-Type text/plain).
 *
 * Yang dibaca/ditulis:
 * - File laporan minggu berjalan (nama mengandung "Laporan", format Google Sheets, di folder FOLDER_ID).
 *   Sheet harian bernama "Senin (23 Nov)" dst. Kolom: B nama, D harga setor, F kirim, G sisa,
 *   H laku, L saldo kemarin, M tagihan, N status bayar, R kresek minggu ini (khusus Jumat).
 * - File "Portal Mitra" (PORTAL_ID): sheet "Petugas" (PIN), "Ukuran Kresek", "Log Aplikasi".
 */

var FOLDER_ID = '129y8a01HANR5ZQc3IMkz_qhV8GcX8aci';   // folder DATA USAHA PUSAT JAJANAN AA JIDUN
var SISA_WAJIB_MULAI = '2026-11-28'; // shortcut: tanggal mulai aplikasi dipakai; sebelum ini sisa kosong dianggap habis
var PORTAL_ID = '1FSW9gXAkP1SYmI4_LwOidw-e4TMO7X1M_WV6EbWC-OM'; // file Portal Mitra
var KRESEK_MULAI = '2026-12-04';                       // tutup buku pertama dengan iuran kresek
var HARGA_KRESEK = { 15: 65, 18: 85, 24: 125, 26: 155 };   // cadangan; harga yang dipakai diatur di sheet Ukuran Kresek (kolom D-E)
var UKURAN_DEFAULT = 18;
var HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
var BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
var BARIS_AWAL = 4, BARIS_AKHIR = 103;

function doGet() { return json_({ ok: true, app: 'aplikasi-lapak' }); }

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents || '{}');
    if (req.aksi === 'login') return json_(login_(String(req.pin || ''), req.perangkat));
    if (req.aksi === 'mitra') return json_(mitra_(String(req.k || '')));
    // Form pesanan untuk pembeli (tanpa PIN): kirim pesanan, dan ambil info pembayaran untuk ditampilkan
    if (req.aksi === 'formInfo') return json_({ ok: true, infoBayar: PropertiesService.getScriptProperties().getProperty('infoBayar') || '' });
    if (req.aksi === 'pesanForm') {
      var lf = LockService.getScriptLock(); lf.waitLock(20000);
      try { return json_(pesanForm_(req)); } finally { lf.releaseLock(); }
    }   // laporan mitra: pakai kode rahasia, tanpa PIN
    var sesi = sesi_(req.token);
    if (!sesi) return json_({ ok: false, err: 'sesi', pesan: 'Sesi habis, masuk lagi pakai PIN.' });
    if (req.aksi === 'hari') return json_(hari_(sesi, req.tanggal));
    if (req.aksi === 'simpan') return json_(simpan_(sesi, req.ops || []));
    if (req.aksi === 'riwayat') return json_(riwayatMitra_(sesi, req));
    if (req.aksi === 'kas') return json_(kasData_(sesi, req.tanggal));
    if (req.aksi === 'kasCek') return json_(kasCek_(sesi, req.tanggal));
    if (req.aksi === 'kasSet' || req.aksi === 'keluarSet' || req.aksi === 'keluarHapus') {
      var lq = LockService.getScriptLock(); lq.waitLock(20000);
      try { return json_(kasSimpan_(sesi, req)); } finally { lq.releaseLock(); }
    }
    if (req.aksi === 'pesanan') return json_(pesananData_());
    if (req.aksi === 'kresek') return json_(kresekStok_());
    if (req.aksi === 'pesananSet' || req.aksi === 'kresekSet') {
      var lo = LockService.getScriptLock(); lo.waitLock(20000);
      try { return json_(req.aksi === 'pesananSet' ? pesananSet_(sesi, req) : kresekSet_(sesi, req)); } finally { lo.releaseLock(); }
    }
    if (req.aksi === 'produk') return json_(produkData_());
    if (req.aksi === 'tugas') return json_(tugasData_(sesi));
    if (req.aksi === 'tugasSet') {
      var lt = LockService.getScriptLock(); lt.waitLock(20000);
      try { return json_(tugasSet_(sesi, req)); } finally { lt.releaseLock(); }
    }
    if (req.aksi === 'produkSet') {
      var lp = LockService.getScriptLock(); lp.waitLock(20000);
      try { return json_(produkSet_(sesi, req.p || {})); } finally { lp.releaseLock(); }
    }
    if (/^kelola/.test(req.aksi)) {
      // Semua petugas punya akses yang sama; yang khusus owner cuma laporan keuangan
      if ((req.aksi === 'kelolaLaporan' || req.aksi === 'kelolaKasOwner') && sesi.peran !== 'owner') return json_({ ok: false, pesan: 'Laporan khusus owner.' });
      var lk = LockService.getScriptLock(); lk.waitLock(20000);
      try { return json_(kelola_(sesi, req)); } finally { lk.releaseLock(); }
    }
    return json_({ ok: false, pesan: 'Aksi tidak dikenal.' });
  } catch (err) {
    return json_({ ok: false, pesan: String(err && err.message || err) });
  }
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---------- PIN & sesi ---------- */

// PIN salah dikunci per HP (5x → 5 menit). Batas total semua HP lebih longgar, supaya PIN tetap susah ditebak orang iseng.
function login_(pin, perangkat) {
  var cache = CacheService.getScriptCache(), hp = /^[a-z0-9]{8,40}$/.test(String(perangkat || '')) ? perangkat : 'tanpa-id';
  var gagal = Number(cache.get('gagal:' + hp) || 0), gagalSemua = Number(cache.get('gagalSemua') || 0);
  if (gagal >= 5) return { ok: false, pesan: 'Terlalu banyak PIN salah di HP ini. Coba lagi 5 menit lagi.' };
  if (gagalSemua >= 30) return { ok: false, pesan: 'Terlalu banyak PIN salah. Coba lagi beberapa menit lagi.' };
  var rows = SpreadsheetApp.openById(PORTAL_ID).getSheetByName('Petugas').getDataRange().getDisplayValues();
  for (var i = 1; i < rows.length; i++) {
    var nama = rows[i][0], p = String(rows[i][1]).trim(), peran = String(rows[i][2] || 'petugas').trim().toLowerCase();
    if (nama && p && p === pin && String(rows[i][3] || 'Aktif').trim().toLowerCase() !== 'nonaktif') {
      // Kolom E "Input Stok" (Ya/Tidak). Kalau kosong: owner, Rama, dan Teh Indah boleh input stok packaging masuk
      var e = String(rows[i][4] || '').trim().toLowerCase();
      var stok = e !== 'tidak';   // semua boleh input stok, kecuali kolom E diisi "Tidak"
      if (peran === 'owner' && /^aa\b/i.test(String(nama).trim())) nama = 'Jidun';   // sapaan owner: "Halo, Jidun"
      var token = Utilities.getUuid();
      cache.put('t:' + token, JSON.stringify({ nama: nama, peran: peran, stok: stok }), 21600);
      cache.remove('gagal:' + hp);
      return { ok: true, token: token, nama: nama, peran: peran, stok: stok };
    }
  }
  cache.put('gagal:' + hp, String(gagal + 1), 300); cache.put('gagalSemua', String(gagalSemua + 1), 300);
  return { ok: false, pesan: 'PIN salah, coba lagi.' };
}

function sesi_(token) {
  if (!token) return null;
  var cache = CacheService.getScriptCache(), s = cache.get('t:' + token);
  if (!s) return null;
  cache.put('t:' + token, s, 21600); // perpanjang 6 jam tiap dipakai
  return JSON.parse(s);
}

/* ---------- Tanggal & file minggu berjalan ---------- */

function tanggal_(sesi, iso) {
  var tz = Session.getScriptTimeZone();
  var hariIni = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  // Hanya owner yang boleh membuka tanggal lain (misalnya input susulan dari lembar kertas)
  if (!iso) iso = hariIni;   // semua petugas boleh buka tanggal lain (input susulan)
  var p = iso.split('-');
  var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  return { iso: iso, d: d, hariIni: hariIni, nama: HARI[d.getDay()] + ' (' + d.getDate() + ' ' + BLN[d.getMonth()] + ')' };
}

function bukaSheet_(tgl) {
  var cache = CacheService.getScriptCache(), key = 'f:' + tgl.iso, id = cache.get(key);
  if (id) {
    try { var ss0 = SpreadsheetApp.openById(id), sh0 = ss0.getSheetByName(tgl.nama); if (sh0) return { ss: ss0, sh: sh0 }; } catch (e) {}
  }
  var it = DriveApp.getFolderById(FOLDER_ID).searchFiles(
    'title contains "Laporan" and mimeType = "application/vnd.google-apps.spreadsheet" and trashed = false');
  var cocok = [];
  while (it.hasNext()) {
    var f = it.next(), ss = SpreadsheetApp.open(f), sh = ss.getSheetByName(tgl.nama);
    if (sh) cocok.push({ ss: ss, sh: sh, t: f.getLastUpdated().getTime(), mulai: mulaiMinggu_(ss) });
  }
  if (!cocok.length) throw new Error('Sheet "' + tgl.nama + '" belum ada. Pastikan file laporan minggu ini sudah dibuat (tombol Minggu Baru di Portal Mitra).');
  // Kalau dua file punya sheet bernama sama (misalnya file peralihan 23-29 Nov juga punya "Sabtu (28 Nov)"),
  // pakai file yang minggunya mulai paling akhir
  cocok.sort(function (a, b) { return (b.mulai - a.mulai) || (b.t - a.t); });
  cache.put(key, cocok[0].ss.getId(), 3600); // 1 jam; tetap dicek ulang (sheet harus ada) tiap dipakai
  return cocok[0];
}

// Tanggal hari pertama minggu buku (Rekap Mingguan!B2); 0 kalau tidak terbaca
function mulaiMinggu_(ss) {
  try { var v = ss.getSheetByName('Rekap Mingguan').getRange('B2').getValue();
    if (v && typeof v.getTime === 'function') return v.getTime();
    v = Number(v) || 0; return v ? (v - 25569) * 86400000 : 0; } // angka seri tanggal Sheets -> milidetik
  catch (e) { return 0; }
}

/* ---------- Kresek ---------- */

// Di bawah Rp5.000 dibulatkan ke atas ke Rp500; Rp5.000 ke atas dibulatkan normal ke Rp500 terdekat
function bulatKresek(x) { return x < 5000 ? Math.ceil(x / 500) * 500 : Math.round(x / 500) * 500; }

// Sheet "Ukuran Kresek" di Portal Mitra: kolom A nama mitra, B ukuran kresek; kolom D ukuran, E harga per lembar
function ukuranKresek_() {
  var sh = SpreadsheetApp.openById(PORTAL_ID).getSheetByName('Ukuran Kresek'), map = {};
  if (!sh) return map;
  sh.getDataRange().getDisplayValues().slice(1).forEach(function (r) { if (r[0] && Number(r[1])) map[String(r[0]).trim()] = Number(r[1]); });
  return map;
}
function hargaKresek_() {
  var harga = JSON.parse(JSON.stringify(HARGA_KRESEK)), sh = SpreadsheetApp.openById(PORTAL_ID).getSheetByName('Ukuran Kresek');
  if (sh) sh.getDataRange().getValues().slice(1).forEach(function (r) { var u = Number(r[3]), h = Number(String(r[4]).replace(/[^0-9]/g, '')); if (u && h) harga[u] = h; });
  return harga;
}
function infoKresek_(nama, ukuran, harga) {
  var u = ukuran[String(nama).trim()] || UKURAN_DEFAULT;
  return { uk: u, harga: harga[u] || harga[UKURAN_DEFAULT] || 85 };
}

function kresekAktif_(tgl) { return tgl.d.getDay() === 5 && tgl.iso >= KRESEK_MULAI; }

// Pastikan sheet Jumat punya kolom R "Kresek Minggu Ini" dan Total Tagihan = hak + saldo kemarin - kresek
function pasangKolomKresek_(sh) {
  if (sh.getRange('R3').getValue() === 'Kresek Minggu Ini') return;
  sh.getRange('R3').setValue('Kresek Minggu Ini');
  var f = [];
  for (var r = BARIS_AWAL; r <= BARIS_AKHIR; r++) f.push([rumusTagihan_(r)]);
  sh.getRange('M' + BARIS_AWAL + ':M' + BARIS_AKHIR).setFormulas(f);
}

// Laku seminggu per baris = jumlah kolom H di semua sheet harian file ini (baris mitra sama di semua sheet)
function lakuMinggu_(ss) {
  var tot = [];
  ss.getSheets().forEach(function (s) {
    if (!/^(Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Minggu) \(/.test(s.getName())) return;
    s.getRange('H' + BARIS_AWAL + ':H' + BARIS_AKHIR).getValues().forEach(function (v, i) { tot[i] = (tot[i] || 0) + (Number(v[0]) || 0); });
  });
  return tot;
}

// Hasil disimpan 2 menit (per file & hari) supaya membuka data hari Jumat tidak menghitung & menulis ulang tiap kali.
// simpan_ memanggil fungsi ini lagi setiap sisa berubah, jadi simpanannya ikut terbarui.
function kresekCepat_(ss, sh) {
  var cache = CacheService.getScriptCache(), key = 'kr:' + ss.getId() + ':' + sh.getName(), c = cache.get(key);
  if (c) { try { return JSON.parse(c); } catch (e) {} }
  return hitungKresek_(ss, sh);
}
function hitungKresek_(ss, sh, rowsIdx) {
  SpreadsheetApp.flush();
  var laku = lakuMinggu_(ss), ukuran = ukuranKresek_(), harga = hargaKresek_();
  var nama = sh.getRange('B' + BARIS_AWAL + ':B' + BARIS_AKHIR).getDisplayValues();
  var out = [];
  for (var i = 0; i < nama.length; i++) {
    var k = infoKresek_(nama[i][0], ukuran, harga), l = laku[i] || 0;
    out.push({ laku: l, uk: k.uk, harga: k.harga, nominal: l ? bulatKresek(l * k.harga) : 0 });
  }
  var vals = out.map(function (k) { return [k.nominal || '']; });
  sh.getRange('R' + BARIS_AWAL + ':R' + BARIS_AKHIR).setValues(vals);
  try { CacheService.getScriptCache().put('kr:' + ss.getId() + ':' + sh.getName(), JSON.stringify(out), 120); } catch (e) {}
  return out;
}

// Total Tagihan = hak + saldo kemarin - kresek (Jumat) - packaging yang dipotong hari ini
function rumusTagihan_(r) { return '=K' + r + '+L' + r + '-N(R' + r + ')-N(T' + r + ')'; }

/* ---------- Packaging (sheet Stok Packaging: Tabel 1A baris 3-10, Tabel 2 log baris 25-224) ---------- */

var PKG_KOLOM = 'Packaging (potong besok)', PKG_HARI = 'Packaging (potong hari ini)';
var PKG_STATUS = { hari: 'Potong Hari Ini', potong: 'Potong Setoran', cash: 'Lunas Cash' };
// Pembeli luar (usaha packaging/distributor): harus lunas, uang cash masuk dompet packaging (bukan tas lapak)
var PKG_LUAR = { Cash: 'Luar Cash', Transfer: 'Luar Transfer', QRIS: 'Luar QRIS' };
var DOMPET_MULAI = '2026-12-07';   // dompet packaging mulai dihitung dari 0 di tanggal ini (sampai ada hitungan fisik)
var LOG_AWAL = 25, LOG_AKHIR = 224;

// Di semua sheet harian:
//  kolom S = packaging hari itu berstatus "Potong Setoran" (diambil sore) -> Sisa Saldo (P) = Tagihan - Dibayar - S, terpotong besok
//  kolom T = packaging hari itu berstatus "Potong Hari Ini" (diambil pagi) -> Total Tagihan (M) dikurangi T, terpotong sore itu juga
function pasangPackaging_(ss) {
  var cache = CacheService.getScriptCache(), sudah = 'pkg:' + ss.getId() + ':' + PKG_HARI;
  if (cache.get(sudah)) return;
  var sp = ss.getSheetByName('Stok Packaging');
  ss.getSheets().forEach(function (sh) {
    if (!/^(Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Minggu) \(/.test(sh.getName())) return;
    if (sh.getRange('T3').getValue() === PKG_HARI) return;
    var fs = [], fp = [], ft = [], fm = [];
    for (var r = BARIS_AWAL; r <= BARIS_AKHIR; r++) {
      fs.push([rumusPkg_(r, PKG_STATUS.potong)]); ft.push([rumusPkg_(r, PKG_STATUS.hari)]);
      fp.push(['=M' + r + '-O' + r + '-N(S' + r + ')']); fm.push([rumusTagihan_(r)]);
    }
    sh.getRange('S3:T3').setValues([[PKG_KOLOM, PKG_HARI]]);
    sh.getRange('S' + BARIS_AWAL + ':S' + BARIS_AKHIR).setFormulas(fs);
    sh.getRange('T' + BARIS_AWAL + ':T' + BARIS_AKHIR).setFormulas(ft);
    sh.getRange('P' + BARIS_AWAL + ':P' + BARIS_AKHIR).setFormulas(fp);
    sh.getRange('M' + BARIS_AWAL + ':M' + BARIS_AKHIR).setFormulas(fm);
  });
  // Pilihan status di Tabel 2 ikut ditambah "Potong Hari Ini" (boleh diketik manual juga)
  if (sp) sp.getRange('H' + LOG_AWAL + ':H' + LOG_AKHIR).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList([PKG_STATUS.cash, PKG_STATUS.potong, PKG_STATUS.hari], true).setAllowInvalid(true).build());
  cache.put(sudah, '1', 21600);
}
function rumusPkg_(r, status) {
  return '=IF(B' + r + '="","",SUMIFS(\'Stok Packaging\'!$F$' + LOG_AWAL + ':$F$' + LOG_AKHIR + ',\'Stok Packaging\'!$A$' + LOG_AWAL + ':$A$' + LOG_AKHIR +
    ',$D$1,\'Stok Packaging\'!$B$' + LOG_AWAL + ':$B$' + LOG_AKHIR + ',B' + r + ',\'Stok Packaging\'!$H$' + LOG_AWAL + ':$H$' + LOG_AKHIR + ',"' + status + '"))';
}

function pkgBarang_(ss) {
  var sh = ss.getSheetByName('Stok Packaging'); if (!sh) return [];
  var out = [], info = pkgInfo_();
  sh.getRange(3, 1, 8, 10).getValues().forEach(function (r, i) {
    if (!String(r[0]).trim()) return;
    var sisa = Number(r[7]) || 0, batas = Number(r[8]) || 0, nama = String(r[0]).trim(), f = info[nama] || {};
    out.push({ baris: 3 + i, nama: nama, harga: Number(r[4]) || 0, modal: Number(r[3]) || 0, isi: Number(r[1]) || 0, sisa: sisa, batas: batas, restock: batas > 0 && sisa <= batas,
      packDus: f.packDus || 0, jualDus: f.jualDus || 0 });
  });
  return out;
}
// Isi per dus & harga jual per dus (untuk price list dan stok datang per dus): Portal Mitra, sheet "Packaging Info"
function sheetPkgInfo_(ps) {
  var sh = ps.getSheetByName('Packaging Info');
  if (!sh) { sh = ps.insertSheet('Packaging Info'); sh.appendRow(['Nama barang', 'Pack per dus', 'Harga jual per dus']); }
  return sh;
}
function pkgInfo_() {
  var cache = CacheService.getScriptCache(), c = cache.get('pkgInfo');
  if (c) { try { return JSON.parse(c); } catch (e) {} }
  var out = {};
  try { sheetPkgInfo_(SpreadsheetApp.openById(PORTAL_ID)).getDataRange().getValues().slice(1).forEach(function (r) { if (String(r[0]).trim()) out[String(r[0]).trim()] = { packDus: Number(r[1]) || 0, jualDus: Number(r[2]) || 0 }; }); } catch (e) {}
  try { cache.put('pkgInfo', JSON.stringify(out), 600); } catch (e) {}
  return out;
}

// Catatan packaging (Tabel 2) per tanggal: { iso: [ {baris, nama, barang, pack, total, cara, id} ] }
function pkgLog_(ss) {
  var sh = ss.getSheetByName('Stok Packaging'), out = {}, harga = {};
  if (!sh) return out;
  pkgBarang_(ss).forEach(function (b) { harga[b.nama] = b.harga; });
  sh.getRange(LOG_AWAL, 1, LOG_AKHIR - LOG_AWAL + 1, 9).getValues().forEach(function (r, i) {
    if (!r[0] || typeof r[0].getTime !== 'function' || !String(r[2]).trim()) return;
    var iso = iso_(r[0]), pack = Number(r[3]) || 0;
    (out[iso] = out[iso] || []).push({ baris: LOG_AWAL + i, nama: String(r[1]).trim(), barang: String(r[2]).trim(), pack: pack,
      total: Number(r[5]) || pack * (harga[String(r[2]).trim()] || 0), cara: caraPkg_(String(r[7])), id: String(r[8] || '') });
  });
  return out;
}

function caraPkg_(st) {
  if (st === PKG_STATUS.potong) return 'potong';
  if (st === PKG_STATUS.hari) return 'hari';
  if (st === PKG_LUAR.Cash) return 'luarCash';
  if (st === PKG_LUAR.Transfer || st === PKG_LUAR.QRIS) return 'luarBank';
  return 'cash';
}

/* ---------- Baca hari ---------- */

// File minggu baru dibuat dengan menyalin file minggu lalu, jadi harga yang dulu "dikunci" (nilai, bukan rumus) ikut tersalin
// ke baris yang sekarang milik mitra lain. Sekali saja per file, waktu pertama dibuka di minggunya sendiri (sebelum ada
// perubahan ukuran/harga minggu itu), semua kolom Ukuran/Setor/Jual di sheet harian dikembalikan ke rumus.
function pulihHargaMingguBaru_(ss) {
  var props = PropertiesService.getScriptProperties(), key = 'pulih:' + ss.getId();
  if (props.getProperty(key)) return 0;
  var n = BARIS_AKHIR - BARIS_AWAL + 1, dipulihkan = 0;
  ss.getSheets().forEach(function (sh) {
    if (!POLA_HARI.test(sh.getName())) return;
    var rg = sh.getRange(BARIS_AWAL, 3, n, 3), f = rg.getFormulasR1C1(), contoh = null;
    for (var i = 0; i < n && !contoh; i++) if (f[i][0] && f[i][1] && f[i][2]) contoh = f[i];
    if (!contoh) return;
    for (var j = 0; j < n; j++) for (var c = 0; c < 3; c++) if (!f[j][c]) { sh.getRange(BARIS_AWAL + j, 3 + c).setFormulaR1C1(contoh[c]); dipulihkan++; }
  });
  props.setProperty(key, new Date().toISOString());
  if (dipulihkan) catatLog_({ nama: 'Sistem' }, '', '-', 'pulihkan rumus harga', ss.getName(), dipulihkan + ' sel');
  return dipulihkan;
}

function hari_(sesi, iso) {
  var tgl = tanggal_(sesi, iso), b = bukaSheet_(tgl), sh = b.sh;
  if (tgl.iso === tgl.hariIni) pulihHargaMingguBaru_(b.ss);
  var kresek = kresekAktif_(tgl), kr = null;
  pasangPackaging_(b.ss);
  if (kresek) { pasangKolomKresek_(sh); kr = kresekCepat_(b.ss, sh); }
  var n = BARIS_AKHIR - BARIS_AWAL + 1;
  var v = sh.getRange(BARIS_AWAL, 1, n, 18).getValues();          // A..R
  // Siapa yang kemarin setor (sheet kemarin di file yang sama), untuk urutan daftar Setoran pagi
  var kmr = new Date(tgl.d.getFullYear(), tgl.d.getMonth(), tgl.d.getDate() - 1), shK = b.ss.getSheetByName(HARI[kmr.getDay()] + ' (' + kmr.getDate() + ' ' + BLN[kmr.getMonth()] + ')');
  var kirimKmr = shK ? shK.getRange(BARIS_AWAL, 6, n, 1).getValues() : [];
  var tipe = b.ss.getSheetByName('Master Supplier').getRange(BARIS_AWAL, 6, n, 1).getDisplayValues();
  var mitra = [];
  for (var i = 0; i < n; i++) {
    var r = v[i];
    if (!r[1]) continue;
    mitra.push({
      row: BARIS_AWAL + i, nama: String(r[1]), harga: Number(r[3]) || 0, jual: Number(r[4]) || 0, ukuran: String(r[2] || ''),
      tipe: String(tipe[i][0]).toUpperCase() === 'TRANSFER' ? 'transfer' : 'cash',
      kirim: r[5] === '' ? null : Number(r[5]), sisa: r[6] === '' ? null : Number(r[6]),
      saldo: Number(r[11]) || 0, tagihan: Number(r[12]) || 0, status: String(r[13] || ''),
      kresek: kr ? kr[i] : null, kemarin: !!(kirimKmr[i] && Number(kirimKmr[i][0]) > 0)
    });
  }
  var pkg = { barang: pkgBarang_(b.ss), hariIni: (pkgLog_(b.ss)[tgl.iso] || []) };
  pasangRekening_(mitra);
  pasangGrup_(mitra);
  return { ok: true, tanggal: tgl.iso, hariIni: tgl.hariIni, sheet: tgl.nama, file: b.ss.getName(), kresek: kresek, mitra: mitra, pkg: pkg,
           nama: sesi.nama, peran: sesi.peran, stok: !!sesi.stok, server: VERSI_SERVER };
}

// Mitra yang punya beberapa produk/harga (satu kode di sheet Mitra) dijumlah jadi satu bayaran di aplikasi
function pasangGrup_(mitra) {
  var kode = {};
  try { SpreadsheetApp.openById(PORTAL_ID).getSheetByName('Mitra').getDataRange().getDisplayValues().slice(3).forEach(function (r) { if (r[0] && r[1]) kode[String(r[0]).trim()] = String(r[1]).trim(); }); } catch (e) {}
  // Satu orang = kode sama ATAU nama orang sama (mis. "Teh Vera (Kue Lumpur)" dan "Teh Vera (Bolu)" walau kodenya beda)
  var induk = {}, akar = function (x) { while (induk[x] && induk[x] !== x) x = induk[x]; return x; }, satukan = function (a, b) { a = akar(a); b = akar(b); if (a !== b) induk[b] = a; };
  mitra.forEach(function (m) { var o = 'o:' + orang_(m.nama); induk[o] = induk[o] || o; if (kode[m.nama]) { var k = 'k:' + kode[m.nama]; induk[k] = induk[k] || k; satukan(o, k); } });
  mitra.forEach(function (m) { m.grup = akar('o:' + orang_(m.nama)); });
}

// Owner: tempel bank + no rekening dari Database Mitra ke mitra transfer, untuk daftar transfer
function pasangRekening_(mitra) {
  if (!mitra.some(function (m) { return m.tipe === 'transfer'; })) return;
  var cache = CacheService.getScriptCache(), dv = null;
  try { dv = JSON.parse(cache.get('dbRek') || 'null'); } catch (e) {}
  if (!dv) {
    var db; try { db = dbSheet_(); } catch (e) { return; }
    if (!db) return;
    dv = db.getRange(DB_AWAL, 1, Math.max(1, db.getLastRow() - DB_AWAL + 1), 16).getDisplayValues().map(function (x) { return [x[1], x[7], x[8], x[9], x[15]]; });
    try { cache.put('dbRek', JSON.stringify(dv), 300); } catch (e) {}
  }
  dv = dv.map(function (x) { var r = []; r[1] = x[0]; r[7] = x[1]; r[8] = x[2]; r[9] = x[3]; r[15] = x[4]; return r; });
  mitra.forEach(function (m) {
    if (m.tipe !== 'transfer') return;
    var d = dv.filter(function (x) { return String(x[1]).trim() === m.nama || String(x[15]).trim() === m.nama; })[0];
    if (d) m.rek = { bank: d[7], no: d[8], an: d[9] };
  });
}

// Setelah centang transfer: kalau semua mitra transfer yang ada tagihannya sudah Lunas Transfer, C151 = "Sudah Ditransfer"
// (laporan mitra membaca C151). Yang dihitung lunas hanya yang dicentang (nilai tetap, bukan rumus).
function cekSemuaTransfer_(ss, sh) {
  var n = BARIS_AKHIR - BARIS_AWAL + 1;
  var tipe = ss.getSheetByName('Master Supplier').getRange(BARIS_AWAL, 6, n, 1).getDisplayValues();
  var v = sh.getRange(BARIS_AWAL, 1, n, 14).getValues(), f = sh.getRange('N' + BARIS_AWAL + ':N' + BARIS_AKHIR).getFormulas();
  var ada = false, semua = true;
  for (var i = 0; i < n; i++) {
    if (!v[i][1] || String(tipe[i][0]).toUpperCase() !== 'TRANSFER') continue;
    var lunas = !f[i][0] && v[i][13] === 'Lunas Transfer';
    if (!lunas && !(Number(v[i][12]) > 0)) continue;
    ada = true; if (!lunas) semua = false;
  }
  sh.getRange('C151').setValue(ada && semua ? 'Sudah Ditransfer' : '');
}

function bekukanTransfer_(ss, sh) {
  var n = BARIS_AKHIR - BARIS_AWAL + 1, rg = sh.getRange('N' + BARIS_AWAL + ':N' + BARIS_AKHIR);
  var tipe = ss.getSheetByName('Master Supplier').getRange(BARIS_AWAL, 6, n, 1).getDisplayValues(), v = rg.getDisplayValues(), f = rg.getFormulas();
  for (var i = 0; i < n; i++) if (f[i][0] && v[i][0] === 'Lunas Transfer' && String(tipe[i][0]).toUpperCase() === 'TRANSFER') sh.getRange('N' + (BARIS_AWAL + i)).setValue('Lunas Transfer');
}

/* ---------- Simpan ---------- */

function formulaStatus_(r) {
  return '=IF(B' + r + '="","",IF(AND(\'Master Supplier\'!$F' + r + '="TRANSFER",N(M' + r + ')>0),IF($C$151="Sudah Ditransfer","Lunas Transfer","Siap Transfer"),""))';
}

// Satu mitra (semua produknya) di beberapa tanggal sekaligus, untuk membetulkan masuk/sisa dari satu tempat
function riwayatMitra_(sesi, req) {
  var o = orang_(String(req.nama || '')).toLowerCase(), dari = String(req.dari || ''), sampai = String(req.sampai || ''), re = /^\d{4}-\d{2}-\d{2}$/;
  if (!o || !re.test(dari) || !re.test(sampai) || dari > sampai) return { ok: false, pesan: 'Pilih mitra dan tanggalnya.' };
  if ((tgl_(sampai) - tgl_(dari)) / 86400000 > 62) return { ok: false, pesan: 'Maksimal 2 bulan sekali buka.' };
  var buka = [], hari = [], n = BARIS_AKHIR - BARIS_AWAL + 1, ukK = ukuranKresek_(), hgK = hargaKresek_();
  for (var d = tgl_(dari); iso_(d) <= sampai; d.setDate(d.getDate() + 1)) {
    var tgl = tanggal_(sesi, iso_(d)), sh = null;
    // File yang sudah terbuka dicek dulu, supaya tidak mencari di Drive tiap hari
    for (var i = 0; i < buka.length && !sh; i++) sh = buka[i].getSheetByName(tgl.nama);
    if (!sh) { try { var b = bukaSheet_(tgl); sh = b.sh; buka.push(b.ss); } catch (e) {} }
    if (!sh) { hari.push({ tanggal: tgl.iso, sheet: tgl.nama, kosong: true, rows: [] }); continue; }
    var v = sh.getRange(BARIS_AWAL, 2, n, 13).getValues(), rows = [];   // B..N
    for (var j = 0; j < n; j++) {
      if (!v[j][0] || orang_(String(v[j][0])).toLowerCase() !== o) continue;
      rows.push({ row: BARIS_AWAL + j, nama: String(v[j][0]), harga: Number(v[j][2]) || 0, kirim: v[j][4] === '' ? null : Number(v[j][4]), sisa: v[j][5] === '' ? null : Number(v[j][5]), status: String(v[j][12] || ''),
        kr: infoKresek_(String(v[j][0]), ukK, hgK) });
    }
    hari.push({ tanggal: tgl.iso, sheet: tgl.nama, rows: rows });
  }
  return { ok: true, nama: req.nama, hari: hari, kresekMulai: KRESEK_MULAI };
}

// Mitra yang lupa dicatat di minggu lalu (namanya belum ada di file minggu itu): tambahkan semua produknya
// ke Master Supplier file minggu itu, dengan ukuran & cara bayar seperti minggu ini, supaya masuk/sisanya bisa diisi.
function tambahKeMingguLama_(sesi, req, msIni, ps, hariIni) {
  var tgl = tanggal_(sesi, String(req.tanggal || '')), o = orang_(String(req.nama || '')).toLowerCase(), n = BARIS_AKHIR - BARIS_AWAL + 1;
  if (!o || !/^\d{4}-\d{2}-\d{2}$/.test(tgl.iso)) return { ok: false, pesan: 'Pilih mitra dan tanggalnya.' };
  var b = bukaSheet_(tgl), ss = b.ss, ms = ss.getSheetByName('Master Supplier');
  if (!ms) return { ok: false, pesan: 'File minggu itu tidak punya Master Supplier.' };
  var ini = msIni.getRange(BARIS_AWAL, 2, n, 5).getDisplayValues().filter(function (r) { return r[0] && orang_(r[0]).toLowerCase() === o; });
  if (!ini.length) return { ok: false, pesan: req.nama + ' tidak ada di daftar minggu ini. Tambahkan dulu di Kelola → Mitra.' };
  var lamaNm = ms.getRange(BARIS_AWAL, 2, n, 1).getDisplayValues().map(function (r) { return String(r[0]).trim(); });
  var hargaUk = {}; ms.getRange(BARIS_AWAL, 8, 17, 3).getValues().forEach(function (r) { if (String(r[0]).trim()) hargaUk[String(r[0]).trim()] = [Number(r[1]) || 0, Number(r[2]) || 0]; });
  var baru = [];
  ini.forEach(function (r) {
    var nama = String(r[0]).trim(); if (lamaNm.indexOf(nama) >= 0) return;
    var k = lamaNm.indexOf(''); if (k < 0) return;
    lamaNm[k] = nama; baru.push({ row: BARIS_AWAL + k, nama: nama, ukuran: String(r[1]).trim(), cara: r[4] });
    ms.getRange(BARIS_AWAL + k, 2, 1, 3).setValues([[nama, r[1], 0]]); ms.getRange(BARIS_AWAL + k, 6).setValue(r[4]);
  });
  if (!baru.length) return { ok: false, pesan: 'Sudah ada di daftar minggu itu, atau tabel minggu itu penuh. Muat ulang.' };
  SpreadsheetApp.flush();
  // Tiap sheet hari: baris baru diberi rumus seperti baris mitra lain; harga yang sudah dikunci (nilai) diisi dari tabel harga minggu itu
  ss.getSheets().forEach(function (sh) {
    if (!POLA_HARI.test(sh.getName())) return;
    var namaSh = sh.getRange(BARIS_AWAL, 2, n, 1).getDisplayValues(), contoh = 0;
    for (var i = 0; i < n && !contoh; i++) if (String(namaSh[i][0]).trim() && baru.every(function (x) { return x.row !== BARIS_AWAL + i; })) contoh = BARIS_AWAL + i;
    var rumus = contoh ? sh.getRange(contoh, 2, 1, 19).getFormulasR1C1()[0] : [];
    baru.forEach(function (x) {
      var rg = sh.getRange(x.row, 2, 1, 19), v = rg.getDisplayValues()[0], f = rg.getFormulas()[0];
      for (var c = 0; c < 19; c++) if (rumus[c] && !f[c] && v[c] === '') sh.getRange(x.row, c + 2).setFormulaR1C1(rumus[c]);
      SpreadsheetApp.flush();
      var v2 = rg.getDisplayValues()[0], h = hargaUk[x.ukuran] || [0, 0];
      if (!v2[0]) sh.getRange(x.row, 2).setValue(x.nama);
      if (!v2[1]) sh.getRange(x.row, 3).setValue(x.ukuran);
      if (!v2[2] && h[0]) sh.getRange(x.row, 4).setValue(h[0]);
      if (!v2[3] && h[1]) sh.getRange(x.row, 5).setValue(h[1]);
    });
  });
  catatLog_(sesi, hariIni, req.nama, 'tambah ke minggu lama', ss.getName(), baru.map(function (x) { return x.nama; }).join(', '));
  return { ok: true, ditambah: baru.map(function (x) { return x.nama; }) };
}

function simpan_(sesi, ops) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var cache = CacheService.getScriptCache(), hasil = [], log = [], kresekPerlu = {}, transferCek = {};
    ops.forEach(function (op) {
      if (op.id && cache.get('op:' + op.id)) { hasil.push({ id: op.id, ok: true, dobel: true }); return; }
      var tgl = tanggal_(sesi, op.tanggal), b = bukaSheet_(tgl), sh = b.sh, r = Number(op.row);
      if (op.jenis === 'stokMasuk' || op.jenis === 'hapusPackaging' || op.jenis === 'opname' || op.jenis === 'pkgLuar') {
        var hp = simpanPackagingLain_(sesi, op, tgl, b);
        if (hp.ok && op.id) cache.put('op:' + op.id, '1', 21600);
        if (hp.log) log.push([new Date(), sesi.nama, tgl.iso].concat(hp.log));
        hasil.push({ id: op.id, ok: hp.ok, pesan: hp.pesan }); return;
      }
      if (!(r >= BARIS_AWAL && r <= BARIS_AKHIR)) throw new Error('Baris tidak valid.');
      var nama = sh.getRange('B' + r).getDisplayValue();
      if (op.nama && nama !== op.nama) { hasil.push({ id: op.id, ok: false, pesan: 'Nama mitra di baris ' + r + ' berubah, muat ulang data.' }); return; }
      var sebelum, sesudah;
      if (op.jenis === 'kirim' || op.jenis === 'sisa') {
        var cel = sh.getRange((op.jenis === 'kirim' ? 'F' : 'G') + r), val = Math.max(0, Math.floor(Number(op.nilai) || 0));
        if (op.jenis === 'sisa') { var k = Number(sh.getRange('F' + r).getValue()) || 0; if (val > k) val = k; }
        sebelum = cel.getValue();
        // Dikosongkan (salah input / dobel): masuk kosong berarti sisanya juga kosong, baris tidak muncul di laporan
        if (op.nilai === null || op.nilai === '') { val = ''; cel.setValue(''); if (op.jenis === 'kirim') sh.getRange('G' + r).setValue(''); }
        else cel.setValue(val);
        sesudah = val;
        if (op.jenis === 'sisa' && kresekAktif_(tgl)) kresekPerlu[b.ss.getId() + '|' + tgl.nama] = b;
      } else if (op.jenis === 'bayar' || op.jenis === 'tahan' || op.jenis === 'batal' || op.jenis === 'transfer') {
        var n = sh.getRange('N' + r); sebelum = n.getValue();
        var rowTransfer = String(b.ss.getSheetByName('Master Supplier').getRange('F' + r).getDisplayValue()).toUpperCase() === 'TRANSFER';
        // C151 sudah "Sudah Ditransfer" (diisi manual)? Kunci dulu status yang lain supaya batal satu tidak membatalkan semua
        if (op.jenis === 'batal' && rowTransfer && sh.getRange('C151').getDisplayValue() === 'Sudah Ditransfer') bekukanTransfer_(b.ss, sh);
        if (op.jenis === 'batal') { n.setFormula(formulaStatus_(r)); sesudah = '(otomatis)'; }
        else { sesudah = { bayar: 'Lunas Cash', tahan: 'Belum Bayar', transfer: 'Lunas Transfer' }[op.jenis]; n.setValue(sesudah); }
        if (rowTransfer && (op.jenis === 'transfer' || op.jenis === 'batal')) transferCek[b.ss.getId() + '|' + tgl.nama] = b;
      } else if (op.jenis === 'packaging') {
        var brg = pkgBarang_(b.ss).filter(function (x) { return x.nama === op.barang; })[0], pack = Math.floor(Number(op.pack) || 0);
        if (!brg || pack < 1 || pack > 500) { hasil.push({ id: op.id, ok: false, pesan: 'Data packaging tidak valid.' }); return; }
        pasangPackaging_(b.ss);
        var ps = b.ss.getSheetByName('Stok Packaging'), lg = ps.getRange(LOG_AWAL, 2, LOG_AKHIR - LOG_AWAL + 1, 2).getValues(), baris = 0;
        for (var q = 0; q < lg.length; q++) { if (!String(lg[q][0]).trim() && !String(lg[q][1]).trim()) { baris = LOG_AWAL + q; break; } }
        if (!baris) { hasil.push({ id: op.id, ok: false, pesan: 'Tabel packaging minggu ini penuh. Kabari Aa.' }); return; }
        var cara = PKG_STATUS[op.cara] || PKG_STATUS.cash;
        ps.getRange('A' + baris + ':D' + baris).setValues([[tgl.d, nama, brg.nama, pack]]);
        ps.getRange('H' + baris + ':I' + baris).setValues([[cara, op.id || '']]);
        sebelum = ''; sesudah = brg.nama + ' ' + pack + ' pack (' + cara + ')';
      } else { hasil.push({ id: op.id, ok: false, pesan: 'Jenis tidak dikenal.' }); return; }
      if (op.id) cache.put('op:' + op.id, '1', 21600);
      log.push([new Date(), sesi.nama, tgl.iso, nama, op.jenis, sebelum, sesudah]);
      hasil.push({ id: op.id, ok: true });
    });
    Object.keys(transferCek).forEach(function (k) { SpreadsheetApp.flush(); cekSemuaTransfer_(transferCek[k].ss, transferCek[k].sh); });
    Object.keys(kresekPerlu).forEach(function (k) { var b = kresekPerlu[k]; pasangKolomKresek_(b.sh); hitungKresek_(b.ss, b.sh); });
    var diubah = {}; log.forEach(function (l) { if (l[3]) diubah[l[3]] = 1; });
    if (Object.keys(diubah).length) lupaLaporanMitra_(Object.keys(diubah));
    if (log.length) {
      var ps = SpreadsheetApp.openById(PORTAL_ID), ls = ps.getSheetByName('Log Aplikasi');
      if (!ls) { ls = ps.insertSheet('Log Aplikasi'); ls.appendRow(['Waktu', 'Petugas', 'Tanggal', 'Mitra', 'Jenis', 'Sebelum', 'Sesudah']); }
      ls.getRange(ls.getLastRow() + 1, 1, log.length, 7).setValues(log);
    }
    return { ok: true, hasil: hasil };
  } finally {
    lock.releaseLock();
  }
}

function simpanPackagingLain_(sesi, op, tgl, b) {
  var ps = b.ss.getSheetByName('Stok Packaging');
  if (!ps) return { ok: false, pesan: 'Sheet Stok Packaging tidak ada.' };
  if (op.jenis === 'stokMasuk') {
    if (!sesi.stok) return { ok: false, pesan: 'Kamu tidak punya izin input stok masuk.' };
    var brg = pkgBarang_(b.ss).filter(function (x) { return x.nama === op.barang; })[0], pack = Math.floor(Number(op.pack) || 0);
    if (!brg || pack < 1 || pack > 1000) return { ok: false, pesan: 'Data stok masuk tidak valid.' };
    var c = ps.getRange('C' + brg.baris), lama = Number(c.getValue()) || 0;
    c.setValue(lama + pack);   // stok baru ditambahkan ke Stok Awal (Tabel 1A)
    return { ok: true, log: [brg.nama, 'stok masuk', lama, lama + pack] };
  }
  if (op.jenis === 'opname') {
    // Hitung stok fisik: Stok Awal (C) diatur supaya Sisa (H = C - Terjual) sama dengan hitungan
    if (!sesi.stok) return { ok: false, pesan: 'Kamu tidak punya izin mengubah stok.' };
    var b2 = pkgBarang_(b.ss).filter(function (x) { return x.nama === op.barang; })[0], sisa = Math.floor(Number(op.sisa));
    if (!b2 || !(sisa >= 0) || sisa > 5000) return { ok: false, pesan: 'Data hitung stok tidak valid.' };
    var terjual = Number(ps.getRange('G' + b2.baris).getValue()) || 0, c2 = ps.getRange('C' + b2.baris), lama2 = c2.getValue();
    c2.setValue(sisa + terjual);
    return { ok: true, log: [b2.nama, 'hitung stok', 'sisa ' + b2.sisa, 'sisa ' + sisa] };
  }
  if (op.jenis === 'pkgLuar') {
    // Jual ke pembeli luar: satu baris Tabel 2 per barang, nama "Luar: ..." supaya tidak pernah cocok dengan baris mitra
    var bl = pkgBarang_(b.ss).filter(function (x) { return x.nama === op.barang; })[0], pk = Math.floor(Number(op.pack) || 0);
    if (!bl || pk < 1 || pk > 2000 || !PKG_LUAR[op.lewat]) return { ok: false, pesan: 'Data penjualan packaging tidak valid.' };
    pasangPackaging_(b.ss);
    var lg = ps.getRange(LOG_AWAL, 2, LOG_AKHIR - LOG_AWAL + 1, 2).getValues(), bar = 0;
    for (var q = 0; q < lg.length; q++) { if (!String(lg[q][0]).trim() && !String(lg[q][1]).trim()) { bar = LOG_AWAL + q; break; } }
    if (!bar) return { ok: false, pesan: 'Tabel packaging minggu ini penuh. Kabari Aa.' };
    var pembeli = 'Luar: ' + (String(op.pembeli || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Umum');
    ps.getRange('A' + bar + ':D' + bar).setValues([[tgl.d, pembeli, bl.nama, pk]]);
    ps.getRange('H' + bar + ':I' + bar).setValues([[PKG_LUAR[op.lewat], op.id || '']]);
    return { ok: true, log: [pembeli, 'packaging luar', '', bl.nama + ' ' + pk + ' pack (' + PKG_LUAR[op.lewat] + ')'] };
  }
  // hapusPackaging: batalkan catatan packaging hari itu (dicari lewat id catatan aslinya)
  var hari = pkgLog_(b.ss)[tgl.iso] || [], x = hari.filter(function (e) { return e.id && e.id === String(op.ref); })[0];
  if (!x) return { ok: true }; // sudah terhapus atau belum sempat tersimpan
  ps.getRange('A' + x.baris + ':D' + x.baris).setValues([['', '', '', '']]);
  ps.getRange('H' + x.baris + ':I' + x.baris).setValues([['', '']]);
  return { ok: true, log: [x.nama, 'batal packaging', x.barang + ' ' + x.pack + ' pack', ''] };
}

/* ---------- Laporan mitra ---------- */

var RIWAYAT_MULAI = '2026-11-23';   // mulai tanggal ini data diambil dari file laporan mingguan
var ARSIP_ID = '1D_fhS4M2AtS4Xg6l2HiJ_kdASU6liMFsSiVG5pTl4Qk';   // "Arsip Penjualan Harian 19 Okt - 22 Nov 2026": riwayat sebelum RIWAYAT_MULAI
var RIWAYAT_HARI = 100;             // kira-kira 3 bulan ke belakang
var POLA_HARI = /^(Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Minggu) \((\d{1,2}) ([A-Za-z]{3})\)$/;

function iso_(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function tgl_(iso) { var p = iso.split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); }
function jumatDari_(iso) { var d = tgl_(iso); d.setDate(d.getDate() + (5 - d.getDay() + 7) % 7); return iso_(d); }

// Isi semua sheet harian satu file: { iso: { label, transfer, rows: { nama: [kirim, sisa, laku, rp, status, kresek, tipe] } } }
function hariDariFile_(ss, mulaiMs, hariIni) {
  var mulai = new Date(mulaiMs), out = {}, log = pkgLog_(ss);
  var ms = ss.getSheetByName('Master Supplier');
  var tipe = ms ? ms.getRange(BARIS_AWAL, 6, BARIS_AKHIR - BARIS_AWAL + 1, 1).getDisplayValues() : [];
  ss.getSheets().forEach(function (sh) {
    var m = sh.getName().match(POLA_HARI); if (!m) return;
    var bln = BLN.indexOf(m[3]); if (bln < 0) return;
    var d = new Date(mulai.getFullYear(), bln, Number(m[2]));
    if (d.getTime() < mulaiMs - 86400000) d.setFullYear(d.getFullYear() + 1); // minggu yang menyeberang ke tahun baru
    var iso = iso_(d); if (iso > hariIni) return;
    var v = sh.getRange(BARIS_AWAL, 1, BARIS_AKHIR - BARIS_AWAL + 1, 18).getValues(), rows = {}, ada = false;
    for (var i = 0; i < v.length; i++) {
      var r = v[i], nama = String(r[1]).trim(); if (!nama) continue;
      var kirim = r[5] === '' ? null : Number(r[5]), sisa = r[6] === '' ? null : Number(r[6]), kres = Number(r[17]) || 0;
      if (kirim == null && sisa == null && !kres) continue;
      // Sebelum sisa diisi, angka laku belum benar (terbaca habis semua): jangan ditampilkan dulu.
      // Mulai pakai aplikasi, sisa selalu diisi (habis = 0); file lama kadang sisa kosong berarti habis.
      var belum = kirim && sisa == null && (iso === hariIni || iso >= SISA_WAJIB_MULAI);
      // [0 kirim, 1 sisa, 2 laku, 3 hak, 4 status, 5 kresek, 6 tipe, 7 harga jual/pcs, 8 dibayar, 9 tagihan, 10 saldo kemarin]
      rows[nama] = [kirim, sisa, belum ? null : Number(r[7]) || 0, belum ? null : Number(r[10]) || 0, String(r[13] || ''), kres,
                    String((tipe[i] || [''])[0]).toUpperCase() === 'TRANSFER' ? 'transfer' : 'cash', Number(r[4]) || 0, Number(r[14]) || 0, Number(r[12]) || 0, Number(r[11]) || 0];
      ada = true;
    }
    var pk = {};
    (log[iso] || []).forEach(function (e) { (pk[e.nama] = pk[e.nama] || []).push([e.barang, e.pack, e.total, e.cara]); });
    if (ada || Object.keys(pk).length) out[iso] = { label: m[1], transfer: sh.getRange('C151').getDisplayValue() === 'Sudah Ditransfer', rows: rows, pkg: pk };
  });
  return out;
}

// Riwayat lama dari file Arsip (kolom: Tanggal, Nama Mitra, Ukuran, Kirim, Sisa, Laku, Hak Mitra). Nama mitra di arsip sudah dirapikan.
function arsipHari_(hariIni) {
  var cache = CacheService.getScriptCache(), key = 'arsip2:' + hariIni, isi = null;
  try { isi = JSON.parse(cache.get(key) || 'null'); } catch (e) {}
  if (isi) return isi;
  isi = {};
  var batas = iso_(new Date(tgl_(hariIni).getTime() - RIWAYAT_HARI * 86400000));
  try {
    SpreadsheetApp.openById(ARSIP_ID).getSheets()[0].getDataRange().getValues().slice(1).forEach(function (r) {
      var d = r[0], iso = d && typeof d.getTime === 'function' ? iso_(d) : String(d).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso >= RIWAYAT_MULAI || iso < batas || !String(r[1]).trim()) return;
      var h = isi[iso] || (isi[iso] = { label: HARI[tgl_(iso).getDay()], transfer: false, rows: {}, pkg: {}, mulai: '', arsip: true });
      h.rows[String(r[1]).trim()] = [Number(r[3]) || 0, Number(r[4]) || 0, Number(r[5]) || 0, Number(r[6]) || 0, '', 0, 'cash', String(r[2] || '').trim()]; // [7] = ukuran (harga jual ditaksir dari tabel harga)
    });
  } catch (e) { return {}; } // arsip tidak bisa dibuka: tampilkan data mingguan saja
  try { cache.put(key, JSON.stringify(isi), 21600); } catch (e) {}
  return isi;
}

// Semua hari sejak RIWAYAT_MULAI dari semua file laporan. File minggu lama disimpan di cache 6 jam, minggu berjalan 1 menit.
function semuaHari_(hariIni) {
  var batas = Math.max(tgl_(RIWAYAT_MULAI).getTime(), tgl_(hariIni).getTime() - RIWAYAT_HARI * 86400000) - 86400000;
  var it = DriveApp.getFolderById(FOLDER_ID).searchFiles(
    'title contains "Laporan" and mimeType = "application/vnd.google-apps.spreadsheet" and trashed = false');
  var files = [];
  while (it.hasNext()) {
    var f = it.next(), ss = SpreadsheetApp.open(f), mulai = mulaiMinggu_(ss);
    if (mulai >= batas) files.push({ ss: ss, f: f, mulai: mulai });
  }
  files.sort(function (a, b) { return a.mulai - b.mulai; });
  var cache = CacheService.getScriptCache(), hari = arsipHari_(hariIni);
  files.forEach(function (x, i) {
    var terakhir = i === files.length - 1, key = 'wk2:' + x.ss.getId() + ':' + x.f.getLastUpdated().getTime() + ':' + hariIni, isi = null;
    try { isi = JSON.parse(cache.get(key) || 'null'); } catch (e) {}
    if (!isi) { isi = hariDariFile_(x.ss, x.mulai, hariIni); try { cache.put(key, JSON.stringify(isi), terakhir ? 60 : 21600); } catch (e) {} }
    // File yang minggunya mulai lebih akhir menang kalau tanggalnya kembar (file peralihan 23-29 Nov)
    Object.keys(isi).forEach(function (iso) { isi[iso].mulai = iso_(new Date(x.mulai)); hari[iso] = isi[iso]; });
  });
  return hari;
}

// Laporan mitra: diambil dari simpanan (disusun siapkanLaporanMitra tiap 10 menit) supaya tetap cepat walau banyak mitra
// membuka bersamaan. Kalau simpanan belum ada, disusun langsung lalu disimpan 10 menit.
function mitra_(k, pre) {
  if (!/^[a-z0-9]{6,16}$/.test(k)) return { ok: false, pesan: 'Link tidak dikenal. Minta link terbaru ke Aa.' };
  var hariIni0 = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'), cache = CacheService.getScriptCache();
  if (!pre) {
    var c = cache.get('mr:' + verMitra_() + ':' + k);
    if (c) { try { var o = JSON.parse(c); if (o.hariIni === hariIni0) return o; } catch (e) {} }
    var hasil = susunMitra_(k, null);
    if (hasil.ok) { var js = JSON.stringify(hasil); if (js.length < 95000) try { cache.put('mr:' + verMitra_() + ':' + k, js, 600); } catch (e) {} }
    return hasil;
  }
  return susunMitra_(k, pre);
}
// Data mitra diubah (masuk/sisa/bayar): buang simpanan laporan mitra itu, supaya langsung tampil angka baru
function lupaLaporanMitra_(nama) {
  try {
    var o = nama.map(orang_), kode = {};
    SpreadsheetApp.openById(PORTAL_ID).getSheetByName('Mitra').getDataRange().getDisplayValues().slice(3).forEach(function (r) {
      var kd = String(r[1]).trim(); if (kd && o.indexOf(orang_(String(r[0]).trim())) >= 0) kode[kd] = 1;
    });
    var ver = verMitra_(), keys = Object.keys(kode).map(function (k) { return 'mr:' + ver + ':' + k; });
    if (keys.length) CacheService.getScriptCache().removeAll(keys);
  } catch (e) {}
}
// Versi simpanan laporan: naik tiap ada perubahan di Kelola (harga, mitra, kresek) supaya laporan lama tidak dipakai
function verMitra_() { return CacheService.getScriptCache().get('mrVer') || '0'; }
// pre = data yang sudah dibaca sekali untuk semua mitra (dipakai siapkanLaporanMitra)
function siapPre_() {
  var ps = SpreadsheetApp.openById(PORTAL_ID), rn = ps.getSheetByName('Riwayat Nama'), hariIni = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return { kode: ps.getSheetByName('Mitra').getDataRange().getDisplayValues(), rnVal: rn ? rn.getDataRange().getValues() : null, rnDisp: rn ? rn.getDataRange().getDisplayValues() : null,
    hariIni: hariIni, semua: semuaHari_(hariIni), uk: ukuranKresek_(), hk: hargaKresek_() };
}
function siapkanLaporanMitra() {
  var tz = Session.getScriptTimeZone(), jam = Number(Utilities.formatDate(new Date(), tz, 'H')) * 60 + Number(Utilities.formatDate(new Date(), tz, 'm'));
  if (jam < 270 || jam >= 1320) return 'malam, dilewati';   // 04.30–22.00 saja, hemat kuota
  var props = PropertiesService.getScriptProperties(), cache = CacheService.getScriptCache();
  // Sidik data: kapan file laporan & Portal terakhir berubah. Tidak berubah → tidak perlu disusun ulang.
  var it = DriveApp.getFolderById(FOLDER_ID).searchFiles('title contains "Laporan" and mimeType = "application/vnd.google-apps.spreadsheet" and trashed = false'), sidik = [];
  while (it.hasNext()) { var f = it.next(); sidik.push(f.getId() + ':' + f.getLastUpdated().getTime()); }
  sidik.sort(); sidik.push('P:' + DriveApp.getFileById(PORTAL_ID).getLastUpdated().getTime(), Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'));
  var fp = sidik.join('|');
  fp += '|' + verMitra_();
  if (props.getProperty('mrSidik') === fp && cache.get('mr:siap')) return 'tidak ada perubahan';
  var pre = siapPre_(), kodeAda = {}, isi = {}, n = 0, ver = verMitra_();
  pre.kode.slice(3).forEach(function (r) { var kd = String(r[1]).trim(); if (/^[a-z0-9]{6,16}$/.test(kd)) kodeAda[kd] = 1; });
  Object.keys(kodeAda).forEach(function (kd) {
    try { var h = susunMitra_(kd, pre); if (!h.ok) return; var js = JSON.stringify(h); if (js.length < 95000) { isi['mr:' + ver + ':' + kd] = js; n++; } } catch (e) {}
  });
  // putAll dibagi kecil-kecil (batas total per panggilan)
  var kunci = Object.keys(isi), bag = {}, ukur = 0;
  kunci.forEach(function (k2, i) { bag[k2] = isi[k2]; ukur += isi[k2].length; if (ukur > 800000 || i === kunci.length - 1) { cache.putAll(bag, 21600); bag = {}; ukur = 0; } });
  cache.put('mr:siap', String(Date.now()), 21600); props.setProperty('mrSidik', fp);
  return n + ' laporan mitra disiapkan';
}
function susunMitra_(k, pre) {
  var kode = pre ? pre.kode : SpreadsheetApp.openById(PORTAL_ID).getSheetByName('Mitra').getDataRange().getDisplayValues(), produk = [], punyaKode = {};
  kode.forEach(function (r) { var n = String(r[0]).trim(); if (!n) return; punyaKode[n] = 1; if (String(r[1]).trim() === k) produk.push(n); });
  var rnLamaVal = pre ? pre.rnVal : (function () { var x = SpreadsheetApp.openById(PORTAL_ID).getSheetByName('Riwayat Nama'); return x ? x.getDataRange().getValues() : null; })();
  if (rnLamaVal) rnLamaVal.slice(1).forEach(function (r) { if (String(r[0]).trim()) punyaKode[String(r[0]).trim()] = 1; });
  // Produk lain milik orang yang sama tapi terlanjur punya kode sendiri ikut tampil (link lama tetap jalan)
  var orangK = produk.map(orang_);
  if (produk.length) kode.forEach(function (r) { var n = String(r[0]).trim(); if (n && String(r[1]).trim() && produk.indexOf(n) < 0 && orangK.indexOf(orang_(n)) >= 0) produk.push(n); });
  // Nama lama dari menu Kelola (sheet Riwayat Nama) ikut dicocokkan, supaya riwayat sebelum ganti nama tetap tampil
  var namaLama = [], rnDisp = pre ? pre.rnDisp : (function () { var x = SpreadsheetApp.openById(PORTAL_ID).getSheetByName('Riwayat Nama'); return x ? x.getDataRange().getDisplayValues() : null; })();
  if (rnDisp) { var rv = rnDisp.slice(1), ubah = true;
    while (ubah) { ubah = false; rv.forEach(function (x) { var l = String(x[0]).trim(), b2 = String(x[1]).trim(); if (l && (produk.indexOf(b2) >= 0 || namaLama.indexOf(b2) >= 0) && produk.indexOf(l) < 0 && namaLama.indexOf(l) < 0) { namaLama.push(l); ubah = true; } }); } }
  var dasar = function (n) { return n.replace(/\s*\(.*\)\s*$/, ''); }, basis = produk.map(dasar);
  // shortcut: dicocokkan dengan nama yang sekarang; kalau nama mitra diganti, riwayat dengan nama lama tidak ikut tampil
  if (!produk.length) return { ok: false, pesan: 'Link tidak dikenal. Minta link terbaru ke Aa.' };
  var hariIni = pre ? pre.hariIni : Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var semua = pre ? pre.semua : semuaHari_(hariIni), uk = pre ? pre.uk : ukuranKresek_(), hk = pre ? pre.hk : hargaKresek_(), minggu = {}, tipe = 'cash';
  Object.keys(semua).sort().forEach(function (iso) {
    var h = semua[iso], item = [];
    // Arsip lama kadang memakai varian nama (mis. "Ibu Bacang (Large)"); ikut dihitung kalau nama dasarnya sama dan nama itu bukan milik kode lain
    var nama = Object.keys(h.rows).filter(function (n) { return produk.indexOf(n) >= 0 || namaLama.indexOf(n) >= 0 || (h.arsip && !punyaKode[n] && basis.indexOf(dasar(n)) >= 0); });
    nama.forEach(function (n) {
      var r = h.rows[n]; if (!r) return;
      if (r[6] === 'transfer') tipe = 'transfer';
      item.push({ nama: n, kirim: r[0], sisa: r[1], laku: r[2], rp: r[3], status: r[4], kresek: r[5] });
    });
    var j = jumatDari_(iso);
    // Minggu mulai dari tanggal awal file laporannya, atau hari pertama yang ada di arsip (tidak lebih awal dari Sabtu)
    var awal = h.mulai && h.mulai < iso ? h.mulai : iso, sabtu = iso_(new Date(tgl_(j).getTime() - 6 * 86400000));
    if (awal < sabtu) awal = sabtu;
    if (!minggu[j]) minggu[j] = { jumat: j, mulai: awal, hari: [], transfer: false };
    else if (awal < minggu[j].mulai) minggu[j].mulai = awal;
    if (h.label === 'Jumat') minggu[j].transfer = h.transfer;
    var pack = [];
    produk.concat(namaLama).forEach(function (n) { ((h.pkg || {})[n] || []).forEach(function (e) { pack.push({ nama: n, barang: e[0], pack: e[1], total: e[2], cara: e[3] }); }); });
    if (item.length || pack.length) minggu[j].hari.push({ iso: iso, label: h.label, item: item, pack: pack });
  });
  var ukuran = {}; produk.forEach(function (n) { ukuran[n] = infoKresek_(n, uk, hk); });
  return {
    ok: true, nama: produk[0].replace(/\s*\(.*\)\s*$/, ''), produk: produk, tipe: tipe, ukuran: ukuran,
    hariIni: hariIni, kresekMulai: KRESEK_MULAI, minggu: Object.keys(minggu).sort().map(function (j) { return minggu[j]; })
  };
}

/* ---------- Kelola (khusus owner): data mitra, harga setor, packaging, kresek ---------- */

var DATABASE_ID = '123WM_ptvSpmihW_ozPfAXf02ZX22lencyYPx7cqprYM'; // "Database Mitra Aa Jidun (PRIVAT)", sheet "Data Mitra"
var DB_AWAL = 6;   // baris data pertama di Database Mitra
// Kolom Database: A No, B Nama, C Ukuran, D Status, E WA, G Cara Bayar, H Bank, I Rekening, J Atas Nama, M Sapaan, N Panggilan, O Produk, P Nama lama

function susunNama_(sapaan, panggilan, produk) {
  var n = [sapaan, panggilan].map(function (x) { return String(x || '').trim(); }).filter(String).join(' ');
  produk = String(produk || '').trim();
  return n ? n + (produk ? ' (' + produk + ')' : '') : produk;
}

function dbSheet_() { return SpreadsheetApp.openById(DATABASE_ID).getSheetByName('Data Mitra'); }

// Baris Database untuk nama tertentu (cocok di kolom B atau kolom P "nama di laporan lama"); 0 kalau tidak ada
function dbBaris_(sh, nama) {
  var v = sh.getRange(DB_AWAL, 1, Math.max(1, sh.getLastRow() - DB_AWAL + 1), 16).getDisplayValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][1]).trim() === nama || String(v[i][15]).trim() === nama) return DB_AWAL + i;
  return 0;
}

// Kunci hari-hari sebelum hari ini: rumus diganti nilainya sekarang, supaya perubahan harga/ukuran tidak mengubah yang sudah lewat
function kunciLewat_(ss, hariIni, kolom, baris) {
  var mulai = mulaiMinggu_(ss);
  ss.getSheets().forEach(function (sh) {
    var m = sh.getName().match(POLA_HARI); if (!m) return;
    var d = new Date(new Date(mulai).getFullYear(), BLN.indexOf(m[3]), Number(m[2]));
    if (d.getTime() < mulai - 86400000) d.setFullYear(d.getFullYear() + 1);
    if (iso_(d) >= hariIni) return;
    var k = kolom.split(':'), r = sh.getRange(k[0] + (baris || BARIS_AWAL) + ':' + k[1] + (baris || BARIS_AKHIR));
    r.setValues(r.getValues());
  });
}

function kodeBaru_(ada) {
  var huruf = 'abcdefghjkmnpqrstuvwxyz23456789', k;
  do { k = ''; for (var i = 0; i < 8; i++) k += huruf.charAt(Math.floor(Math.random() * huruf.length)); } while (ada[k]);
  return k;
}

function kelola_(sesi, req) {
  if (req.aksi !== 'kelolaData' && req.aksi !== 'kelolaLaporan' && req.aksi !== 'kelolaAbsen') { var ck = CacheService.getScriptCache(); ck.put('mrVer', String(Date.now()), 21600); ck.remove('dbRek'); }
  var hariIni = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var tgl = tanggal_(sesi, hariIni), b = bukaSheet_(tgl), ss = b.ss, ms = ss.getSheetByName('Master Supplier');
  var ps = SpreadsheetApp.openById(PORTAL_ID);
  if (req.aksi === 'kelolaData') return kelolaData_(ss, ms, ps);
  if (req.aksi === 'kelolaMitra') return kelolaMitra_(sesi, req.m || {}, ss, ms, ps, hariIni);
  // Data diri satu orang (WA, rekening, sapaan, cara bayar) disimpan ke semua golongannya sekaligus
  if (req.aksi === 'kelolaMitraBanyak') {
    var list = (req.list || []).slice(0, 10), hasil = { ok: true };
    for (var i = 0; i < list.length && hasil.ok; i++) hasil = kelolaMitra_(sesi, list[i] || {}, ss, ms, ps, hariIni);
    return list.length ? hasil : { ok: false, pesan: 'Tidak ada data.' };
  }
  if (req.aksi === 'kelolaLaporan') return laporan_(sesi, hariIni);
  if (req.aksi === 'kelolaKasOwner') return req.jenis ? kasOwner_(sesi, req, SpreadsheetApp.openById(PORTAL_ID), hariIni) : { ok: false };
  if (req.aksi === 'kelolaAbsen') return absenData_(SpreadsheetApp.openById(PORTAL_ID));
  if (req.aksi === 'kelolaAbsenSet') return absenSet_(sesi, req, SpreadsheetApp.openById(PORTAL_ID), hariIni);
  if (req.aksi === 'kelolaAmbilGaji') return ambilGaji_(sesi, req, SpreadsheetApp.openById(PORTAL_ID), hariIni);
  if (req.aksi === 'kelolaKaryawan') return karyawanSimpan_(sesi, req.rows || [], SpreadsheetApp.openById(PORTAL_ID));
  if (req.aksi === 'kelolaHapus') return kelolaHapus_(sesi, String(req.nama || '').trim(), ss, ms, ps, hariIni);
  if (req.aksi === 'kelolaHarga') return kelolaHarga_(sesi, req.rows || [], ss, ms, ps, hariIni);
  if (req.aksi === 'kelolaPkg') return kelolaPkg_(sesi, req.rows || [], ss, ps);
  if (req.aksi === 'kelolaKresek') return kelolaKresek_(sesi, req.rows || [], ps);
  if (req.aksi === 'kelolaTambahLama') return tambahKeMingguLama_(sesi, req, ms, ps, hariIni);
  return { ok: false, pesan: 'Aksi tidak dikenal.' };
}

function kelolaData_(ss, ms, ps) {
  var mv = ms.getRange(BARIS_AWAL, 1, BARIS_AKHIR - BARIS_AWAL + 1, 10).getValues();
  var harga = [];
  mv.slice(0, 17).forEach(function (r) { if (String(r[7]).trim()) harga.push([String(r[7]).trim(), Number(r[8]) || 0, Number(r[9]) || 0]); });
  var db = dbSheet_(), dv = db ? db.getRange(DB_AWAL, 1, Math.max(1, db.getLastRow() - DB_AWAL + 1), 16).getDisplayValues() : [];
  var kode = {}; ps.getSheetByName('Mitra').getDataRange().getDisplayValues().slice(3).forEach(function (r) { if (r[0]) kode[String(r[0]).trim()] = String(r[1]).trim(); });
  var uk = ukuranKresek_(), mitra = [];
  mv.forEach(function (r, i) {
    var n = String(r[1]).trim(); if (!n) return;
    var d = dv.filter(function (x) { return String(x[1]).trim() === n || String(x[15]).trim() === n; })[0] || [];
    mitra.push({ nama: n, ukuran: String(r[2]), cara: String(r[5]).toUpperCase() === 'TRANSFER' ? 'Transfer' : 'Cash', status: d[3] || 'Aktif',
      sapaan: d[12] || '', panggilan: d[13] || '', produk: d[14] || (d.length ? '' : n), wa: d[4] || '', bank: d[7] || '', rek: d[8] || '', an: d[9] || '',
      kresek: uk[n] || UKURAN_DEFAULT, kode: kode[n] || '' });
  });
  var pkg = pkgBarang_(ss).map(function (x) { var r = ss.getSheetByName('Stok Packaging').getRange(x.baris, 1, 1, 9).getValues()[0]; return [x.nama, Number(r[3]) || 0, x.harga, x.batas]; });
  var hk = hargaKresek_(), kresek = Object.keys(hk).map(Number).sort(function (a, b) { return a - b; }).map(function (u) { return [u, hk[u]]; });
  return { ok: true, mitra: mitra, harga: harga, pkg: pkg, kresek: kresek };
}

function kelolaMitra_(sesi, m, ss, ms, ps, hariIni) {
  var nama = susunNama_(m.sapaan, m.panggilan, m.produk), lama = String(m.lama || '').trim();
  if (!nama) return { ok: false, pesan: 'Isi nama panggilan atau produk dulu.' };
  var harga = kelolaData_(ss, ms, ps).harga.map(function (h) { return h[0]; });
  if (harga.indexOf(m.ukuran) < 0) return { ok: false, pesan: 'Ukuran tidak dikenal.' };
  var cara = m.cara === 'Transfer' ? 'TRANSFER' : 'CASH', status = m.status === 'Berhenti' ? 'Berhenti' : 'Aktif', kres = Number(m.kresek) || UKURAN_DEFAULT;
  var nm = ms.getRange(BARIS_AWAL, 2, BARIS_AKHIR - BARIS_AWAL + 1, 1).getDisplayValues().map(function (r) { return String(r[0]).trim(); });
  var dobel = nm.some(function (n) { return n === nama && n !== lama; });
  if (dobel) return { ok: false, pesan: 'Nama "' + nama + '" sudah dipakai mitra lain. Tambahkan pembeda, misalnya produknya.' };
  var mitraSh = ps.getSheetByName('Mitra'), mv = mitraSh.getDataRange().getDisplayValues(), kodeAda = {};
  mv.forEach(function (r) { if (r[1]) kodeAda[String(r[1]).trim()] = 1; });
  var db = dbSheet_(), r, kode = '';
  if (lama) {
    var i = nm.indexOf(lama); if (i < 0) return { ok: false, pesan: 'Mitra tidak ditemukan di file minggu ini. Muat ulang.' };
    r = BARIS_AWAL + i;
    var sebelum = ms.getRange(r, 2, 1, 5).getDisplayValues()[0];
    if (sebelum[1] !== m.ukuran) kunciLewat_(ss, hariIni, 'C:E', r);   // ukuran berubah: hari lalu tetap pakai harga lama
    ms.getRange(r, 2, 1, 2).setValues([[nama, m.ukuran]]); ms.getRange(r, 6).setValue(cara);
    if (nama !== lama) {
      // Ganti nama di semua tempat yang mencocokkan nama: Portal Mitra (kode tetap), Ukuran Kresek, catatan packaging minggu ini
      for (var a = 3; a < mv.length; a++) if (String(mv[a][0]).trim() === lama) {
        mitraSh.getRange(a + 1, 1).setValue(nama); kode = mv[a][1];
        // Nama orangnya berubah (mis. "Ibu Lin (Suami)" -> "Pa Lin") dan kodenya dipakai orang lain: buat kode & link sendiri
        var dipakaiLain = mv.some(function (x, j) { return j >= 3 && j !== a && String(x[1]).trim() === String(kode).trim() && String(x[0]).trim() !== lama; });
        if (kode && orang_(nama) !== orang_(lama) && dipakaiLain) {
          kode = kodeBaru_(kodeAda); kodeAda[kode] = 1;
          mitraSh.getRange(a + 1, 2, 1, 2).setValues([[kode, 'https://pusatjajananaajidun.github.io/aplikasi-lapak/mitra.html?k=' + kode]]);
        }
      }
      var rl = ps.getSheetByName('Riwayat Nama') || ps.insertSheet('Riwayat Nama');
      if (rl.getLastRow() === 0) rl.appendRow(['Nama lama', 'Nama baru', 'Tanggal']);
      rl.appendRow([lama, nama, hariIni]);
      var sp = ss.getSheetByName('Stok Packaging');
      if (sp) { var lg = sp.getRange(LOG_AWAL, 2, LOG_AKHIR - LOG_AWAL + 1, 1).getValues(); lg.forEach(function (x, k) { if (String(x[0]).trim() === lama) sp.getRange(LOG_AWAL + k, 2).setValue(nama); }); }
    }
  } else {
    var kosong = nm.indexOf(''); if (kosong < 0) return { ok: false, pesan: 'Tabel mitra minggu ini penuh (100 baris). Kabari Claude.' };
    r = BARIS_AWAL + kosong;
    ms.getRange(r, 2, 1, 3).setValues([[nama, m.ukuran, 0]]); ms.getRange(r, 6).setValue(cara);
    // Produk baru untuk orang yang sudah ada: pakai kodenya, supaya laporan & transfer tetap satu
    for (var z = 3; z < mv.length && !kode; z++) if (mv[z][1] && orang_(mv[z][0]) === orang_(nama)) kode = String(mv[z][1]).trim();
    if (!kode) kode = kodeBaru_(kodeAda);
    mitraSh.appendRow([nama, kode, 'https://pusatjajananaajidun.github.io/aplikasi-lapak/mitra.html?k=' + kode]);
  }
  // Database Mitra (sumber untuk file minggu depan)
  if (db) {
    var dr = lama ? dbBaris_(db, lama) : 0;
    if (!dr) { dr = Math.max(db.getLastRow() + 1, DB_AWAL); db.getRange(dr, 1).setValue(dr - DB_AWAL + 1); db.getRange(dr, 16).setValue(nama); }
    var bCel = db.getRange(dr, 2);
    if (!bCel.getFormula()) {
      var atas = dr > DB_AWAL ? db.getRange(dr - 1, 2).getFormulaR1C1() : '';
      if (atas && !lama) bCel.setFormulaR1C1(atas); else bCel.setValue(nama);
    }
    db.getRange(dr, 3, 1, 3).setValues([[m.ukuran, status, m.wa || '']]);
    db.getRange(dr, 7, 1, 4).setValues([[m.cara === 'Transfer' ? 'Transfer' : 'Cash', m.bank || '', m.rek || '', m.an || '']]);
    db.getRange(dr, 13, 1, 3).setValues([[m.sapaan || '', m.panggilan || '', m.produk || '']]);
  }
  // Ukuran kresek
  var ks = ps.getSheetByName('Ukuran Kresek'), kv = ks.getDataRange().getDisplayValues(), ada = 0;
  for (var q = 1; q < kv.length; q++) if (String(kv[q][0]).trim() === (lama || nama) || String(kv[q][0]).trim() === nama) { ks.getRange(q + 1, 1, 1, 2).setValues([[nama, kres]]); ada = 1; break; }
  if (!ada) { var kr = 2; while (String(ks.getRange(kr, 1).getValue()).trim()) kr++; ks.getRange(kr, 1, 1, 2).setValues([[nama, kres]]); }
  catatLog_(sesi, hariIni, nama, lama ? 'ubah mitra' : 'mitra baru', lama || '', nama + ' · ' + m.ukuran + ' · ' + m.cara + ' · ' + status);
  try { sinkronProduk_(ps, ss, sesi.nama); } catch (e) {}   // katalog Produk ikut nama/produk terbaru
  return { ok: true, nama: nama, kode: kode, link: kode ? 'https://pusatjajananaajidun.github.io/aplikasi-lapak/mitra.html?k=' + kode : '' };
}

function kelolaHarga_(sesi, rows, ss, ms, ps, hariIni) {
  var bersih = rows.filter(function (x) { return String(x[0] || '').trim(); }).map(function (x) { return [String(x[0]).trim(), Math.round(Number(x[1]) || 0), Math.round(Number(x[2]) || 0)]; });
  if (!bersih.length || bersih.length > 17) return { ok: false, pesan: 'Tabel harga tidak valid (maksimal 17 ukuran).' };
  if (bersih.some(function (x) { return x[1] <= 0 || x[2] <= 0 || x[1] > x[2]; })) return { ok: false, pesan: 'Harga setor harus lebih dari 0 dan tidak boleh lebih besar dari harga jual.' };
  var dipakai = ms.getRange(BARIS_AWAL, 2, BARIS_AKHIR - BARIS_AWAL + 1, 2).getDisplayValues().filter(function (r) { return String(r[0]).trim(); }).map(function (r) { return String(r[1]).trim(); });
  var hilang = dipakai.filter(function (u, i) { return u && dipakai.indexOf(u) === i && !bersih.some(function (x) { return x[0] === u; }); });
  if (hilang.length) return { ok: false, pesan: 'Ukuran ' + hilang.join(', ') + ' masih dipakai mitra. Ganti dulu ukuran mitranya sebelum menghapus.' };
  kunciLewat_(ss, hariIni, 'D:E');   // semua mitra: hari lalu tetap pakai harga lama
  var isi = []; for (var i = 0; i < 17; i++) isi.push(bersih[i] || ['', '', '']);
  ms.getRange(BARIS_AWAL, 8, 17, 3).setValues(isi);
  catatLog_(sesi, hariIni, '-', 'ubah harga setor', '', bersih.map(function (x) { return x[0] + ' ' + x[1] + '/' + x[2]; }).join(', '));
  return { ok: true };
}

// rows: [nama, modal/pack, jual/pack, batas restock, isi/pack (pcs), pack per dus, jual per dus]; hanya owner (harga barang)
function kelolaPkg_(sesi, rows, ss, ps) {
  if (sesi.peran !== 'owner') return { ok: false, pesan: 'Barang dan harga packaging hanya bisa diubah owner.' };
  var sp = ss.getSheetByName('Stok Packaging'); if (!sp) return { ok: false, pesan: 'Sheet Stok Packaging tidak ada.' };
  var hariIni = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  // Kunci harga di catatan yang sudah ada (kolom E-G Tabel 2), supaya harga baru hanya berlaku ke depan
  var lg = sp.getRange(LOG_AWAL, 3, LOG_AKHIR - LOG_AWAL + 1, 1).getValues();
  lg.forEach(function (x, k) { if (String(x[0]).trim()) { var c = sp.getRange(LOG_AWAL + k, 5, 1, 3); c.setValues(c.getValues()); } });
  var t = sp.getRange(3, 1, 8, 9).getValues();
  rows.forEach(function (x) {
    var n = String(x[0] || '').trim(); if (!n) return;
    var i = -1; for (var k = 0; k < t.length; k++) if (String(t[k][0]).trim() === n) { i = k; break; }
    if (i < 0) { for (k = 0; k < t.length; k++) if (!String(t[k][0]).trim()) { i = k; break; } if (i < 0) return; sp.getRange(3 + i, 1).setValue(n); sp.getRange(3 + i, 3).setValue(0); t[i][0] = n; }
    sp.getRange(3 + i, 4, 1, 2).setValues([[Math.round(Number(x[1]) || 0), Math.round(Number(x[2]) || 0)]]);
    sp.getRange(3 + i, 9).setValue(Math.round(Number(x[3]) || 0));
    if (x.length > 4) {
      if (Number(x[4]) > 0) sp.getRange(3 + i, 2).setValue(Math.round(Number(x[4])));
      var info = sheetPkgInfo_(ps), iv = info.getDataRange().getValues(), bi = 0;
      for (var q = 1; q < iv.length; q++) if (String(iv[q][0]).trim() === n) { bi = q + 1; break; }
      var baru = [n, Math.round(Number(x[5]) || 0), Math.round(Number(x[6]) || 0)];
      if (bi) info.getRange(bi, 1, 1, 3).setValues([baru]); else info.appendRow(baru);
    }
  });
  CacheService.getScriptCache().remove('pkgInfo');
  catatLog_(sesi, hariIni, '-', 'ubah harga packaging', '', rows.map(function (x) { return x[0] + ' ' + x[2]; }).join(', '));
  return { ok: true };
}

function kelolaKresek_(sesi, rows, ps) {
  var ks = ps.getSheetByName('Ukuran Kresek'), hariIni = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var bersih = rows.filter(function (x) { return Number(x[0]) > 0 && Number(x[1]) > 0; }).map(function (x) { return [Math.round(Number(x[0])), Math.round(Number(x[1]))]; });
  if (!bersih.length) return { ok: false, pesan: 'Tabel kresek kosong.' };
  ks.getRange('D2:E30').clearContent();
  ks.getRange(2, 4, bersih.length, 2).setValues(bersih);
  catatLog_(sesi, hariIni, '-', 'ubah harga kresek', '', bersih.map(function (x) { return x[0] + '=' + x[1]; }).join(', '));
  return { ok: true };
}

// Hapus mitra dari tabel minggu ini. Hanya boleh kalau minggu ini belum ada setoran, saldo, atau packaging atas namanya
// (biasanya mitra yang salah input). Yang sudah pernah setor pakai Status Berhenti supaya laporannya tetap utuh.
function kelolaHapus_(sesi, nama, ss, ms, ps, hariIni) {
  var nm = ms.getRange(BARIS_AWAL, 2, BARIS_AKHIR - BARIS_AWAL + 1, 1).getDisplayValues().map(function (r) { return String(r[0]).trim(); });
  var i = nm.indexOf(nama); if (!nama || i < 0) return { ok: false, pesan: 'Mitra tidak ditemukan. Muat ulang.' };
  var r = BARIS_AWAL + i, dipakai = '';
  ss.getSheets().forEach(function (sh) {
    if (dipakai || !POLA_HARI.test(sh.getName())) return;
    var v = sh.getRange(r, 1, 1, 12).getValues()[0];
    if (v[5] !== '' || v[6] !== '' || Number(v[11])) dipakai = sh.getName();
  });
  if (!dipakai && Number(ms.getRange(r, 4).getValue())) dipakai = 'saldo awal minggu';
  var sp = ss.getSheetByName('Stok Packaging');
  if (!dipakai && sp && sp.getRange(LOG_AWAL, 2, LOG_AKHIR - LOG_AWAL + 1, 1).getDisplayValues().some(function (x) { return String(x[0]).trim() === nama; })) dipakai = 'catatan packaging';
  if (dipakai) return { ok: false, pesan: nama + ' sudah ada data minggu ini (' + dipakai + '). Tidak bisa dihapus, ubah Status jadi Berhenti saja.' };
  ms.getRange(r, 2, 1, 3).setValues([['', '', '']]); ms.getRange(r, 6).setValue('');
  var ks = ps.getSheetByName('Ukuran Kresek'), kv = ks.getDataRange().getDisplayValues();
  for (var q = 1; q < kv.length; q++) if (String(kv[q][0]).trim() === nama) ks.getRange(q + 1, 1, 1, 2).setValues([['', '']]);
  var db = dbSheet_(), dr = db ? dbBaris_(db, nama) : 0;
  if (dr) db.getRange(dr, 4).setValue('Berhenti');   // data kontak tetap disimpan, tidak ikut minggu depan
  catatLog_(sesi, hariIni, nama, 'hapus mitra', nama, '(dihapus)');
  return { ok: true };
}

/* ---------- Kas harian & pengeluaran (Portal Mitra: sheet Kas Harian, Pengeluaran), diisi petugas ---------- */
// Batch 1 = uang cash yang dihitung siang, Batch 2 = cash waktu tutup + QRIS seharian. Cocok/tidaknya cuma di laporan owner.

function sheetKas_(ps) {
  var k = ps.getSheetByName('Kas Harian');
  if (!k) { k = ps.insertSheet('Kas Harian'); k.appendRow(['Tanggal', 'Batch 1 Cash', 'Batch 2 Cash', 'QRIS', 'Diisi oleh', 'Waktu', 'Modal pagi', 'Isi tas dihitung']); }
  else if (String(k.getRange(1, 7).getValue()) !== 'Modal pagi') k.getRange(1, 7, 1, 2).setValues([['Modal pagi', 'Isi tas dihitung']]);
  var p = ps.getSheetByName('Pengeluaran');
  if (!p) { p = ps.insertSheet('Pengeluaran'); p.appendRow(['Tanggal', 'Keterangan', 'Jumlah', 'Uang dari', 'Dicatat oleh', 'Waktu']); }
  var o = ps.getSheetByName('Kas Owner');
  if (!o) { o = ps.insertSheet('Kas Owner'); o.appendRow(['Tanggal', 'Jenis', 'Jumlah', 'Catatan', 'Dicatat oleh', 'Waktu']); }
  return { k: k, p: p, o: o };
}
/* ---------- Tugas karyawan (Portal Mitra: sheet Tugas, Tugas Selesai) ---------- */
// Ulang: 'Sekali' (tetap muncul sampai dicentang), 'Harian' (tiap hari), 'Mingguan' (tiap hari yang sama dengan tanggal mulai,
// tetap muncul sampai dicentang). Untuk: 'Semua' atau nama petugas. Semua petugas boleh menambah (catatan untuk besok).
var ULANG_TUGAS = ['Sekali', 'Harian', 'Mingguan'];
function sheetTugas_(ps) {
  var t = ps.getSheetByName('Tugas');
  if (!t) { t = ps.insertSheet('Tugas'); t.appendRow(['ID', 'Dibuat', 'Tugas', 'Keterangan', 'Untuk', 'Mulai', 'Ulang', 'Dibuat oleh', 'Aktif']); }
  var d = ps.getSheetByName('Tugas Selesai');
  if (!d) { d = ps.insertSheet('Tugas Selesai'); d.appendRow(['Tanggal', 'ID', 'Dicentang oleh', 'Waktu']); }
  return { t: t, d: d };
}
function tugasData_(sesi) {
  var ps = SpreadsheetApp.openById(PORTAL_ID), sh = sheetTugas_(ps), tz = Session.getScriptTimeZone(), hari = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var selesai = {};
  sh.d.getDataRange().getValues().forEach(function (r, i) { if (i && r[1]) (selesai[String(r[1])] = selesai[String(r[1])] || []).push({ tgl: isoSel_(r[0]), oleh: String(r[2]), jam: r[3] && typeof r[3].getTime === 'function' ? Utilities.formatDate(r[3], tz, 'HH:mm') : '' }); });
  var hD = tgl_(hari).getDay(), tugas = [];
  sh.t.getDataRange().getValues().forEach(function (r, i) {
    if (!i || !r[0] || r[8] === false || String(r[8]).toUpperCase() === 'FALSE') return;
    var id = String(r[0]), mulai = isoSel_(r[5]), ulang = ULANG_TUGAS.indexOf(String(r[6])) >= 0 ? String(r[6]) : 'Sekali', untuk = String(r[4] || 'Semua');
    if (!mulai || mulai > hari) return;
    if (sesi.peran !== 'owner' && untuk !== 'Semua' && untuk !== sesi.nama) return;
    // Tanggal jatuh tempo terakhir: sekali = mulai, harian = hari ini, mingguan = hari yang sama minggu ini/lalu
    var jatuh = ulang === 'Harian' ? hari : ulang === 'Mingguan' ? iso_(new Date(tgl_(hari).getTime() - ((hD - tgl_(mulai).getDay() + 7) % 7) * 86400000)) : mulai;
    if (jatuh < mulai) return;
    var s = (selesai[id] || []).filter(function (x) { return x.tgl >= jatuh; }).pop();
    if (s && s.tgl < hari) return;   // sudah beres di hari sebelumnya: tidak ditampilkan lagi
    tugas.push({ id: id, tugas: String(r[2]), ket: String(r[3] || ''), untuk: untuk, ulang: ulang, mulai: mulai, jatuh: jatuh, oleh: String(r[7] || ''),
      beres: !!s, beresOleh: s ? s.oleh : '', beresJam: s ? s.jam : '', bisaHapus: sesi.peran === 'owner' || String(r[7]) === sesi.nama });
  });
  // Rutin harian yang bisa dibaca dari isian aplikasi (kas & pesanan); masuk/sisa dihitung di HP dari data hari ini
  var kas = null; sheetKas_(ps).k.getDataRange().getValues().forEach(function (r, i) { if (i && r[0] && isoSel_(r[0]) === hari) kas = { m: r[6] !== '', c1: r[1] !== '', c2: r[2] !== '', tas: r[7] !== '' && r[7] != null }; });
  var besok = iso_(new Date(tgl_(hari).getTime() + 86400000)), psnBaru = pesananBaca_(sheetPesanan_(ps)).filter(function (o) { return o.status === 'Baru' && o.tgl <= besok; }).length;
  var orang = ps.getSheetByName('Petugas').getDataRange().getDisplayValues().slice(1).filter(function (r) { return r[0] && String(r[2] || 'petugas').toLowerCase() !== 'owner' && String(r[3] || 'Aktif').toLowerCase() !== 'nonaktif'; }).map(function (r) { return String(r[0]).trim(); });
  return { ok: true, hariIni: hari, tugas: tugas, kas: kas || { m: false, c1: false, c2: false, tas: false }, psnBaru: psnBaru, orang: orang };
}
function tugasSet_(sesi, req) {
  var ps = SpreadsheetApp.openById(PORTAL_ID), sh = sheetTugas_(ps), hari = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var cari = function (id) { var v = sh.t.getRange(1, 1, sh.t.getLastRow(), 9).getValues(); for (var i = 1; i < v.length; i++) if (String(v[i][0]) === String(id)) return { baris: i + 1, r: v[i] }; return null; };
  if (req.op === 'tambah') {
    var teks = String(req.tugas || '').trim().slice(0, 120), mulai = /^\d{4}-\d{2}-\d{2}$/.test(String(req.mulai)) && req.mulai >= hari ? req.mulai : hari;
    if (!teks) return { ok: false, pesan: 'Isi tugasnya dulu.' };
    var id = 'TG' + new Date().getTime().toString(36).toUpperCase() + Math.floor(Math.random() * 1296).toString(36).toUpperCase();
    sh.t.appendRow([id, new Date(), teks, String(req.ket || '').trim().slice(0, 160), String(req.untuk || 'Semua').slice(0, 40), tgl_(mulai), ULANG_TUGAS.indexOf(req.ulang) >= 0 ? req.ulang : 'Sekali', sesi.nama, true]);
    return { ok: true, id: id };
  }
  var t = cari(req.id); if (!t) return { ok: false, pesan: 'Tugas tidak ditemukan, muat ulang.' };
  if (req.op === 'centang') { sh.d.appendRow([tgl_(hari), String(req.id), sesi.nama, new Date()]); return { ok: true }; }
  if (req.op === 'batal') {
    var v = sh.d.getDataRange().getValues();
    for (var i = v.length - 1; i >= 1; i--) if (String(v[i][1]) === String(req.id) && isoSel_(v[i][0]) === hari) sh.d.deleteRow(i + 1);
    return { ok: true };
  }
  if (req.op === 'hapus') {
    if (sesi.peran !== 'owner' && String(t.r[7]) !== sesi.nama) return { ok: false, pesan: 'Hanya owner atau yang membuat tugas yang bisa menghapus.' };
    sh.t.getRange(t.baris, 9).setValue(false); return { ok: true };
  }
  return { ok: false, pesan: 'Aksi tidak dikenal.' };
}

// Uang dari: 'Laci kasir' (dari laci), 'Uang kas' (dari tas), 'Packaging' (dari tas, untuk beli stok packaging: mengurangi jatah packaging)
var DARI_KELUAR = ['Laci kasir', 'Uang kas', 'Packaging', 'Dompet packaging'];
function kasData_(sesi, iso) {
  var tgl = tanggal_(sesi, iso), sh = sheetKas_(SpreadsheetApp.openById(PORTAL_ID)), kas = null, keluar = [];
  sh.k.getDataRange().getValues().forEach(function (r, i) { if (i && r[0] && isoSel_(r[0]) === tgl.iso) kas = { c1: r[1] === '' ? null : Number(r[1]), c2: r[2] === '' ? null : Number(r[2]), q: r[3] === '' ? null : Number(r[3]), m: r[6] == null || r[6] === '' ? null : Number(r[6]), tas: r[7] == null || r[7] === '' ? null : Number(r[7]), oleh: String(r[4] || '') }; });
  sh.p.getDataRange().getValues().forEach(function (r, i) { if (i && r[0] && Number(r[2]) && isoSel_(r[0]) === tgl.iso) keluar.push({ baris: i + 1, ket: String(r[1]), jumlah: Number(r[2]), dari: String(r[3]), oleh: String(r[4] || '') }); });
  return { ok: true, tanggal: tgl.iso, sheet: tgl.nama, kas: kas, keluar: keluar };
}
function kasSimpan_(sesi, req) {
  var tgl = tanggal_(sesi, req.tanggal), sh = sheetKas_(SpreadsheetApp.openById(PORTAL_ID));
  var uang = function (x) { var n = Math.floor(Number(x)); return isNaN(n) || n < 0 || n > 100000000 ? null : n; };
  if (req.aksi === 'kasSet') {
    var v = sh.k.getDataRange().getValues(), baris = 0;
    for (var i = 1; i < v.length; i++) if (v[i][0] && isoSel_(v[i][0]) === tgl.iso) { baris = i + 1; break; }
    var lama = baris ? v[baris - 1] : [], row = [tgl_(tgl.iso)];
    for (var c = 1; c < 8; c++) row[c] = lama[c] == null ? '' : lama[c];
    [['c1', 1], ['c2', 2], ['q', 3], ['m', 6], ['tas', 7]].forEach(function (f) { if (req[f[0]] != null && req[f[0]] !== '') { var n = uang(req[f[0]]); if (n != null) row[f[1]] = n; } });
    row[4] = sesi.nama; row[5] = new Date();
    if (baris) sh.k.getRange(baris, 1, 1, 8).setValues([row]); else sh.k.appendRow(row);
    return { ok: true };
  }
  if (req.aksi === 'keluarSet') {
    var ket = String(req.ket || '').trim().slice(0, 120), j = uang(req.jumlah);
    if (!ket || !j) return { ok: false, pesan: 'Isi keterangan dan jumlahnya.' };
    sh.p.appendRow([tgl_(tgl.iso), ket, j, DARI_KELUAR.indexOf(req.dari) >= 0 ? req.dari : 'Laci kasir', sesi.nama, new Date()]);
    return { ok: true };
  }
  // keluarHapus: hanya catatan tanggal yang sama (petugas: hari ini)
  var b = Number(req.baris);
  if (!(b >= 2) || b > sh.p.getLastRow() || isoSel_(sh.p.getRange(b, 1).getValue()) !== tgl.iso) return { ok: false, pesan: 'Catatan tidak ditemukan, muat ulang.' };
  sh.p.getRange(b, 1, 1, 6).setValues([['', '', '', '', '', '']]);
  return { ok: true };
}

// Owner: uang masuk/keluar tas lapak dari/ke rekening atau dompet owner
var JENIS_OWNER = ['Transfer ke lapak', 'Ambil dari lapak', 'Ambil jatah packaging', 'Hitung dompet packaging'];
function kasOwner_(sesi, req, ps, hariIni) {
  var sh = sheetKas_(ps), j = Math.floor(Number(req.jumlah) || 0);
  if (JENIS_OWNER.indexOf(req.jenis) < 0 || j < 0 || (j === 0 && req.jenis !== 'Hitung dompet packaging') || j > 100000000) return { ok: false, pesan: 'Isi jenis dan jumlahnya.' };
  sh.o.appendRow([tgl_(hariIni), req.jenis, j, String(req.catatan || '').slice(0, 120), sesi.nama, new Date()]);
  return { ok: true };
}

/* ---------- Laporan owner: angka per hari sejak awal bulan lalu, dijumlah per hari/minggu/bulan di aplikasi ---------- */
function laporan_(sesi, hariIni) {
  var t = tgl_(hariIni), mulai = iso_(new Date(t.getFullYear(), t.getMonth() - 1, 1));
  var semua = semuaHari_(hariIni), ps = SpreadsheetApp.openById(PORTAL_ID), b = bukaSheet_(tanggal_(sesi, null));
  // Harga jual per ukuran (untuk data arsip lama) dan modal packaging per barang: pakai tabel minggu ini
  var jualUk = {}, hpp = {};
  b.ss.getSheetByName('Master Supplier').getRange(BARIS_AWAL, 8, 17, 3).getValues().forEach(function (r) { if (String(r[0]).trim()) jualUk[String(r[0]).trim()] = Number(r[2]) || 0; });
  var sp = b.ss.getSheetByName('Stok Packaging');
  if (sp) sp.getRange(3, 1, 8, 4).getValues().forEach(function (r) { if (String(r[0]).trim()) hpp[String(r[0]).trim()] = Number(r[3]) || 0; });
  var hari = {}, isi = function (iso) { return hari[iso] || (hari[iso] = { jual: 0, hak: 0, laku: 0, pkgJual: 0, pkgModal: 0, pkgCash: 0, pkgLuar: 0, pkgLuarCash: 0, pkgLuarBank: 0, keluarDompet: 0, dompetHitung: null, bayarCash: 0, keluar: 0, keluarLaci: 0, gaji: 0, psn: 0, psnKas: 0, ongkir: 0, keluarTas: 0, keluarPkg: 0, trf: 0, ambil: 0, ambilPkg: 0, kas: null, top: {} }); };
  Object.keys(semua).forEach(function (iso) {
    if (iso < mulai || iso > hariIni) return;
    var h = semua[iso], d = isi(iso);
    Object.keys(h.rows).forEach(function (n) {
      var r = h.rows[n]; if (r[2] == null) return;
      var harga = typeof r[7] === 'number' && r[7] ? r[7] : jualUk[r[7]] || 0, jual = r[2] * harga, o = orang_(n);
      d.jual += jual; d.hak += r[3]; d.laku += r[2];
      if (r[4] === 'Lunas Cash') d.bayarCash += r[8] || r[9] || 0;
      var tp = d.top[o] || (d.top[o] = [0, 0]); tp[0] += r[2]; tp[1] += jual;
    });
    Object.keys(h.pkg || {}).forEach(function (n) { h.pkg[n].forEach(function (e) { d.pkgJual += e[2]; d.pkgModal += e[1] * (hpp[e[0]] || 0); if (e[3] === 'cash') d.pkgCash += e[2];
      if (e[3] === 'luarCash' || e[3] === 'luarBank') { d.pkgLuar += e[2]; if (e[3] === 'luarCash') d.pkgLuarCash += e[2]; else d.pkgLuarBank += e[2]; } }); });
  });
  var ks = sheetKas_(ps);
  ks.k.getDataRange().getValues().forEach(function (r, i) { if (!i || !r[0]) return; var iso = isoSel_(r[0]); if (iso >= mulai && iso <= hariIni) isi(iso).kas = { b1: Number(r[1]) || 0, b2: Number(r[2]) || 0, q: Number(r[3]) || 0, m: Number(r[6]) || 0, tas: r[7] == null || r[7] === '' ? null : Number(r[7]) }; });
  ks.p.getDataRange().getValues().forEach(function (r, i) { if (!i || !r[0] || !Number(r[2])) return; var iso = isoSel_(r[0]); if (iso < mulai || iso > hariIni) return; var d = isi(iso), j = Number(r[2]), dr = String(r[3]); d.keluar += j; if (String(r[1]).indexOf(ONGKIR_KET) === 0) d.ongkir += j; if (dr === 'Uang kas') d.keluarTas += j; else if (dr === 'Packaging') d.keluarPkg += j; else if (dr === 'Dompet packaging') d.keluarDompet += j; else d.keluarLaci += j;
    (d.keluarItem = d.keluarItem || []).push([String(r[1]).slice(0, 60), j, dr]); });
  ks.o.getDataRange().getValues().forEach(function (r, i) { if (!i || !r[0] || (!Number(r[2]) && r[1] !== 'Hitung dompet packaging')) return; var iso = isoSel_(r[0]); if (iso < mulai || iso > hariIni) return; var d = isi(iso), j = Number(r[2]);
    if (r[1] === 'Hitung dompet packaging') d.dompetHitung = Number(r[2]) || 0;
    else if (r[1] === 'Transfer ke lapak') d.trf += j; else if (r[1] === 'Ambil jatah packaging') d.ambilPkg += j; else d.ambil += j; });
  sheetAbsen_(ps).a.getDataRange().getValues().forEach(function (r, i) { if (!i || !r[0] || String(r[2]) !== 'Masuk') return; var iso = isoSel_(r[0]); if (iso >= mulai && iso <= hariIni) isi(iso).gaji += Number(r[3]) || 0; });
  // Pesanan: uang masuk (DP/pelunasan) = penjualan di hari diterima; hak mitra di hari mitranya dibayar (dari laci)
  pesananBaca_(sheetPesanan_(ps)).forEach(function (o) {
    if (o.status === 'Batal') return;
    // psnLain: uang pesanan yang TIDAK masuk setoran harian (cara lama). Pesanan yang masuk setoran sudah dihitung sebagai penjualan jajanan.
    o.bayar.forEach(function (b) { if (b.tgl < mulai || b.tgl > hariIni) return; var d = isi(b.tgl); d.psn += b.jumlah; if (!o.masuk) d.psnLain = (d.psnLain || 0) + b.jumlah; if (b.lewat !== 'Transfer') d.psnKas += b.jumlah; });
    if (o.masuk) o.masuk.forEach(function (m) {
      if (m.tgl < mulai || m.tgl > hariIni) return;
      var it = o.items.filter(function (x) { return x.mitraNama === m.nama || orang_(x.mitra) === orang_(m.nama); }), harga = it.length ? it[0].harga : 0;
      isi(m.tgl).psnMasuk = (isi(m.tgl).psnMasuk || 0) + m.qty * harga;
    });
    else if (o.mitraBayar && o.mitraBayar >= mulai && o.mitraBayar <= hariIni) {
      var d2 = isi(o.mitraBayar), hk = o.items.reduce(function (a, x) { return a + x.qty * x.setor; }, 0);
      d2.hak += hk; d2.bayarCash += hk;
    }
  });
  // Uang mitra cash yang belum diambil (di hari terakhir yang ada datanya)
  var akhir = Object.keys(semua).filter(function (x) { return x <= hariIni; }).sort().pop(), belum = [];
  if (akhir) Object.keys(semua[akhir].rows).forEach(function (n) {
    var r = semua[akhir].rows[n];
    if (r[6] === 'cash' && r[4] !== 'Lunas Cash' && r[9] > 0 && (r[4] === 'Belum Bayar' || r[10] > 0)) belum.push([n, r[9], r[4] === 'Belum Bayar' ? 'ditahan hari ini' : 'terbawa dari kemarin']);
  });
  return { ok: true, hariIni: hariIni, hari: hari, belum: belum, belumTgl: akhir || '', tas: bukuTas_(hari, mulai, hariIni), dompet: dompetPkg_(hari, mulai, hariIni) };
}

// Cek kas untuk semua petugas: cocok/kurang penjualan & isi tas, plus uang mitra yang dibayar besok.
// Sengaja tanpa omset/untung (itu tetap khusus owner di Laporan).
function kasCek_(sesi, iso) {
  var hariIni = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); iso = /^\d{4}-\d{2}-\d{2}$/.test(String(iso)) ? iso : hariIni;
  var L = laporan_(sesi, hariIni), d = L.hari[iso] || null, k = d && d.kas, semua = semuaHari_(hariIni), rows = (semua[iso] || {}).rows || {}, besok = [], potong = [];
  Object.keys(rows).forEach(function (n) {
    var r = rows[n]; if (r[6] !== 'cash' || r[4] === 'Lunas Cash') return;
    if (r[9] > 0 && (r[4] === 'Belum Bayar' || r[10] > 0)) besok.push([n, r[9]]);       // uang mitra di tas, diambil besok
    else if (r[9] < 0 && r[4] === 'Belum Bayar') potong.push([n, -r[9]]);             // mitra kurang bayar, dipotong setoran besok
  });
  return { ok: true, tanggal: iso, kas: k ? { b1: k.b1, b2: k.b2, m: k.m, q: k.q, tas: k.tas } : null,
    harus: d ? d.jual - (d.psnMasuk || 0) + (d.psnKas || 0) : 0, masuk: k ? k.b1 + k.b2 - k.m + d.keluarLaci + k.q : null,
    tasHarus: d && d.tasHarus != null ? d.tasHarus : null, tasHitung: d && d.tasHitung != null ? d.tasHitung : null, jatah: d && d.jatah != null ? d.jatah : null,
    besok: besok, potong: potong };
}

// Buku isi tas: dimulai dari hitungan fisik pertama. Tiap hari: seharusnya = isi kemarin (hitungan, kalau ada) + laci yang dipindah
// (batch 1 + batch 2) − modal pagi − bayar mitra cash − belanja dari tas + packaging dibayar cash + transfer owner − diambil owner.
// Jatah packaging (catatan): + semua packaging terjual − beli stok packaging − jatah yang diambil owner.
function bukuTas_(hari, mulai, hariIni) {
  var base = null, jatah = 0, d0 = tgl_(mulai), akhir = null, bayar = [];
  for (var d = d0; iso_(d) <= hariIni; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    var iso = iso_(d), h = hari[iso]; if (!h) continue;
    var k = h.kas || {}, hitung = k.tas == null ? null : k.tas;
    if (h.bayarCash > 0) bayar.push(h.bayarCash);
    if (base === null) { if (hitung !== null) { base = hitung; h.tasHitung = hitung; h.jatah = 0; akhir = iso; } continue; }
    var arus = (k.b1 || 0) + (k.b2 || 0) - (k.m || 0) - h.bayarCash - h.keluarTas - h.keluarPkg + h.pkgCash + h.trf - h.ambil - h.ambilPkg;
    jatah += h.pkgJual - (h.pkgLuar || 0) - h.keluarPkg - h.ambilPkg;   // pembeli luar tidak lewat tas lapak
    h.tasHarus = base + arus; h.tasHitung = hitung; h.jatah = jatah;
    base = hitung !== null ? hitung : h.tasHarus; akhir = iso;
  }
  var r = bayar.slice(-7), rata = r.length ? Math.round(r.reduce(function (a, x) { return a + x; }, 0) / r.length) : 0;
  return akhir ? { tanggal: akhir, isi: base, jatah: jatah, bebas: base - jatah, rataBayar: rata } : null;
}

// Dompet packaging: + jual pembeli luar cash + jatah dipindah dari tas lapak − belanja stok dari dompet.
// Mulai 0 di DOMPET_MULAI; hitungan fisik ("Hitung dompet packaging" di Kas Owner) jadi titik awal baru.
// shortcut: dihitung dalam jendela laporan (± 2 bulan); kalau DOMPET_MULAI sudah lewat jendela itu, perlu hitung fisik minimal sekali tiap 1-2 bulan.
function dompetPkg_(hari, mulai, hariIni) {
  var isi = mulai <= DOMPET_MULAI ? 0 : null, ada = false;
  Object.keys(hari).sort().forEach(function (iso) {
    if (iso > hariIni) return;
    var h = hari[iso];
    if (h.dompetHitung != null) { isi = h.dompetHitung; ada = true; return; }   // hitungan dicatat di akhir hari
    if (isi == null || iso < DOMPET_MULAI) return;
    isi += (h.pkgLuarCash || 0) + (h.ambilPkg || 0) - (h.keluarDompet || 0); ada = true;
  });
  return isi == null ? null : { isi: isi, mulai: DOMPET_MULAI, dariHitung: ada };
}

/* ---------- Pesanan pembeli (Portal Mitra: sheet Pesanan, Bayar Pesanan) ---------- */
// Isi pesanan disimpan sebagai JSON [{produk, mitra, qty, harga, setor}]. Uang DP/pelunasan masuk penjualan di hari uangnya diterima.
// Hak mitra dihitung di hari mitranya dibayar (tombol "Mitra sudah dibayar").

var PESANAN_STATUS = ['Baru', 'Dikonfirmasi', 'Siap', 'Diambil', 'Batal'];
var ONGKIR_KET = 'Ongkir pesanan ';   // awalan keterangan pengeluaran ongkir: bukan biaya operasional di laporan
function sheetPesanan_(ps) {
  var o = ps.getSheetByName('Pesanan');
  if (!o) { o = ps.insertSheet('Pesanan'); o.appendRow(['ID', 'Dibuat', 'Pemesan', 'No WA', 'Tanggal ambil', 'Jam', 'Isi (JSON)', 'Total', 'Status', 'Catatan', 'Dicatat oleh', 'Mitra dibayar', 'Masuk setoran (JSON)', 'Kirim (JSON)']); }
  else if (!String(o.getRange(1, 14).getValue())) o.getRange(1, 14).setValue('Kirim (JSON)');
  var b = ps.getSheetByName('Bayar Pesanan');
  if (!b) { b = ps.insertSheet('Bayar Pesanan'); b.appendRow(['Tanggal', 'ID Pesanan', 'Jumlah', 'Lewat', 'Jenis', 'Dicatat oleh', 'Waktu']); }
  return { o: o, b: b };
}
function pesananBaca_(sh) {
  var bayar = {}, list = [];
  sh.b.getDataRange().getValues().forEach(function (r, i) { if (i && r[1] && Number(r[2])) (bayar[String(r[1])] = bayar[String(r[1])] || []).push({ baris: i + 1, tgl: isoSel_(r[0]), jumlah: Number(r[2]), lewat: String(r[3]), jenis: String(r[4]) }); });
  sh.o.getDataRange().getValues().forEach(function (r, i) {
    if (!i || !r[0]) return;
    var items = []; try { items = JSON.parse(String(r[6] || '[]')); } catch (e) {}
    list.push({ baris: i + 1, id: String(r[0]), dibuat: r[1] ? isoSel_(r[1]) : '', nama: String(r[2]), wa: String(r[3] || ''), tgl: r[4] ? isoSel_(r[4]) : '', jam: r[5] && typeof r[5].getTime === 'function' ? Utilities.formatDate(r[5], Session.getScriptTimeZone(), 'HH:mm') : String(r[5] || ''),
      items: items, total: Number(r[7]) || 0, status: String(r[8] || 'Baru'), catatan: String(r[9] || ''), oleh: String(r[10] || ''), mitraBayar: r[11] ? isoSel_(r[11]) : '', masuk: (function () { try { return JSON.parse(String(r[12] || 'null')); } catch (e) { return null; } })(), bayar: bayar[String(r[0])] || [],
      kirim: (function () { try { return JSON.parse(String(r[13] || 'null')); } catch (e) { return null; } })() });
  });
  return list;
}
function pesananData_() {
  var hari = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'), batas = iso_(new Date(tgl_(hari).getTime() - 60 * 86400000));
  return { ok: true, hariIni: hari, status: PESANAN_STATUS, infoBayar: PropertiesService.getScriptProperties().getProperty('infoBayar') || '', pesanan: pesananBaca_(sheetPesanan_(SpreadsheetApp.openById(PORTAL_ID))).filter(function (x) { return x.tgl >= batas || x.status !== 'Diambil' && x.status !== 'Batal'; }) };
}
// Pesanan dari form web pembeli: nama jajanan diketik pembeli sendiri, harga Rp 10.000/pcs, mitra dipilih petugas nanti.
// Pengaman: kotak jebakan (bot), maksimal 3 pesanan per nomor WA per hari, 40 pesanan form per jam.
var HARGA_FORM = 10000;
// Lewat jam 10 mitra harus bikin lagi (bukan bareng setoran pagi), jadi minimal 20 pcs. Alasan ini internal.
var JAM_MIN_PESAN = '10:00', MIN_PCS_SIANG = 20;
function pesanForm_(req) {
  if (req.web) return { ok: true, id: 'OK' };   // kotak tersembunyi terisi = bot, pura-pura berhasil
  var p = req.p || {}, tz = Session.getScriptTimeZone(), hari = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var nama = String(p.nama || '').trim().slice(0, 60), wa = String(p.wa || '').replace(/\D/g, '').replace(/^0/, '62');
  var besok = iso_(new Date(tgl_(hari).getTime() + 86400000)), batas = iso_(new Date(tgl_(hari).getTime() + 60 * 86400000));
  var items = (p.items || []).slice(0, 15).map(function (x) { return { produk: String(x.produk || '').trim().slice(0, 60), mitra: '', qty: Math.floor(Number(x.qty) || 0), harga: HARGA_FORM, setor: 0 }; })
    .filter(function (x) { return x.produk && x.qty >= 1 && x.qty <= 500; });
  if (!nama) return { ok: false, pesan: 'Isi nama dulu ya.' };
  if (wa.length < 10 || wa.length > 15) return { ok: false, pesan: 'Nomor WhatsApp belum benar.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.tgl)) || p.tgl < besok || p.tgl > batas) return { ok: false, pesan: 'Tanggal ambil paling cepat besok (pesan minimal H-1).' };
  if (!items.length) return { ok: false, pesan: 'Isi minimal satu jajanan dan jumlahnya.' };
  var jam = /^\d{2}:\d{2}$/.test(String(p.jam || '')) ? String(p.jam) : '';
  if (jam > JAM_MIN_PESAN && items.reduce(function (a, x) { return a + x.qty; }, 0) < MIN_PCS_SIANG) return { ok: false, pesan: 'Pesanan di atas jam 10.00 minimal ' + MIN_PCS_SIANG + ' pcs ya.' };
  var cache = CacheService.getScriptCache(), kWa = 'pf:' + wa + ':' + hari, nWa = Number(cache.get(kWa) || 0), nJam = Number(cache.get('pfJam') || 0);
  if (nWa >= 3) return { ok: false, pesan: 'Nomor ini sudah mengirim 3 pesanan hari ini. Lanjutkan lewat WhatsApp ya.' };
  if (nJam >= 40) return { ok: false, pesan: 'Sedang banyak pesanan. Coba lagi sebentar, atau pesan lewat WhatsApp.' };
  // Semua pesanan diambil di lapak; ojol (GoSend/Grab) dipesan sendiri oleh pembeli
  var catatan = ('[dari form]' + (String(p.catatan || '').trim() ? ' ' + String(p.catatan).trim() : '')).slice(0, 200);
  var r = pesananSet_({ nama: 'Form web', peran: 'form' }, { op: 'simpan', p: { nama: nama, wa: wa, tgl: p.tgl, jam: jam, items: items, catatan: catatan, dp: 0, kirim: null } });
  if (!r.ok) return r;
  cache.put(kWa, String(nWa + 1), 86400); cache.put('pfJam', String(nJam + 1), 3600);
  return { ok: true, id: r.id, total: items.reduce(function (a, x) { return a + x.qty * x.harga; }, 0) };
}

// Pesanan masuk ke setoran harian: jumlah tiap jajanan ditambahkan ke "Masuk" mitra pembuatnya di sheet hari ini.
// Barang pesanan pasti laku (tidak ada di sisa), jadi hak mitra ikut terbayar bersama setoran harian di menu Sisa.
function barisMitraHari_(v, x) {
  var cocok = [];
  for (var i = 0; i < v.length; i++) {
    var n = String(v[i][0]).trim(); if (!n) continue;
    if (x.mitraNama && n === x.mitraNama) return i;
    if (orang_(n) === orang_(x.mitra)) cocok.push(i);
  }
  var sama = cocok.filter(function (i) { return Number(v[i][2]) === Number(x.setor); });
  return sama.length ? sama[0] : cocok.length ? cocok[0] : -1;
}
function masukkanPesanan_(sesi, o, hari) {
  var b = bukaSheet_(tanggal_(sesi, hari)), sh = b.sh, n = BARIS_AKHIR - BARIS_AWAL + 1, v = sh.getRange(BARIS_AWAL, 2, n, 5).getValues(), tambah = {}, masuk = [];   // B..F
  for (var k = 0; k < o.items.length; k++) {
    var x = o.items[k], i = barisMitraHari_(v, x);
    if (i < 0) return { ok: false, pesan: 'Mitra "' + (x.mitraNama || x.mitra || '?') + '" tidak ada di daftar hari ini. Pilih mitra lewat Ubah, atau tambahkan mitranya di Kelola.' };
    tambah[i] = (tambah[i] || 0) + x.qty;
  }
  Object.keys(tambah).forEach(function (i) {
    var r = BARIS_AWAL + Number(i), cel = sh.getRange('F' + r), lama = Number(cel.getValue()) || 0;
    cel.setValue(lama + tambah[i]);
    masuk.push({ tgl: hari, row: r, nama: String(v[i][0]).trim(), qty: tambah[i] });
    catatLog_(sesi, hari, String(v[i][0]).trim(), 'kirim (pesanan ' + o.id + ')', lama, lama + tambah[i]);
  });
  lupaLaporanMitra_(masuk.map(function (m) { return m.nama; }));
  return { ok: true, masuk: masuk };
}
function tarikPesanan_(sesi, o) {
  (o.masuk || []).forEach(function (m) {
    try {
      var sh = bukaSheet_(tanggal_(sesi, m.tgl)).sh, cel = sh.getRange('F' + m.row);
      if (String(sh.getRange('B' + m.row).getDisplayValue()).trim() !== m.nama) return;
      var lama = Number(cel.getValue()) || 0, baru = Math.max(0, lama - m.qty), sisa = sh.getRange('G' + m.row), sv = sisa.getValue();
      cel.setValue(baru); if (sv !== '' && Number(sv) > baru) sisa.setValue(baru);
      catatLog_(sesi, m.tgl, m.nama, 'kirim (pesanan ' + o.id + ' batal)', lama, baru);
    } catch (e) {}
  });
  lupaLaporanMitra_((o.masuk || []).map(function (m) { return m.nama; }));
}

function pesananSet_(sesi, req) {
  var sh = sheetPesanan_(SpreadsheetApp.openById(PORTAL_ID)), hari = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var uang = function (x) { var n = Math.floor(Number(x) || 0); return n < 0 || n > 100000000 ? 0 : n; }, LEWAT = ['Cash', 'QRIS', 'Transfer'];
  var cari = function (id) { var v = sh.o.getRange(1, 1, sh.o.getLastRow(), 1).getValues(); for (var i = 1; i < v.length; i++) if (String(v[i][0]) === String(id)) return i + 1; return 0; };
  // Tanggal bayar boleh mundur (uang diterima kemarin, baru dicatat hari ini), tidak boleh ke depan
  var tglBayar = /^\d{4}-\d{2}-\d{2}$/.test(String(req.tgl || '')) && req.tgl <= hari ? req.tgl : hari;
  var catatBayar = function (id, j, lewat, jenis) { if (j > 0) sh.b.appendRow([tgl_(tglBayar), id, j, LEWAT.indexOf(lewat) >= 0 ? lewat : 'Cash', jenis, sesi.nama, new Date()]); };
  var op = req.op, p = req.p || {};
  // Info pembayaran (rekening/QRIS) untuk pesan ke pemesan: disimpan di server (privat), diisi owner, dipakai semua HP petugas
  if (op === 'infoBayar') {
    if (sesi.peran !== 'owner') return { ok: false, pesan: 'Info pembayaran hanya bisa diubah owner.' };
    PropertiesService.getScriptProperties().setProperty('infoBayar', String(req.teks || '').slice(0, 300));
    return { ok: true };
  }
  if (op === 'simpan') {
    var items = (p.items || []).map(function (x) { return { produk: String(x.produk || '').trim().slice(0, 60), mitra: String(x.mitra || '').trim().slice(0, 60), mitraNama: String(x.mitraNama || '').trim().slice(0, 80), qty: uang(x.qty), harga: uang(x.harga), setor: uang(x.setor) }; })
      .filter(function (x) { return x.produk && x.qty; });
    var nama = String(p.nama || '').trim().slice(0, 80);
    if (!nama || !items.length || !/^\d{4}-\d{2}-\d{2}$/.test(String(p.tgl))) return { ok: false, pesan: 'Isi nama pemesan, tanggal ambil, dan minimal satu produk.' };
    // Dikirim: ongkir ditambahkan ke total, dibayar ke driver dari laci saat pesanan ditandai Diambil
    var KURIR = ['GoSend', 'GrabExpress', 'Kurir sendiri'], kirim = p.kirim && String(p.kirim.alamat || '').trim() ? { alamat: String(p.kirim.alamat).trim().slice(0, 200), lewat: KURIR.indexOf(p.kirim.lewat) >= 0 ? p.kirim.lewat : 'GoSend', ongkir: uang(p.kirim.ongkir) } : null;
    if (kirim && kirim.ongkir > 1000000) return { ok: false, pesan: 'Ongkir terlalu besar, cek lagi.' };
    var total = items.reduce(function (a, x) { return a + x.qty * x.harga; }, 0) + (kirim ? kirim.ongkir : 0);
    var row = [nama, String(p.wa || '').slice(0, 30), tgl_(p.tgl), String(p.jam || '').slice(0, 5), JSON.stringify(items), total];
    if (p.id) {
      var b = cari(p.id); if (!b) return { ok: false, pesan: 'Pesanan tidak ditemukan, muat ulang.' };
      sh.o.getRange(b, 3, 1, 6).setValues([row]); sh.o.getRange(b, 10).setValue(String(p.catatan || '').slice(0, 200));
      // shortcut: ongkir yang diubah setelah dibayar ke driver tidak mengubah pengeluaran yang sudah tercatat; ubah manual di Kas kalau perlu
      var lama = null; try { lama = JSON.parse(String(sh.o.getRange(b, 14).getValue() || 'null')); } catch (e) {}
      if (kirim && lama && lama.dibayar) kirim.dibayar = lama.dibayar;
      sh.o.getRange(b, 14).setValue(kirim ? JSON.stringify(kirim) : '');
      return { ok: true, id: p.id };
    }
    var id = 'PS' + new Date().getTime().toString(36).toUpperCase() + Math.floor(Math.random() * 1296).toString(36).toUpperCase();
    while (cari(id)) id += Math.floor(Math.random() * 36).toString(36).toUpperCase();
    sh.o.appendRow([id, new Date()].concat(row).concat(['Baru', String(p.catatan || '').slice(0, 200), sesi.nama, '', '', kirim ? JSON.stringify(kirim) : '']));
    catatBayar(id, Math.min(uang(p.dp), total), p.lewat, 'DP');
    return { ok: true, id: id };
  }
  var b2 = cari(req.id); if (!b2) return { ok: false, pesan: 'Pesanan tidak ditemukan, muat ulang.' };
  if (op === 'status') {
    if (PESANAN_STATUS.indexOf(req.status) < 0) return { ok: false, pesan: 'Status tidak dikenal.' };
    var o2 = pesananBaca_(sh).filter(function (x) { return x.id === String(req.id); })[0];
    if (req.status === 'Dikonfirmasi' && o2.items.some(function (x) { return !x.mitra; })) return { ok: false, pesan: 'Pilih dulu mitra pembuat setiap jajanan (tombol Ubah).' };
    if ((req.status === 'Siap' || req.status === 'Diambil') && !o2.masuk) {
      var hm = masukkanPesanan_(sesi, o2, hari);
      if (!hm.ok) return hm;
      sh.o.getRange(b2, 13).setValue(JSON.stringify(hm.masuk));
    }
    if (req.status === 'Batal' && o2.masuk) { tarikPesanan_(sesi, o2); sh.o.getRange(b2, 13).setValue(''); }
    if (req.status === 'Diambil' && o2.kirim && o2.kirim.ongkir && !o2.kirim.dibayar) {
      // ongkir dari pemesan dibayarkan ke driver dari laci: dicatat sebagai pengeluaran supaya kas laci pas
      sheetKas_(SpreadsheetApp.openById(PORTAL_ID)).p.appendRow([tgl_(hari), ONGKIR_KET + o2.nama + ' (' + o2.id + ')', o2.kirim.ongkir, 'Laci kasir', sesi.nama, new Date()]);
      o2.kirim.dibayar = hari; sh.o.getRange(b2, 14).setValue(JSON.stringify(o2.kirim));
    }
    catatBayar(req.id, uang(req.bayar), req.lewat, 'Pelunasan');
    sh.o.getRange(b2, 9).setValue(req.status); return { ok: true };
  }
  if (op === 'hapusBayar') {
    // Pembayaran salah catat (mis. DP otomatis padahal bayar lunas): hapus barisnya, dicatat di Log Aplikasi
    var bb = Number(req.baris), rb = bb >= 2 && bb <= sh.b.getLastRow() ? sh.b.getRange(bb, 1, 1, 5).getValues()[0] : null;
    if (!rb || String(rb[1]) !== String(req.id)) return { ok: false, pesan: 'Pembayaran tidak ditemukan, muat ulang.' };
    sh.b.deleteRow(bb);
    catatLog_(sesi, hari, String(req.id), 'hapus bayar pesanan', rb[4] + ' ' + rb[3] + ' ' + rb[2], '');
    return { ok: true };
  }
  if (op === 'bayar') { var j = uang(req.jumlah); if (!j) return { ok: false, pesan: 'Isi jumlahnya.' }; catatBayar(req.id, j, req.lewat, req.jenis === 'DP' ? 'DP' : 'Pelunasan'); return { ok: true }; }
  if (op === 'mitraBayar') { sh.o.getRange(b2, 12).setValue(req.batal ? '' : tgl_(hari)); return { ok: true }; }
  return { ok: false, pesan: 'Aksi tidak dikenal.' };
}

/* ---------- Stok kresek (Portal Mitra: sheet Stok Kresek, Kresek Masuk) ---------- */
// Sisa (lembar) = stok saat dihitung + kresek datang sesudahnya - jajanan laku sesudah tanggal hitung (1 laku = 1 lembar, ukuran sesuai mitranya).
// Hitung stok sebaiknya setelah tutup: pemakaian dihitung mulai besoknya.

function sheetKresek_(ps) {
  var k = ps.getSheetByName('Stok Kresek');
  if (!k) {
    k = ps.insertSheet('Stok Kresek'); k.appendRow(['Ukuran', 'Isi per pak', 'Harga beli per pak', 'Stok dihitung (lembar)', 'Tanggal hitung', 'Batas restock (pak)']);
    Object.keys(hargaKresek_()).map(Number).sort(function (a, b) { return a - b; }).forEach(function (u) { k.appendRow([u, 100, '', 0, '', 3]); });
  }
  var m = ps.getSheetByName('Kresek Masuk');
  if (!m) { m = ps.insertSheet('Kresek Masuk'); m.appendRow(['Tanggal', 'Ukuran', 'Pak', 'Dicatat oleh', 'Waktu']); }
  return { k: k, m: m };
}
function kresekStok_() {
  var ps = SpreadsheetApp.openById(PORTAL_ID), sh = sheetKresek_(ps), hari = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var uk = ukuranKresek_(), semua = semuaHari_(hari), out = [], tujuh = iso_(new Date(tgl_(hari).getTime() - 7 * 86400000));
  var masuk = sh.m.getDataRange().getValues().slice(1).filter(function (r) { return r[0] && Number(r[2]); });
  sh.k.getDataRange().getValues().forEach(function (r, i) {
    if (!i || !Number(r[0])) return;
    var u = Number(r[0]), isi = Number(r[1]) || 100, dari = r[4] ? isoSel_(r[4]) : '', sisa = Number(r[3]) || 0, pakai7 = 0;
    masuk.forEach(function (m) { if (Number(m[1]) === u && (!dari || isoSel_(m[0]) > dari)) sisa += Number(m[2]) * isi; });
    Object.keys(semua).forEach(function (iso) {
      if (iso > hari) return;
      Object.keys(semua[iso].rows).forEach(function (n) {
        var x = semua[iso].rows[n]; if (!x[2] || (uk[n] || UKURAN_DEFAULT) !== u) return;
        if (dari && iso > dari) sisa -= x[2];
        if (iso > tujuh) pakai7 += x[2];
      });
    });
    out.push({ ukuran: u, isi: isi, harga: Number(r[2]) || 0, batas: Number(r[5]) || 0, dihitung: !!dari, tgl: dari, sisa: sisa, pakaiHari: Math.round(pakai7 / 7) });
  });
  return { ok: true, kresek: out };
}
function kresekSet_(sesi, req) {
  if (!sesi.stok) return { ok: false, pesan: 'Kamu tidak punya izin mengubah stok.' };
  var sh = sheetKresek_(SpreadsheetApp.openById(PORTAL_ID)), hari = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var v = sh.k.getDataRange().getValues(), baris = function (u) { for (var i = 1; i < v.length; i++) if (Number(v[i][0]) === Number(u)) return i + 1; return 0; };
  if (req.op === 'masuk') {
    var b = baris(req.ukuran), pak = Math.floor(Number(req.pak) || 0);
    if (!b || pak < 1 || pak > 1000) return { ok: false, pesan: 'Ukuran atau jumlah pak tidak valid.' };
    sh.m.appendRow([tgl_(hari), Number(req.ukuran), pak, sesi.nama, new Date()]);
    catatLog_(sesi, hari, '-', 'kresek masuk', '', req.ukuran + ' x ' + pak + ' pak'); return { ok: true };
  }
  if (req.op === 'hitung') {
    var n = 0;
    (req.rows || []).forEach(function (x) { var b2 = baris(x[0]), pk = Number(x[1]); if (!b2 || !(pk >= 0) || pk > 10000) return; sh.k.getRange(b2, 4, 1, 2).setValues([[Math.round(pk * (Number(v[b2 - 1][1]) || 100)), tgl_(hari)]]); n++; });
    if (!n) return { ok: false, pesan: 'Isi minimal satu ukuran.' };
    catatLog_(sesi, hari, '-', 'hitung stok kresek', '', (req.rows || []).map(function (x) { return x[0] + '=' + x[1] + ' pak'; }).join(', ')); return { ok: true };
  }
  return { ok: false, pesan: 'Aksi tidak dikenal.' };
}

/* ---------- Katalog produk (Portal Mitra: sheet Produk), semua petugas boleh lihat & ubah ---------- */
// Satu baris = satu produk satu mitra. Mitra disimpan dengan nama orangnya (tanpa "(produk)"), supaya semua produknya kumpul.

var PRODUK_STATUS = ['Produk utama', 'Kadang-kadang', 'Berhenti'];
function orang_(n) { return String(n).replace(/\s*\(.*\)\s*$/, '').trim(); }
function sheetProduk_(ps) {
  var sh = ps.getSheetByName('Produk');
  if (sh) { if (!String(sh.getRange(1, 8).getValue())) sh.getRange(1, 8).setValue('Golongan (baris laporan)'); return sh; }
  sh = ps.insertSheet('Produk');
  sh.appendRow(['Mitra', 'Produk', 'Status', 'Harga Jual', 'Pertama dicatat', 'Dicatat oleh', 'Catatan', 'Golongan (baris laporan)']);
  // Isi awal dari nama mitra minggu ini yang sudah ada produknya, mis. "Ibu Risma (Katsu)" -> Ibu Risma · Katsu
  try {
    var ms = bukaSheet_(tanggal_({ peran: 'owner' }, null)).ss.getSheetByName('Master Supplier');
    var v = ms.getRange(BARIS_AWAL, 1, BARIS_AKHIR - BARIS_AWAL + 1, 10).getValues(), jual = {}, rows = [], hari = new Date();
    v.slice(0, 17).forEach(function (r) { if (String(r[7]).trim()) jual[String(r[7]).trim()] = Number(r[9]) || 0; });
    v.forEach(function (r) {
      var n = String(r[1]).trim(), m = n.match(/^(.*?)\s*\((.+)\)\s*$/);
      if (m) rows.push([m[1].trim(), m[2].trim(), 'Produk utama', jual[String(r[2]).trim()] || '', hari, 'otomatis', '', n]);
    });
    if (rows.length) sh.getRange(2, 1, rows.length, 8).setValues(rows);
  } catch (e) {}
  return sh;
}
// Samakan katalog dengan data mitra: ganti nama (sheet Riwayat Nama) ikut dipindah, produk yang ada di laporan minggu ini
// tapi belum ada di katalog ditambahkan sebagai "Produk utama". Tidak menghapus apa pun.
function pecahNama_(n) { var m = String(n).match(/^(.*?)\s*\((.+)\)\s*$/); return m ? { orang: m[1].trim(), produk: m[2].trim() } : { orang: String(n).trim(), produk: '' }; }
function samaProduk_(a, b) { var f = function (x) { return String(x).toLowerCase().replace(/[^a-z0-9]+/g, ''); }; return f(a) === f(b); }
function sinkronProduk_(ps, ss, oleh) {
  var sh = sheetProduk_(ps), v = sh.getDataRange().getValues(), ubah = false;
  var rn = ps.getSheetByName('Riwayat Nama');
  if (rn) rn.getDataRange().getValues().slice(1).forEach(function (r) {
    var a = pecahNama_(r[0]), b = pecahNama_(r[1]); if (!a.orang || !b.orang) return;
    for (var i = 1; i < v.length; i++) {
      if (String(v[i][0]).trim() !== a.orang) continue;
      if (a.produk ? samaProduk_(v[i][1], a.produk) : b.produk && samaProduk_(v[i][1], b.produk) || !a.produk && !b.produk) {
        if (v[i][0] !== b.orang || (b.produk && v[i][1] !== b.produk)) { v[i][0] = b.orang; if (b.produk) v[i][1] = b.produk; sh.getRange(i + 1, 1, 1, 2).setValues([[v[i][0], v[i][1]]]); ubah = true; }
      }
    }
  });
  ss = ss || bukaSheet_(tanggal_({ peran: 'owner' }, null)).ss;
  var ms = ss.getSheetByName('Master Supplier'), mv = ms.getRange(BARIS_AWAL, 1, BARIS_AKHIR - BARIS_AWAL + 1, 10).getValues(), jual = {}, baru = [];
  mv.slice(0, 17).forEach(function (r) { if (String(r[7]).trim()) jual[String(r[7]).trim()] = Number(r[9]) || 0; });
  mv.forEach(function (r) {
    var p = pecahNama_(r[1]); if (!p.produk) return;
    var ada = v.some(function (x, i) { return i && String(x[0]).trim() === p.orang && samaProduk_(x[1], p.produk); }) || baru.some(function (x) { return x[0] === p.orang && samaProduk_(x[1], p.produk); });
    if (!ada) baru.push([p.orang, p.produk, 'Produk utama', jual[String(r[2]).trim()] || '', new Date(), oleh || 'otomatis', '', String(r[1]).trim()]);
  });
  if (baru.length) { sh.getRange(sh.getLastRow() + 1, 1, baru.length, 8).setValues(baru); ubah = true; }
  return ubah;
}
function produkData_() {
  var ps = SpreadsheetApp.openById(PORTAL_ID), sh = sheetProduk_(ps), produk = [], wa = {}, orang = {};
  try { sinkronProduk_(ps, null, 'otomatis'); } catch (e) {}
  sh.getDataRange().getValues().forEach(function (r, i) {
    if (!i || !String(r[0]).trim() || !String(r[1]).trim()) return;
    produk.push({ baris: i + 1, mitra: String(r[0]).trim(), produk: String(r[1]).trim(), status: PRODUK_STATUS.indexOf(String(r[2])) >= 0 ? String(r[2]) : 'Produk utama',
      harga: Number(r[3]) || 0, tgl: r[4] && typeof r[4].getTime === 'function' ? iso_(r[4]) : String(r[4] || '').slice(0, 10), oleh: String(r[5] || ''), catatan: String(r[6] || ''), golongan: String(r[7] || '') });
    orang[String(r[0]).trim()] = 1;
  });
  // Mitra minggu ini + no WA dari Database Mitra (semua petugas boleh lihat, supaya bisa langsung chat)
  try {
    var ms = bukaSheet_(tanggal_({ peran: 'owner' }, null)).ss.getSheetByName('Master Supplier');
    ms.getRange(BARIS_AWAL, 2, BARIS_AKHIR - BARIS_AWAL + 1, 1).getDisplayValues().forEach(function (r) { if (String(r[0]).trim()) orang[orang_(r[0])] = 1; });
  } catch (e) {}
  try {
    var db = dbSheet_();
    if (db) db.getRange(DB_AWAL, 1, Math.max(1, db.getLastRow() - DB_AWAL + 1), 16).getDisplayValues().forEach(function (x) {
      var w = String(x[4]).replace(/[^\d+]/g, ''); if (!w) return;
      [x[1], x[15]].forEach(function (n) { n = orang_(n); if (n && !wa[n]) wa[n] = w; });
    });
  } catch (e) {}
  return { ok: true, status: PRODUK_STATUS, produk: produk, mitra: Object.keys(orang).sort().map(function (n) { return { nama: n, wa: wa[n] || '' }; }) };
}
function produkSet_(sesi, p) {
  var sh = sheetProduk_(SpreadsheetApp.openById(PORTAL_ID));
  var mitra = orang_(p.mitra || ''), nama = String(p.produk || '').trim(), st = PRODUK_STATUS.indexOf(p.status) >= 0 ? p.status : 'Produk utama';
  var harga = Math.max(0, Math.floor(Number(p.harga) || 0)), cat = String(p.catatan || '').slice(0, 200), gol = String(p.golongan || '').slice(0, 80);
  if (!mitra || !nama || nama.length > 60 || harga > 10000000) return { ok: false, pesan: 'Isi nama mitra dan nama produk dengan benar.' };
  var b = Number(p.baris);
  if (b) {
    if (b < 2 || b > sh.getLastRow() || String(sh.getRange(b, 1).getValue()).trim() !== mitra) return { ok: false, pesan: 'Data produk berubah, muat ulang.' };
    sh.getRange(b, 2, 1, 3).setValues([[nama, st, harga || '']]); sh.getRange(b, 7, 1, 2).setValues([[cat, gol]]);
  } else sh.appendRow([mitra, nama, st, harga || '', new Date(), sesi.nama, cat, gol]);
  return { ok: true };
}

/* ---------- Absen & gaji karyawan (Portal Mitra: sheet Karyawan, Absen, Ambil Gaji) ---------- */
// Gaji = jumlah upah hari Masuk (upah dicatat per hari, jadi ganti tarif tidak mengubah hari yang sudah lewat) - gaji yang sudah diambil.

var KARYAWAN_AWAL = [['Teh Indah', 120000, 'Aktif'], ['Rama', 60000, 'Aktif'], ['Om Toni', 10000, 'Aktif']];
function sheetAbsen_(ps) {
  var k = ps.getSheetByName('Karyawan');
  if (!k) { k = ps.insertSheet('Karyawan'); k.appendRow(['Nama', 'Gaji Harian', 'Status']); KARYAWAN_AWAL.forEach(function (r) { k.appendRow(r); }); }
  var a = ps.getSheetByName('Absen');
  if (!a) { a = ps.insertSheet('Absen'); a.appendRow(['Tanggal', 'Nama', 'Status', 'Upah', 'Dicatat oleh', 'Waktu']); }
  var g = ps.getSheetByName('Ambil Gaji');
  if (!g) { g = ps.insertSheet('Ambil Gaji'); g.appendRow(['Tanggal', 'Nama', 'Jumlah', 'Dicatat oleh', 'Waktu']); }
  return { k: k, a: a, g: g };
}
function isoSel_(v) { return v && typeof v.getTime === 'function' ? iso_(v) : String(v).slice(0, 10); }
function absenData_(ps) {
  var sh = sheetAbsen_(ps), karyawan = [], absen = {}, ambil = {};
  sh.k.getDataRange().getValues().slice(1).forEach(function (r) { if (String(r[0]).trim()) karyawan.push({ nama: String(r[0]).trim(), gaji: Number(r[1]) || 0, status: String(r[2] || 'Aktif') }); });
  sh.a.getDataRange().getValues().slice(1).forEach(function (r) {
    var n = String(r[1]).trim(); if (!n || !r[0]) return;
    (absen[n] = absen[n] || {})[isoSel_(r[0])] = [String(r[2]) === 'Libur' ? 'l' : 'm', Number(r[3]) || 0];
  });
  sh.g.getDataRange().getValues().slice(1).forEach(function (r) { var n = String(r[1]).trim(); if (n && Number(r[2])) (ambil[n] = ambil[n] || []).push([isoSel_(r[0]), Number(r[2])]); });
  return { ok: true, karyawan: karyawan, absen: absen, ambil: ambil };
}
function absenSet_(sesi, req, ps, hariIni) {
  var sh = sheetAbsen_(ps), nama = String(req.nama || '').trim(), iso = String(req.tanggal || ''), st = req.status;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso > hariIni) return { ok: false, pesan: 'Tanggal tidak valid.' };
  var kar = absenData_(ps).karyawan.filter(function (k) { return k.nama === nama; })[0];
  if (!kar) return { ok: false, pesan: 'Nama tidak dikenal.' };
  var v = sh.a.getDataRange().getValues(), baris = 0;
  for (var i = 1; i < v.length; i++) if (String(v[i][1]).trim() === nama && isoSel_(v[i][0]) === iso) { baris = i + 1; break; }
  if (!st) { if (baris) sh.a.getRange(baris, 1, 1, 6).setValues([['', '', '', '', '', '']]); return { ok: true }; }
  var row = [tgl_(iso), nama, st === 'l' ? 'Libur' : 'Masuk', st === 'l' ? 0 : kar.gaji, sesi.nama, new Date()];
  if (baris) { if (st !== 'l' && Number(v[baris - 1][3])) row[3] = Number(v[baris - 1][3]); sh.a.getRange(baris, 1, 1, 6).setValues([row]); }
  else sh.a.appendRow(row);
  return { ok: true };
}
function ambilGaji_(sesi, req, ps, hariIni) {
  var sh = sheetAbsen_(ps), nama = String(req.nama || '').trim(), j = Math.floor(Number(req.jumlah) || 0);
  if (!absenData_(ps).karyawan.some(function (k) { return k.nama === nama; })) return { ok: false, pesan: 'Nama tidak dikenal.' };
  if (!j || Math.abs(j) > 50000000) return { ok: false, pesan: 'Jumlah tidak valid.' };
  sh.g.appendRow([tgl_(hariIni), nama, j, sesi.nama, new Date()]);
  catatLog_(sesi, hariIni, nama, 'ambil gaji', '', j);
  return { ok: true };
}
function karyawanSimpan_(sesi, rows, ps) {
  var sh = sheetAbsen_(ps), bersih = [];
  rows.forEach(function (r) { var n = String(r[0] || '').trim(), g = Math.floor(Number(r[1]) || 0); if (n) bersih.push([n, g, r[2] === 'Nonaktif' ? 'Nonaktif' : 'Aktif']); });
  if (!bersih.length) return { ok: false, pesan: 'Isi minimal satu nama.' };
  var lama = sh.k.getLastRow(); if (lama > 1) sh.k.getRange(2, 1, lama - 1, 3).setValues(Array.from({ length: lama - 1 }, function () { return ['', '', '']; }));
  sh.k.getRange(2, 1, bersih.length, 3).setValues(bersih);
  catatLog_(sesi, '', '-', 'ubah karyawan', '', bersih.map(function (x) { return x[0] + ' ' + x[1]; }).join(', '));
  return { ok: true };
}

function catatLog_(sesi, iso, nama, jenis, sebelum, sesudah) {
  var ps = SpreadsheetApp.openById(PORTAL_ID), ls = ps.getSheetByName('Log Aplikasi');
  if (!ls) { ls = ps.insertSheet('Log Aplikasi'); ls.appendRow(['Waktu', 'Petugas', 'Tanggal', 'Mitra', 'Jenis', 'Sebelum', 'Sesudah']); }
  ls.appendRow([new Date(), sesi.nama, iso, nama, jenis, sebelum, sesudah]);
}

/* ---------- Pemasangan pertama (jalankan sekali dari editor) ---------- */

function siapkanSheet() {
  var ps = SpreadsheetApp.openById(PORTAL_ID);
  if (!ps.getSheetByName('Petugas')) {
    var p = ps.insertSheet('Petugas');
    p.appendRow(['Nama', 'PIN', 'Peran', 'Status', 'Input Stok']);
    [['Aa (Owner)', '', 'owner', 'Aktif'], ['Teh Indah', '', 'petugas', 'Aktif'], ['Rama', '', 'petugas', 'Aktif'], ['Om Toni', '', 'petugas', 'Aktif']]
      .forEach(function (r) { p.appendRow(r); });
    p.getRange('B:B').setNumberFormat('@'); // PIN disimpan sebagai teks supaya 0 di depan tidak hilang
  }
  if (!ps.getSheetByName('Ukuran Kresek')) {
    var k = ps.insertSheet('Ukuran Kresek');
    k.appendRow(['Nama di spreadsheet', 'Ukuran (18 / 24 / 26)']);
    [['Ibu Risma (Katsu)', 26], ['Ibu Mia (Teriyaki)', 26], ['Ibu Wati (Ayam Gepuk)', 26], ['Pa Rizal (Gepuk, Salad)', 26],
     ['Katsu Curry & Omurice', 26], ['Ibu Tuti (Nasi)', 26], ['Ibu Nasi Bakar (Nastel)', 26], ['Teh Susi (Mentai)', 26],
     ['Nasi Bali', 26], ['Popcorn', 26], ['Mang Oboy', 24]].forEach(function (r) { k.appendRow(r); });
  }
  if (!ps.getSheetByName('Log Aplikasi')) ps.insertSheet('Log Aplikasi').appendRow(['Waktu', 'Petugas', 'Tanggal', 'Mitra', 'Jenis', 'Sebelum', 'Sesudah']);
}

// Jalankan dari editor kapan saja (misalnya sesudah ada mitra baru): mengisi sheet Ukuran Kresek dengan SEMUA mitra
// dari sheet Mitra (ukuran yang sudah diisi tidak berubah, mitra baru dapat 18), plus tabel harga kresek dan pilihan dropdown.
function rapikanKresek() {
  var ps = SpreadsheetApp.openById(PORTAL_ID), sh = ps.getSheetByName('Ukuran Kresek') || ps.insertSheet('Ukuran Kresek');
  var lama = ukuranKresek_(), harga = hargaKresek_();
  var nama = [];
  ps.getSheetByName('Mitra').getDataRange().getDisplayValues().slice(3).forEach(function (r) {
    var n = String(r[0]).trim(); if (n && nama.indexOf(n) < 0) nama.push(n);
  });
  Object.keys(lama).forEach(function (n) { if (nama.indexOf(n) < 0) nama.push(n); });
  nama.sort(function (a, b) { return a.localeCompare(b); });
  sh.getRange('A:B').clearContent().clearDataValidations();
  sh.getRange(1, 1, 1, 2).setValues([['Nama mitra', 'Ukuran kresek']]).setFontWeight('bold');
  if (nama.length) sh.getRange(2, 1, nama.length, 2).setValues(nama.map(function (n) { return [n, lama[n] || UKURAN_DEFAULT]; }));
  var ukuran = Object.keys(harga).map(Number).sort(function (a, b) { return a - b; });
  sh.getRange('D:E').clearContent();
  sh.getRange(1, 4, 1, 2).setValues([['Ukuran', 'Harga per lembar (Rp)']]).setFontWeight('bold');
  sh.getRange(2, 4, ukuran.length, 2).setValues(ukuran.map(function (u) { return [u, harga[u]]; }));
  sh.getRange('G1').setValue('Cara pakai: pilih ukuran kresek tiap mitra di kolom B. Harga kresek diubah di kolom E. ' +
    'Ukuran baru: tambah baris di kolom D-E, lalu jalankan rapikanKresek lagi supaya muncul di pilihan. Iuran = laku seminggu x harga, dipotong hari Jumat.');
  if (nama.length) sh.getRange(2, 2, nama.length, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(ukuran.map(String), true).setAllowInvalid(false).build());
  sh.setFrozenRows(1);
}

/* ---------- Update otomatis dari GitHub (jalan di server Google, tanpa laptop/HP) ---------- */
// Jalankan pasangUpdateOtomatis() SEKALI dari editor (untuk memberi izin). Setelah itu tiap 15 menit Apps Script
// mengambil Code.gs + appsscript.json terbaru dari GitHub; kalau berubah, dipasang sebagai versi baru di deployment yang sama.
// Kalau versi baru butuh izin (scope) tambahan, tidak dipasang otomatis: tercatat di Log Aplikasi, jalankan pasangUpdateOtomatis lagi.

var VERSI_SERVER = '8 Des 2026 (22) · update otomatis';
var SCRIPT_ID = '1yKveWWHQn8Va1SIzAkyn01zWuG85_eZEwxStU4dsCvKDswFNKnCWT4CR';
var DEPLOY_ID = 'AKfycbwBGb-2bQ49bkpJsfw6Fg86zynTLScMQVYHlRF14OXDwTFbeZtSW1JWHNtev81ESwQIsg';
var SUMBER_GITHUB = 'https://raw.githubusercontent.com/pusatjajananaajidun/aplikasi-lapak/main/apps-script/';

function pasangUpdateOtomatis() {
  // Halaman izin Google punya kotak centang; kalau ada yang belum dicentang, minta ulang semua izin di manifest
  if (ScriptApp.requireAllScopes) ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  // Kunci deploy hanya ada di file Kunci.gs yang dipasang langsung ke Apps Script (tidak pernah ada di GitHub)
  if (typeof simpanKunciDeploy_ === 'function') simpanKunciDeploy_();
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'updateDariGitHub') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('updateDariGitHub').timeBased().everyMinutes(15).create();
  PropertiesService.getScriptProperties().deleteProperty('versiGitHub');
  var hasil = updateDariGitHub(true);
  Logger.log('Update otomatis terpasang. ' + hasil);
  return hasil;
}

// Proyek Google bawaan script tidak bisa menyalakan Apps Script API, jadi pakai kunci dari alat resmi "clasp"
// (disimpan di Script Properties 'kunciDeploy', hanya bisa dibaca pemilik). Tanpa kunci: pakai token script sendiri.
var CLASP_ID = '1072944905499-vm2v2i5dvn0a0d2o4ca36i1vge8cvbn0.apps.googleusercontent.com', CLASP_RAHASIA = 'v6V3fKV_zWU7iw1DrpO1rknX'; // milik clasp, memang publik
function tokenDeploy_(props) {
  var kunci = props.getProperty('kunciDeploy');
  if (!kunci) return ScriptApp.getOAuthToken();
  var r = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', { method: 'post', muteHttpExceptions: true,
    payload: { client_id: CLASP_ID, client_secret: CLASP_RAHASIA, refresh_token: kunci, grant_type: 'refresh_token' } });
  if (r.getResponseCode() !== 200) throw new Error('Kunci deploy ditolak Google (' + r.getResponseCode() + '). Minta kunci baru ke Claude.');
  return JSON.parse(r.getContentText()).access_token;
}
function scopeManifest_(teks) { try { return (JSON.parse(teks).oauthScopes || []).slice().sort().join(' '); } catch (e) { return null; } }

function updateDariGitHub(izinBaru) {
  var props = PropertiesService.getScriptProperties();
  // Pasang sekali jadwal penyusun laporan mitra (tiap 10 menit) kalau belum ada
  try {
    if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'siapkanLaporanMitra'; }))
      ScriptApp.newTrigger('siapkanLaporanMitra').timeBased().everyMinutes(10).create();
  } catch (e) {}
  var ambil = function (f) { var r = UrlFetchApp.fetch(SUMBER_GITHUB + f, { muteHttpExceptions: true, headers: { 'Cache-Control': 'no-cache' } }); return r.getResponseCode() === 200 ? r.getContentText() : null; };
  var kode = ambil('Code.gs'), man = ambil('appsscript.json');
  if (!kode || !man || kode.indexOf('function doPost') < 0 || kode.indexOf('function updateDariGitHub') < 0 || scopeManifest_(man) === null) return 'GitHub tidak bisa dibaca, coba lagi nanti';
  var sidik = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, kode + '\n' + man));
  if (props.getProperty('versiGitHub') === sidik) return 'sudah versi terbaru';
  // Izin baru hanya bisa diberikan pemilik lewat editor; jangan pasang otomatis supaya aplikasi tidak mati
  var scopeLama = props.getProperty('scopeTerpasang');
  if (!izinBaru && scopeLama !== null && scopeLama !== scopeManifest_(man)) {
    if (props.getProperty('peringatanScope') !== sidik) { catatLog_({ nama: 'Update otomatis' }, '', '-', 'butuh izin baru', '', 'Buka Apps Script, jalankan pasangUpdateOtomatis'); props.setProperty('peringatanScope', sidik); }
    return 'butuh izin baru: jalankan pasangUpdateOtomatis dari editor';
  }
  var api = 'https://script.googleapis.com/v1/projects/' + SCRIPT_ID, h = { Authorization: 'Bearer ' + tokenDeploy_(props) };
  var kirim = function (metode, url, isi) {
    var r = UrlFetchApp.fetch(url, { method: metode, contentType: 'application/json', headers: h, payload: JSON.stringify(isi), muteHttpExceptions: true });
    if (r.getResponseCode() >= 300) throw new Error('Apps Script API ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300));
    return JSON.parse(r.getContentText() || '{}');
  };
  kirim('put', api + '/content', { files: [{ name: 'Code', type: 'SERVER_JS', source: kode }, { name: 'appsscript', type: 'JSON', source: man }] });
  var waktu = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'd MMM yyyy HH:mm');
  var v = kirim('post', api + '/versions', { description: 'Otomatis dari GitHub ' + waktu }).versionNumber;
  kirim('put', api + '/deployments/' + DEPLOY_ID, { deploymentConfig: { scriptId: SCRIPT_ID, versionNumber: v, manifestFileName: 'appsscript', description: 'Otomatis dari GitHub ' + waktu } });
  props.setProperty('versiGitHub', sidik); props.setProperty('scopeTerpasang', scopeManifest_(man));
  catatLog_({ nama: 'Update otomatis' }, '', '-', 'pasang versi ' + v, '', 'dari GitHub ' + waktu);
  return 'terpasang versi ' + v;
}

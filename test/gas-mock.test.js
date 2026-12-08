// Uji logika apps-script/Code.gs dengan spreadsheet tiruan. Jalankan: node test/gas-mock.test.js
const assert = require('assert');
const { ctx, lap, portal, post, Sheet, setNow } = require('./gas-mock');

// 1. Pembulatan kresek
assert.strictEqual(ctx.bulatKresek(85), 500);
assert.strictEqual(ctx.bulatKresek(1275), 1500);
assert.strictEqual(ctx.bulatKresek(4505), 5000);
assert.strictEqual(ctx.bulatKresek(12070), 12000);
assert.strictEqual(ctx.bulatKresek(11470), 11500);
assert.strictEqual(ctx.bulatKresek(6045), 6000);
assert.strictEqual(ctx.bulatKresek(5250), 5500);

// 2. PIN: salah, nonaktif, benar
assert.strictEqual(post({ aksi: 'login', pin: '9999' }).ok, false);
assert.strictEqual(post({ aksi: 'login', pin: '3333' }).ok, false, 'PIN nonaktif ditolak');
const L = post({ aksi: 'login', pin: '2222' }); assert.ok(L.ok); assert.strictEqual(L.peran, 'petugas');
assert.strictEqual(post({ aksi: 'hari' }).err, 'sesi', 'tanpa token ditolak');

// 3. Baca hari Jumat: kolom kresek terpasang, rumus tagihan diganti
const H = post({ aksi: 'hari', token: L.token });
assert.ok(H.ok, H.pesan); assert.strictEqual(H.sheet, 'Jumat (4 Des)'); assert.strictEqual(H.kresek, true);
const jum = lap.getSheetByName('Jumat (4 Des)');
assert.strictEqual(jum.cell(3, 18).v, 'Kresek Minggu Ini');
assert.strictEqual(jum.cell(4, 13).f, '=K4+L4-N(R4)-N(T4)');
// laku Sabtu-Kamis 6 x 30 = 180. Pa Yoga 180 x 85 = 15.300 -> 15.500 ; Ibu Risma (26) 180 x 155 = 27.900 -> 28.000
assert.strictEqual(H.mitra[0].kresek.nominal, 15500);
assert.strictEqual(H.mitra[1].kresek.nominal, 28000); assert.strictEqual(H.mitra[1].kresek.uk, 26);
assert.strictEqual(H.mitra[2].tipe, 'transfer');

// 4. Simpan kirim/sisa/bayar + anti dobel + log
jum.cell(4, 6).v = '';
let S1 = post({ aksi: 'simpan', token: L.token, ops: [
  { id: 'a1', row: 4, nama: 'Pa Yoga', jenis: 'kirim', nilai: 40 },
  { id: 'a2', row: 4, nama: 'Pa Yoga', jenis: 'sisa', nilai: 99 },   // dibatasi jadi 40
  { id: 'a3', row: 4, nama: 'Pa Yoga', jenis: 'bayar' },
  { id: 'a4', row: 5, nama: 'Nama Salah', jenis: 'kirim', nilai: 5 },
] });
assert.ok(S1.ok, S1.pesan);
assert.strictEqual(jum.cell(4, 6).v, 40); assert.strictEqual(jum.cell(4, 7).v, 40); assert.strictEqual(jum.cell(4, 14).v, 'Lunas Cash');
assert.strictEqual(S1.hasil[3].ok, false, 'nama tidak cocok ditolak');
const S2 = post({ aksi: 'simpan', token: L.token, ops: [{ id: 'a1', row: 4, nama: 'Pa Yoga', jenis: 'kirim', nilai: 1 }] });
assert.strictEqual(S2.hasil[0].dobel, true); assert.strictEqual(jum.cell(4, 6).v, 40, 'op dobel tidak ditulis ulang');
post({ aksi: 'simpan', token: L.token, ops: [{ id: 'a5', row: 4, nama: 'Pa Yoga', jenis: 'batal' }] });
assert.ok(/Master Supplier'!\$F4="TRANSFER"/.test(jum.cell(4, 14).f), 'batal mengembalikan rumus status');
assert.strictEqual(portal.getSheetByName('Log Aplikasi').getLastRow(), 5, 'header + 4 baris log');

// 5. Semua petugas boleh buka tanggal lain (input susulan)
assert.strictEqual(post({ aksi: 'hari', token: L.token, tanggal: '2026-12-03' }).sheet, 'Kamis (3 Des)');
const O = post({ aksi: 'login', pin: '123456' });
assert.strictEqual(O.nama, 'Jidun', 'sapaan owner Halo, Jidun');
const HK = post({ aksi: 'hari', token: O.token, tanggal: '2026-12-03' });
assert.strictEqual(HK.sheet, 'Kamis (3 Des)'); assert.strictEqual(HK.kresek, false);

// 5b. File peralihan 23-29 Nov juga punya "Sabtu (28 Nov)": harus pakai file minggu yang baru
const HS = post({ aksi: 'hari', token: O.token, tanggal: '2026-11-28' });
assert.strictEqual(HS.file, 'Laporan_Keuangan_28_Nov-4_Des_2026', 'pilih file minggu terbaru, bukan file peralihan');
assert.ok(!HS.mitra.some(m => m.nama === 'FILE LAMA'));

// 6. Sebelum 4 Des tidak ada kresek
setNow(new Date(2026, 10, 27, 12, 0));
lap.sh.push(new Sheet('Jumat (27 Nov)')); lap.getSheetByName('Jumat (27 Nov)').cell(4, 2).v = 'Pa Yoga';
assert.strictEqual(post({ aksi: 'hari', token: O.token }).kresek, false);

// 7. Kunci setelah 5 kali PIN salah
for (let i = 0; i < 5; i++) post({ aksi: 'login', pin: '0000' });
assert.ok(/5 menit/.test(post({ aksi: 'login', pin: '2222' }).pesan));
console.log('Semua uji Code.gs lulus');

// 8. Laporan mitra lewat kode rahasia
const { setNow: sn2 } = require('./gas-mock');
sn2(new Date(2026, 11, 4, 15, 0)); // Jumat 4 Des sore
assert.strictEqual(post({ aksi: 'mitra', k: 'salah123' }).ok, false, 'kode tak dikenal ditolak');
assert.strictEqual(post({ aksi: 'mitra', k: '../x' }).ok, false, 'format kode aneh ditolak');
const MR = post({ aksi: 'mitra', k: 'dk7yf6cp' });
assert.ok(MR.ok, MR.pesan);
assert.strictEqual(MR.nama, 'Ibu Risma');
assert.strictEqual(MR.ukuran['Ibu Risma (Katsu)'].uk, 26);
const wk = MR.minggu.find(w => w.jumat === '2026-12-04');
assert.ok(wk, 'ada minggu 28 Nov - 4 Des');
assert.strictEqual(wk.mulai, '2026-11-28');
assert.ok(wk.hari.length >= 1);
assert.ok(!JSON.stringify(MR).includes('FILE LAMA'), 'sheet Sabtu di file peralihan tidak ikut');
assert.ok(!JSON.stringify(MR).includes('Pa Yoga'), 'mitra lain tidak ikut terkirim');
assert.ok(!JSON.stringify(MR).includes('8500') && !JSON.stringify(MR).includes('"harga":8'), 'harga setor tidak dikirim');
console.log('Uji laporan mitra lulus');

// 9. Sheet Ukuran Kresek: semua mitra + tabel harga yang bisa diubah
const { ctx: c9, portal: portal9 } = require('./gas-mock');
c9.rapikanKresek();
const uks = portal9.getSheetByName('Ukuran Kresek');
const isi = uks.getDataRange().getValues();
assert.deepStrictEqual(isi[0].slice(0, 2), ['Nama mitra', 'Ukuran kresek']);
const baris = isi.slice(1).filter(r => r[0]).map(r => r[0] + '=' + r[1]);
assert.ok(baris.includes('Ibu Risma (Katsu)=26'), 'ukuran lama dipertahankan');
assert.ok(baris.includes('Pa Yoga=18'), 'mitra yang belum diatur dapat 18');
assert.ok(isi.some(r => r[3] === 26 && r[4] === 155), 'tabel harga terisi');
// harga 26 dinaikkan jadi Rp160 di sheet -> hitungan kresek ikut
isi.forEach((r, i) => { if (r[3] === 26) uks.cell(i + 1, 5).v = 160; });
require('./gas-mock').lupaLaporan(); // sheet diubah langsung (bukan lewat aplikasi): simpanan laporan dibuang
const MR2 = post({ aksi: 'mitra', k: 'dk7yf6cp' });
assert.strictEqual(MR2.ukuran['Ibu Risma (Katsu)'].harga, 160);
console.log('Uji sheet Ukuran Kresek lulus');

// 10. Packaging: catat cash / potong setoran, batalkan, stok masuk, dan potongan ke setoran berikutnya
const { lap: lap10, setNow: sn10 } = require('./gas-mock');
sn10(new Date(2026, 11, 2, 9, 0)); // Rabu 2 Des pagi
c9.CacheService.getScriptCache().remove('gagal:tanpa-id'); c9.CacheService.getScriptCache().remove('gagalSemua'); // buka kunci dari uji 7
const R = post({ aksi: 'login', pin: '2222' }), U = post({ aksi: 'login', pin: '4444' });
assert.strictEqual(R.stok, true, 'semua boleh input stok'); assert.strictEqual(U.stok, false, 'kecuali kolom E diisi Tidak');
const HP = post({ aksi: 'hari', token: R.token });
assert.ok(HP.pkg.barang.find(x => x.nama === 'Sumo Thinwall 500 ml').restock, 'Sumo 500 sisa 11 <= batas 20');
const rab = lap10.getSheetByName('Rabu (2 Des)');
assert.strictEqual(rab.cell(3, 19).v, 'Packaging (potong besok)');
assert.ok(/SUMIFS\('Stok Packaging'!\$F\$25:\$F\$224/.test(rab.cell(4, 19).f), 'kolom S menjumlah packaging potong setoran');
assert.strictEqual(rab.cell(4, 16).f, '=M4-O4-N(S4)', 'sisa saldo dikurangi packaging');
assert.ok(lap10.getSheetByName('Sabtu (28 Nov)').cell(4, 16).f === '=M4-O4-N(S4)', 'semua sheet harian ikut dipasang');
assert.strictEqual(rab.cell(3, 20).v, 'Packaging (potong hari ini)');
assert.ok(/"Potong Hari Ini"\)\)$/.test(rab.cell(4, 20).f), 'kolom T menjumlah packaging potong hari ini');
assert.strictEqual(rab.cell(4, 13).f, '=K4+L4-N(R4)-N(T4)', 'tagihan hari ini dikurangi packaging pagi');
const SP = post({ aksi: 'simpan', token: R.token, ops: [
  { id: 'p1', row: 4, nama: 'Pa Yoga', jenis: 'packaging', barang: 'Sumo Thinwall 500 ml', pack: 3, cara: 'potong' },
  { id: 'p2', row: 5, nama: 'Ibu Risma (Katsu)', jenis: 'packaging', barang: 'Freshware Thinwall 500 ml', pack: 1, cara: 'cash' },
  { id: 'p5', row: 4, nama: 'Pa Yoga', jenis: 'packaging', barang: 'Sumo Thinwall 500 ml', pack: 1, cara: 'hari' },
  { id: 'p3', row: 5, nama: 'Ibu Risma (Katsu)', jenis: 'packaging', barang: 'Barang Ngasal', pack: 1, cara: 'cash' },
] });
assert.ok(SP.hasil[0].ok && SP.hasil[1].ok && SP.hasil[2].ok && !SP.hasil[3].ok, JSON.stringify(SP));
const sp = lap10.getSheetByName('Stok Packaging');
assert.strictEqual(sp.cell(25, 2).v, 'Pa Yoga'); assert.strictEqual(sp.cell(25, 3).v, 'Sumo Thinwall 500 ml'); assert.strictEqual(sp.cell(25, 4).v, 3);
assert.strictEqual(sp.cell(25, 8).v, 'Potong Setoran'); assert.strictEqual(sp.cell(26, 8).v, 'Lunas Cash'); assert.strictEqual(sp.cell(27, 8).v, 'Potong Hari Ini');
assert.ok(typeof sp.cell(25, 1).v.getTime === 'function', 'tanggal tertulis sebagai tanggal');
assert.strictEqual(post({ aksi: 'hari', token: R.token }).pkg.hariIni.length, 3);
assert.strictEqual(post({ aksi: 'hari', token: R.token }).pkg.hariIni.filter(e => e.cara === 'hari').length, 1, 'cara hari terbaca lagi');
post({ aksi: 'simpan', token: R.token, ops: [{ id: 'p4', jenis: 'hapusPackaging', ref: 'p2' }] });
assert.strictEqual(sp.cell(26, 2).v, '', 'catatan dibatalkan');
assert.strictEqual(post({ aksi: 'hari', token: R.token }).pkg.hariIni.length, 2);
const st = post({ aksi: 'simpan', token: U.token, ops: [{ id: 's1', jenis: 'stokMasuk', barang: 'Sumo Thinwall 500 ml', pack: 20 }] });
assert.strictEqual(st.hasil[0].ok, false, 'petugas tanpa izin ditolak');
post({ aksi: 'simpan', token: R.token, ops: [{ id: 's2', jenis: 'stokMasuk', barang: 'Sumo Thinwall 500 ml', pack: 20 }] });
assert.strictEqual(sp.cell(5, 3).v, 31, 'stok awal 11 + 20');
const MP = post({ aksi: 'mitra', k: 'au9szb25' });
const hariRabu = MP.minggu.flatMap(w => w.hari).find(h => h.iso === '2026-12-02');
assert.ok(hariRabu && hariRabu.pack.map(p => p.cara).sort().join() === 'hari,potong', 'packaging tampil di laporan mitra: ' + JSON.stringify(hariRabu && hariRabu.pack));
console.log('Uji packaging lulus');

// 11. Riwayat lama dari Arsip + hitung stok
const { setNow: sn11 } = require('./gas-mock');
sn11(new Date(2026, 11, 4, 15, 0));
c9.CacheService.getScriptCache().remove('arsip:2026-12-04');
const MY = post({ aksi: 'mitra', k: 'au9szb25' });
const semuaHariYoga = MY.minggu.flatMap(w => w.hari);
const h20 = semuaHariYoga.find(h => h.iso === '2026-11-20');
assert.ok(h20 && h20.item[0].rp === 360000, 'data arsip 20 Nov tampil');
assert.ok(!semuaHariYoga.find(h => h.iso === '2026-11-25' && h.item.some(i => i.rp === 891000)), 'tanggal >= 23 Nov tidak diambil dari arsip');
assert.strictEqual(MY.minggu.find(w => w.jumat === '2026-11-20').mulai, '2026-11-20');
const MRi = post({ aksi: 'mitra', k: 'dk7yf6cp' });
assert.ok(MRi.minggu.flatMap(w => w.hari).some(h => h.iso === '2026-11-21' && h.item[0].nama === 'Ibu Risma'), 'varian nama arsip ikut (Ibu Risma -> Ibu Risma (Katsu))');
const R11 = post({ aksi: 'login', pin: '2222' });
const sp11 = lap10.getSheetByName('Stok Packaging'); sp11.cell(3, 7).v = 5; // sudah terjual 5 pack minggu ini
post({ aksi: 'simpan', token: R11.token, ops: [{ id: 'o1', jenis: 'opname', barang: 'Freshware Thinwall 500 ml', sisa: 30 }] });
assert.strictEqual(sp11.cell(3, 3).v, 35, 'stok awal = sisa fisik 30 + terjual 5');
console.log('Uji riwayat arsip & hitung stok lulus');

// 12. Menu Kelola (owner)
const { database: db12, setNow: sn12, portal: portal12 } = require('./gas-mock');
sn12(new Date(2026, 11, 2, 10, 0)); // Rabu 2 Des
c9.CacheService.getScriptCache().remove('gagal:tanpa-id'); c9.CacheService.getScriptCache().remove('gagalSemua');
const OW = post({ aksi: 'login', pin: '123456' }), PT = post({ aksi: 'login', pin: '2222' });
assert.strictEqual(post({ aksi: 'kelolaData', token: PT.token }).ok, true, 'petugas juga boleh buka Kelola');
assert.strictEqual(post({ aksi: 'kelolaLaporan', token: PT.token }).ok, false, 'laporan tetap khusus owner');
const KD = post({ aksi: 'kelolaData', token: OW.token });
assert.ok(KD.ok, KD.pesan); assert.strictEqual(KD.harga.length, 3);
assert.ok(KD.mitra.find(x => x.nama === 'Ibu Risma (Katsu)' && x.sapaan === 'Ibu' && x.kresek === 26));
// ubah ukuran Ibu Risma: hari lalu dikunci, hari ini tetap rumus
const lap12 = require('./gas-mock').lap;
const sab = lap12.getSheetByName('Sabtu (28 Nov)'), rab12 = lap12.getSheetByName('Rabu (2 Des)');
sab.cell(5, 4).f = '=VLOOKUP'; rab12.cell(5, 4).f = '=VLOOKUP';
const UB = post({ aksi: 'kelolaMitra', token: OW.token, m: { lama: 'Ibu Risma (Katsu)', sapaan: 'Ibu', panggilan: 'Risma', produk: 'Katsu', ukuran: 'Extra Large', kresek: 26, cara: 'Cash', status: 'Aktif' } });
assert.ok(UB.ok, UB.pesan);
assert.strictEqual(lap12.getSheetByName('Master Supplier').cell(5, 3).v, 'Extra Large');
assert.ok(!sab.cell(5, 4).f, 'Sabtu (sudah lewat) dikunci jadi nilai');
assert.strictEqual(rab12.cell(5, 4).f, '=VLOOKUP', 'hari ini tetap pakai rumus');
assert.strictEqual(db12.getSheetByName('Data Mitra').cell(7, 3).v, 'Extra Large', 'Database ikut diubah');
// ganti nama Pa Yoga -> Pa Yoga (Gorengan): kode tetap, riwayat lama tetap tampil
const GN = post({ aksi: 'kelolaMitra', token: OW.token, m: { lama: 'Pa Yoga', sapaan: 'Pa', panggilan: 'Yoga', produk: 'Gorengan', ukuran: 'Extra Large', kresek: 18, cara: 'Cash', status: 'Aktif' } });
assert.ok(GN.ok, GN.pesan); assert.strictEqual(GN.nama, 'Pa Yoga (Gorengan)'); assert.strictEqual(GN.kode, 'au9szb25');
assert.strictEqual(lap12.getSheetByName('Master Supplier').cell(4, 2).v, 'Pa Yoga (Gorengan)');
c9.CacheService.getScriptCache().remove('arsip:2026-12-02');
const MG = post({ aksi: 'mitra', k: 'au9szb25' });
assert.ok(MG.ok && MG.minggu.flatMap(w => w.hari).some(h => h.iso === '2026-11-20'), 'riwayat dengan nama lama tetap tampil');
// nama kembar ditolak
assert.strictEqual(post({ aksi: 'kelolaMitra', token: OW.token, m: { sapaan: 'Pa', panggilan: 'Yoga', produk: 'Gorengan', ukuran: 'Large', cara: 'Cash' } }).ok, false);
// mitra baru
const MB = post({ aksi: 'kelolaMitra', token: OW.token, m: { sapaan: 'Teh', panggilan: 'Rina', produk: 'Cireng', ukuran: 'Standard', kresek: 18, cara: 'Transfer', status: 'Aktif' } });
assert.ok(MB.ok, MB.pesan); assert.ok(/^[a-z0-9]{8}$/.test(MB.kode)); assert.ok(MB.link.endsWith('?k=' + MB.kode));
assert.strictEqual(lap12.getSheetByName('Master Supplier').cell(7, 2).v, 'Teh Rina (Cireng)');
assert.strictEqual(lap12.getSheetByName('Master Supplier').cell(7, 6).v, 'TRANSFER');
assert.ok(portal12.getSheetByName('Mitra').getDataRange().getValues().some(r => r[0] === 'Teh Rina (Cireng)' && r[1] === MB.kode));
assert.ok(db12.getSheetByName('Data Mitra').getDataRange().getValues().some(r => r[12] === 'Teh' && r[13] === 'Rina' && r[6] === 'Transfer'));
// harga setor
assert.strictEqual(post({ aksi: 'kelolaHarga', token: OW.token, rows: [['Large', 11000, 10000]] }).ok, false, 'setor > jual ditolak');
const HG = post({ aksi: 'kelolaHarga', token: OW.token, rows: [['Extra Large', 9000, 10000], ['Large', 8700, 10000], ['Standard', 8000, 10000], ['Medium', 4500, 5000]] });
assert.ok(HG.ok, HG.pesan); assert.strictEqual(lap12.getSheetByName('Master Supplier').cell(5, 9).v, 8700); assert.strictEqual(lap12.getSheetByName('Master Supplier').cell(7, 8).v, 'Medium');
// packaging & kresek
const PK = post({ aksi: 'kelolaPkg', token: OW.token, rows: [['Sumo Thinwall 500 ml', 23625, 26000, 20], ['Sumo Thinwall 650 ml', 25125, 27000, 6]] });
assert.ok(PK.ok, PK.pesan);
const sp12 = lap12.getSheetByName('Stok Packaging');
assert.strictEqual(sp12.cell(5, 5).v, 26000); assert.ok([4, 6, 7, 8, 9, 10].some(r => sp12.cell(r, 1).v === 'Sumo Thinwall 650 ml'), 'barang baru masuk baris kosong');
const KR = post({ aksi: 'kelolaKresek', token: OW.token, rows: [[15, 65], [18, 90], [24, 125], [26, 160]] });
assert.ok(KR.ok); assert.strictEqual(post({ aksi: 'mitra', k: 'dk7yf6cp' }).ukuran['Ibu Risma (Katsu)'].harga, 160);
console.log('Uji menu Kelola lulus');

// 13. Daftar transfer: owner centang, C151 otomatis
{
  const { lap: l13, database: d13, setNow: sn13 } = require('./gas-mock');
  sn13(new Date(2026, 11, 4, 16, 0)); // Jumat 4 Des
  const ms = l13.getSheetByName('Master Supplier'), jm = l13.getSheetByName('Jumat (4 Des)');
  const rT = [4, 5, 6, 7, 8, 9, 10].find(r => jm.cell(r, 2).v === 'Teh Dini (Bolen)');
  assert.ok(rT && ms.cell(rT, 6).v === 'TRANSFER');
  d13.getSheetByName('Data Mitra').appendRow([3, 'Teh Dini (Bolen)', 'Extra Large', 'Aktif', '0812', '', 'Transfer', 'BCA', '1234567890', 'Dini R', '', '', 'Teh', 'Dini', 'Bolen', 'Teh Dini (Bolen)']);
  jm.cell(rT, 13).v = 850000; jm.cell(rT, 14).v = 'Siap Transfer'; jm.cell(151, 3).v = '';
  c9.CacheService.getScriptCache().remove('dbRek'); // Database diubah langsung di sheet (bukan lewat Kelola)
  const O13 = post({ aksi: 'login', pin: '123456' }), P13 = post({ aksi: 'login', pin: '2222' });
  const H13 = post({ aksi: 'hari', token: O13.token });
  const td = H13.mitra.find(m => m.nama === 'Teh Dini (Bolen)');
  assert.deepStrictEqual(td.rek, { bank: 'BCA', no: '1234567890', an: 'Dini R' }, 'owner dapat no rekening');
  assert.ok(post({ aksi: 'hari', token: P13.token }).mitra.find(m => m.nama === 'Teh Dini (Bolen)').rek, 'petugas juga dapat no rekening');
  post({ aksi: 'simpan', token: O13.token, ops: [{ id: 't1', row: rT, nama: 'Teh Dini (Bolen)', jenis: 'transfer' }] });
  assert.strictEqual(jm.cell(rT, 14).v, 'Lunas Transfer');
  assert.strictEqual(jm.cell(151, 3).v, 'Sudah Ditransfer', 'semua transfer lunas -> C151');
  post({ aksi: 'simpan', token: O13.token, ops: [{ id: 't2', row: rT, nama: 'Teh Dini (Bolen)', jenis: 'batal' }] });
  assert.strictEqual(jm.cell(151, 3).v, '', 'dibatalkan -> C151 kosong lagi');
  // Batal bayar cash tidak menyentuh C151 yang diisi manual
  jm.cell(151, 3).v = 'Sudah Ditransfer';
  post({ aksi: 'simpan', token: O13.token, ops: [{ id: 't3', row: 4, nama: 'Pa Yoga', jenis: 'batal' }] });
  assert.strictEqual(jm.cell(151, 3).v, 'Sudah Ditransfer', 'batal mitra cash tidak mengubah C151');
  console.log('Uji daftar transfer lulus');
}

// 14. Hapus mitra: hanya yang belum ada data minggu ini
{
  const { lap: l14, setNow: sn14, portal: p14 } = require('./gas-mock');
  sn14(new Date(2026, 11, 2, 10, 0));
  const O14 = post({ aksi: 'login', pin: '123456' }), P14 = post({ aksi: 'login', pin: '2222' });
  const lama = String(l14.getSheetByName('Master Supplier').cell(4, 2).v); // baris 4 sudah ada setoran di file contoh
  const h1 = post({ aksi: 'kelolaHapus', token: O14.token, nama: lama });
  assert.ok(!h1.ok && /Berhenti/.test(h1.pesan), 'mitra yang sudah setor tidak bisa dihapus: ' + h1.pesan);
  const nb = post({ aksi: 'kelolaMitra', token: O14.token, m: { sapaan: 'Mang', panggilan: 'Salah', produk: 'Ketik', ukuran: 'Standard', cara: 'Cash', status: 'Aktif', kresek: 18 } });
  assert.ok(nb.ok, nb.pesan);
  const ms = l14.getSheetByName('Master Supplier'), cari = () => ms.getDataRange().getValues().findIndex(r => r[1] === 'Mang Salah (Ketik)');
  assert.ok(cari() >= 0);
  const h2 = post({ aksi: 'kelolaHapus', token: O14.token, nama: 'Mang Salah (Ketik)' });
  assert.ok(h2.ok, h2.pesan); assert.strictEqual(cari(), -1, 'baris Master dikosongkan');
  assert.ok(!p14.getSheetByName('Ukuran Kresek').getDataRange().getValues().some(r => r[0] === 'Mang Salah (Ketik)'), 'ukuran kresek ikut dihapus');
  assert.ok(post({ aksi: 'hari', token: O14.token }).mitra.every(m => typeof m.ukuran === 'string'), 'hari mengirim ukuran');
  console.log('Uji hapus mitra lulus');
}

// 15. Absen & gaji
{
  const { setNow: sn15, portal: p15 } = require('./gas-mock');
  sn15(new Date(2026, 10, 29, 10, 0)); // Minggu 29 Nov
  const O15 = post({ aksi: 'login', pin: '123456' }), P15 = post({ aksi: 'login', pin: '2222' });
  assert.strictEqual(post({ aksi: 'kelolaAbsen', token: P15.token }).ok, true, 'petugas juga bisa buka absen');
  const A0 = post({ aksi: 'kelolaAbsen', token: O15.token });
  assert.ok(A0.ok && A0.karyawan.find(k => k.nama === 'Teh Indah' && k.gaji === 120000), 'karyawan awal terpasang');
  const set = (t, st) => post({ aksi: 'kelolaAbsenSet', token: O15.token, nama: 'Teh Indah', tanggal: t, status: st });
  ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-29'].forEach(t => assert.ok(set(t, 'm').ok));
  assert.ok(set('2026-11-28', 'l').ok);
  assert.strictEqual(set('2026-11-30', 'm').ok, false, 'tanggal depan ditolak');
  set('2026-11-27', 'l'); set('2026-11-26', '');            // ganti jadi libur, lalu dikosongkan
  assert.ok(post({ aksi: 'kelolaAmbilGaji', token: O15.token, nama: 'Teh Indah', jumlah: 100000 }).ok);
  assert.strictEqual(post({ aksi: 'kelolaAmbilGaji', token: O15.token, nama: 'Siapa', jumlah: 1 }).ok, false);
  const A = post({ aksi: 'kelolaAbsen', token: O15.token });
  const ab = A.absen['Teh Indah'];
  assert.deepStrictEqual(Object.keys(ab).sort(), ['2026-11-25', '2026-11-27', '2026-11-28', '2026-11-29']);
  const masuk = Object.values(ab).filter(x => x[0] === 'm'), upah = masuk.reduce((a, x) => a + x[1], 0);
  assert.strictEqual(masuk.length, 2); assert.strictEqual(upah, 240000);
  assert.deepStrictEqual(A.ambil['Teh Indah'], [['2026-11-29', 100000]]);
  // Tarif naik: hari yang sudah dicatat tetap upah lama
  post({ aksi: 'kelolaKaryawan', token: O15.token, rows: [['Teh Indah', 130000, 'Aktif'], ['Rama', 60000, 'Aktif'], ['Om Toni', 10000, 'Aktif']] });
  set('2026-11-29', 'm');
  assert.strictEqual(post({ aksi: 'kelolaAbsen', token: O15.token }).absen['Teh Indah']['2026-11-29'][1], 120000, 'upah lama tidak berubah');
  set('2026-11-24', 'm');
  assert.strictEqual(post({ aksi: 'kelolaAbsen', token: O15.token }).absen['Teh Indah']['2026-11-24'][1], 130000, 'hari baru pakai tarif baru');
  assert.ok(p15.getSheetByName('Absen') && p15.getSheetByName('Ambil Gaji'));
  console.log('Uji absen & gaji lulus');
}

// 16. Katalog produk
{
  const { setNow: sn16, portal: p16, database: d16 } = require('./gas-mock');
  sn16(new Date(2026, 11, 2, 10, 0));
  const P16 = post({ aksi: 'login', pin: '2222' });
  const K0 = post({ aksi: 'produk', token: P16.token });
  assert.ok(K0.ok, K0.pesan);
  assert.ok(K0.produk.some(x => x.mitra === 'Ibu Risma' && x.produk === 'Katsu' && x.status === 'Produk utama' && x.harga === 10000), 'isi awal dari nama mitra: ' + JSON.stringify(K0.produk));
  assert.ok(K0.mitra.some(m => m.nama === 'Teh Dini' && m.wa === '0812'), 'no WA ikut (petugas juga boleh): ' + JSON.stringify(K0.mitra));
  assert.ok(post({ aksi: 'produkSet', token: P16.token, p: { mitra: 'Pa Yoga', produk: 'Pastel', status: 'Kadang-kadang', harga: 3000, catatan: 'min 20' } }).ok);
  assert.strictEqual(post({ aksi: 'produkSet', token: P16.token, p: { mitra: 'Pa Yoga', produk: '' } }).ok, false, 'nama produk wajib');
  const K1 = post({ aksi: 'produk', token: P16.token }), pastel = K1.produk.find(x => x.produk === 'Pastel');
  assert.ok(pastel && pastel.oleh === 'Rama' && pastel.tgl === '2026-12-02' && pastel.catatan === 'min 20');
  assert.ok(post({ aksi: 'produkSet', token: P16.token, p: { baris: pastel.baris, mitra: 'Pa Yoga', produk: 'Pastel', status: 'Berhenti', harga: 3500 } }).ok);
  assert.strictEqual(post({ aksi: 'produkSet', token: P16.token, p: { baris: pastel.baris, mitra: 'Orang Lain', produk: 'X' } }).ok, false, 'baris harus cocok mitranya');
  const p2 = post({ aksi: 'produk', token: P16.token }).produk.find(x => x.produk === 'Pastel');
  assert.strictEqual(p2.status, 'Berhenti'); assert.strictEqual(p2.harga, 3500); assert.strictEqual(p2.oleh, 'Rama', 'pencatat pertama tetap');
  console.log('Uji katalog produk lulus');
}

// 17. Kas harian, pengeluaran, laporan owner
{
  const { lap: l17, setNow: sn17, portal: p17 } = require('./gas-mock');
  sn17(new Date(2026, 11, 3, 20, 0)); // Kamis 3 Des
  ['Sabtu (28 Nov)', 'Minggu (29 Nov)', 'Senin (30 Nov)', 'Selasa (1 Des)', 'Rabu (2 Des)', 'Kamis (3 Des)'].forEach(n => {
    const sh = l17.getSheetByName(n); [4, 5, 6].forEach(r => { if (sh.cell(r, 2).v) { sh.cell(r, 5).v = 10000; sh.cell(r, 6).v = 30; sh.cell(r, 7).v = 0; sh.cell(r, 8).v = 30; sh.cell(r, 11).v = 30 * sh.cell(r, 4).v; } });
  });
  const kam = l17.getSheetByName('Kamis (3 Des)');
  kam.cell(4, 14).v = 'Lunas Cash'; kam.cell(4, 15).v = 270000;           // Pa Yoga dibayar cash dari laci
  kam.cell(5, 14).v = 'Belum Bayar'; kam.cell(5, 13).v = 255000;          // Ibu Risma tidak ambil
  const P17 = post({ aksi: 'login', pin: '2222' }), O17 = post({ aksi: 'login', pin: '123456' });
  assert.ok(post({ aksi: 'kasSet', token: P17.token, c1: 500000 }).ok);
  assert.ok(post({ aksi: 'kasSet', token: P17.token, c2: 300000, q: 120000 }).ok, 'batch 2 tidak menghapus batch 1');
  assert.ok(post({ aksi: 'keluarSet', token: P17.token, ket: 'Plastik 2 pak', jumlah: 24000, dari: 'Laci kasir' }).ok);
  assert.ok(post({ aksi: 'keluarSet', token: P17.token, ket: 'Gas', jumlah: 25000, dari: 'Uang kas' }).ok);
  assert.strictEqual(post({ aksi: 'keluarSet', token: P17.token, ket: '', jumlah: 1 }).ok, false);
  const K17 = post({ aksi: 'kas', token: P17.token });
  assert.deepStrictEqual([K17.kas.c1, K17.kas.c2, K17.kas.q], [500000, 300000, 120000]);
  assert.strictEqual(K17.keluar.length, 2);
  const salah = post({ aksi: 'keluarSet', token: P17.token, ket: 'salah ketik', jumlah: 999 });
  const brs = post({ aksi: 'kas', token: P17.token }).keluar.find(x => x.ket === 'salah ketik').baris;
  assert.ok(post({ aksi: 'keluarHapus', token: P17.token, baris: brs }).ok && salah.ok);
  assert.strictEqual(post({ aksi: 'kas', token: P17.token }).keluar.length, 2, 'catatan salah dihapus');
  assert.strictEqual(post({ aksi: 'kelolaLaporan', token: P17.token }).ok, false, 'laporan khusus owner');
  const L = post({ aksi: 'kelolaLaporan', token: O17.token });
  assert.ok(L.ok, L.pesan);
  const d = L.hari['2026-12-03'];
  assert.ok(d, Object.keys(L.hari).join());
  assert.strictEqual(d.laku, 90); assert.strictEqual(d.jual, 900000, 'laku x harga jual');
  assert.strictEqual(d.hak, 30 * 9000 + 30 * 8500 + 30 * 8500);
  assert.strictEqual(d.bayarCash, 270000);
  assert.deepStrictEqual([d.kas.b1, d.kas.b2, d.kas.q], [500000, 300000, 120000]);
  assert.strictEqual(d.keluar, 49000); assert.strictEqual(d.keluarLaci, 24000); assert.strictEqual(d.keluarTas, 25000);
  assert.ok(L.belum.some(b => b[0] === 'Ibu Risma (Katsu)' && b[1] === 255000), 'uang mitra belum diambil: ' + JSON.stringify(L.belum));
  assert.ok(d.top['Pa Yoga'] && d.top['Pa Yoga'][0] === 30);
  // Buku isi tas: hitung fisik kemarin (anchor) lalu hari ini = isi kemarin + laci dipindah − modal − bayar mitra − belanja tas + packaging cash ± owner
  const kh = p17.getSheetByName('Kas Harian');
  assert.strictEqual(kh.cell(1, 7).v, 'Modal pagi', 'kolom baru dipasang');
  sn17(new Date(2026, 11, 2, 21, 0));
  assert.ok(post({ aksi: 'kasSet', token: P17.token, tas: 483000 }).ok, 'hitung isi tas Rabu');
  sn17(new Date(2026, 11, 3, 21, 0));
  assert.ok(post({ aksi: 'kasSet', token: P17.token, m: 200000 }).ok);
  assert.strictEqual(post({ aksi: 'kas', token: P17.token }).kas.m, 200000);
  assert.ok(post({ aksi: 'keluarSet', token: P17.token, ket: 'Beli Sumo 2 pack', jumlah: 40000, dari: 'Packaging' }).ok);
  assert.strictEqual(post({ aksi: 'kelolaKasOwner', token: P17.token, jenis: 'Transfer ke lapak', jumlah: 500000 }).ok, false, 'transfer owner khusus owner');
  assert.ok(post({ aksi: 'kelolaKasOwner', token: O17.token, jenis: 'Transfer ke lapak', jumlah: 500000 }).ok);
  const L2 = post({ aksi: 'kelolaLaporan', token: O17.token }), k3 = L2.hari['2026-12-03'];
  // 483.000 + (500.000 + 300.000) − 200.000 − 270.000 (bayar mitra) − 25.000 (gas dari tas) − 40.000 (beli packaging) + packaging cash + 500.000 transfer
  const harus = 483000 + 800000 - 200000 - k3.bayarCash - 25000 - 40000 + k3.pkgCash + 500000;
  assert.strictEqual(k3.tasHarus, harus, 'isi tas seharusnya: ' + k3.tasHarus + ' vs ' + harus);
  assert.strictEqual(k3.jatah, k3.pkgJual - 40000, 'jatah packaging = terjual − beli stok');
  assert.ok(L2.tas && L2.tas.tanggal === '2026-12-03' && L2.tas.bebas === L2.tas.isi - L2.tas.jatah);
  assert.ok(post({ aksi: 'kasSet', token: P17.token, tas: harus }).ok);
  assert.strictEqual(post({ aksi: 'kelolaLaporan', token: O17.token }).hari['2026-12-03'].tasHitung, harus, 'hitungan petugas tersimpan');
  console.log('Uji kas & laporan lulus');
}

// 18. Pesanan pembeli
{
  const { setNow: sn18, portal: p18 } = require('./gas-mock');
  sn18(new Date(2026, 11, 3, 21, 0)); // Kamis 3 Des malam (hari sama dengan uji laporan)
  const P18 = post({ aksi: 'login', pin: '2222' }), O18 = post({ aksi: 'login', pin: '123456' });
  const baru = post({ aksi: 'pesananSet', token: P18.token, op: 'simpan', p: { nama: 'Bu Ani', wa: '0813', tgl: '2026-12-05', jam: '10:00', dp: 147500, lewat: 'Cash', catatan: '2 dus',
    items: [{ produk: 'Risoles mayo', mitra: 'Pa Yoga', qty: 50, harga: 3500, setor: 2800 }, { produk: 'Bolen', mitra: 'Teh Dini', qty: 30, harga: 4000, setor: 3200 }] } });
  assert.ok(baru.ok && baru.id, JSON.stringify(baru));
  assert.strictEqual(post({ aksi: 'pesananSet', token: P18.token, op: 'simpan', p: { nama: '', tgl: '2026-12-05', items: [] } }).ok, false, 'wajib nama & produk');
  let D = post({ aksi: 'pesanan', token: P18.token }), o = D.pesanan.find(x => x.id === baru.id);
  assert.strictEqual(o.total, 295000); assert.strictEqual(o.status, 'Baru'); assert.strictEqual(o.bayar[0].jumlah, 147500); assert.strictEqual(o.bayar[0].jenis, 'DP');
  assert.ok(post({ aksi: 'pesananSet', token: P18.token, op: 'status', id: baru.id, status: 'Dikonfirmasi' }).ok);
  assert.ok(post({ aksi: 'pesananSet', token: P18.token, op: 'status', id: baru.id, status: 'Diambil', bayar: 147500, lewat: 'QRIS' }).ok, 'pelunasan saat diambil');
  assert.ok(post({ aksi: 'pesananSet', token: P18.token, op: 'mitraBayar', id: baru.id }).ok);
  o = post({ aksi: 'pesanan', token: P18.token }).pesanan.find(x => x.id === baru.id);
  assert.strictEqual(o.status, 'Diambil'); assert.strictEqual(o.bayar.reduce((a, b) => a + b.jumlah, 0), 295000); assert.strictEqual(o.mitraBayar, '2026-12-03');
  const batal = post({ aksi: 'pesananSet', token: P18.token, op: 'simpan', p: { nama: 'Batal', tgl: '2026-12-06', dp: 10000, items: [{ produk: 'X', qty: 1, harga: 10000 }] } });
  const rb = post({ aksi: 'pesananSet', token: P18.token, op: 'status', id: batal.id, status: 'Batal' }); assert.ok(rb.ok, JSON.stringify([batal, rb]));
  const L = post({ aksi: 'kelolaLaporan', token: O18.token }).hari['2026-12-03'];
  assert.strictEqual(L.psn, 295000, 'uang pesanan masuk penjualan hari diterima (yang batal tidak)');
  assert.strictEqual(L.psnKas, 295000);
  assert.ok(L.hak >= 50 * 2800 + 30 * 3200, 'hak mitra pesanan masuk di hari dibayar');
  console.log('Uji pesanan lulus');
}

// 19. Stok kresek
{
  const { setNow: sn19, portal: p19 } = require('./gas-mock');
  sn19(new Date(2026, 11, 3, 21, 30));
  const P19 = post({ aksi: 'login', pin: '2222' }), U19 = post({ aksi: 'login', pin: '4444' });
  let K = post({ aksi: 'kresek', token: P19.token });
  assert.ok(K.ok && K.kresek.find(k => k.ukuran === 18 && k.isi === 100), JSON.stringify(K));
  assert.strictEqual(post({ aksi: 'kresekSet', token: U19.token, op: 'masuk', ukuran: 18, pak: 5 }).ok, false, 'kolom E Tidak: ditolak');
  // Hitung fisik kemarin (2 Des): 10 pak ukuran 18 -> 1000 lembar. Laku 3 Des (ukuran 18) mengurangi.
  const sk = p19.getSheetByName('Stok Kresek'), r18 = sk.getDataRange().getValues().findIndex(r => r[0] === 18) + 1;
  sk.cell(r18, 4).v = 1000; sk.cell(r18, 5).v = new Date(2026, 11, 2);
  assert.ok(post({ aksi: 'kresekSet', token: P19.token, op: 'masuk', ukuran: 18, pak: 2 }).ok);
  K = post({ aksi: 'kresek', token: P19.token });
  const k18 = K.kresek.find(k => k.ukuran === 18);
  assert.ok(k18.sisa < 1200 && k18.sisa > 0, 'sisa = 1000 + 200 - laku 3 Des ukuran 18: ' + k18.sisa);
  assert.ok(k18.pakaiHari > 0);
  assert.ok(post({ aksi: 'kresekSet', token: P19.token, op: 'hitung', rows: [[18, 7.5]] }).ok);
  assert.strictEqual(post({ aksi: 'kresek', token: P19.token }).kresek.find(k => k.ukuran === 18).sisa, 750, 'hitung fisik hari ini jadi patokan');
  console.log('Uji stok kresek lulus');
}

// 20. Update otomatis dari GitHub
{
  const { ctx: c20, portal: p20 } = require('./gas-mock');
  const fs20 = require('fs'), path20 = require('path');
  let kode = fs20.readFileSync(path20.join(__dirname, '../apps-script/Code.gs'), 'utf8'), man = fs20.readFileSync(path20.join(__dirname, '../apps-script/appsscript.json'), 'utf8');
  const panggil = [], props = {}, trig = [];
  c20.PropertiesService = { getScriptProperties: () => ({ getProperty: k => k in props ? props[k] : null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) };
  c20.ScriptApp = { getOAuthToken: () => 'tok', getProjectTriggers: () => trig, deleteTrigger: t => trig.splice(trig.indexOf(t), 1),
    newTrigger: f => { const b = { timeBased: () => b, everyMinutes: () => b, create: () => { trig.push({ getHandlerFunction: () => f }); } }; return b; } };
  c20.Logger = { log() {} };
  c20.Utilities.computeDigest = (a, s) => require('crypto').createHash('sha256').update(s).digest();
  c20.Utilities.base64Encode = b => Buffer.from(b).toString('base64');
  c20.Utilities.DigestAlgorithm = { SHA_256: 'sha256' };
  c20.UrlFetchApp = { fetch: (url, o) => {
    panggil.push([(o && o.method) || 'get', url, o && o.payload]);
    const ok = t => ({ getResponseCode: () => 200, getContentText: () => t });
    if (url.endsWith('Code.gs')) return ok(kode);
    if (url.endsWith('appsscript.json')) return ok(man);
    if (url.includes('oauth2.googleapis.com/token')) return ok('{"access_token":"dari-kunci"}');
    if (url.endsWith('/versions')) return ok('{"versionNumber":11}');
    return ok('{}');
  } };
  const r1 = c20.pasangUpdateOtomatis();
  assert.strictEqual(r1, 'terpasang versi 11', r1);
  assert.deepStrictEqual(trig.map(t => t.getHandlerFunction()).sort(), ['siapkanLaporanMitra', 'updateDariGitHub'], 'pemicu 15 menit + penyusun laporan mitra terpasang');
  const isi = JSON.parse(panggil.find(x => x[1].endsWith('/content'))[2]);
  assert.deepStrictEqual(isi.files.map(f => f.name), ['Code', 'appsscript']);
  const dep = JSON.parse(panggil.find(x => x[1].includes('/deployments/'))[2]);
  assert.strictEqual(dep.deploymentConfig.versionNumber, 11, 'deployment yang sama pakai versi baru');
  panggil.length = 0;
  assert.strictEqual(c20.updateDariGitHub(), 'sudah versi terbaru');
  assert.ok(!panggil.some(x => x[1].includes('script.googleapis.com')), 'tidak memasang ulang kalau sama');
  // Kode berubah -> terpasang otomatis
  kode += '\n// ubah'; assert.strictEqual(c20.updateDariGitHub(), 'terpasang versi 11');
  // Butuh izin baru -> tidak dipasang, tercatat di log
  man = man.replace('"https://www.googleapis.com/auth/drive"', '"https://www.googleapis.com/auth/drive",\n    "https://www.googleapis.com/auth/gmail.send"');
  panggil.length = 0;
  assert.ok(/izin baru/.test(c20.updateDariGitHub()));
  assert.ok(!panggil.some(x => x[1].includes('/deployments/')), 'tidak deploy kalau butuh izin baru');
  assert.ok(p20.getSheetByName('Log Aplikasi').getDataRange().getValues().some(r => r[4] === 'butuh izin baru'));
  // Kode rusak/terpotong dari GitHub -> tidak dipasang
  kode = 'rusak'; assert.ok(/tidak bisa dibaca/.test(c20.updateDariGitHub()));
  // Pakai kunci deploy (Script Properties) kalau ada
  props.kunciDeploy = 'rt'; delete props.versiGitHub; kode = fs20.readFileSync(path20.join(__dirname, '../apps-script/Code.gs'), 'utf8'); man = fs20.readFileSync(path20.join(__dirname, '../apps-script/appsscript.json'), 'utf8'); props.scopeTerpasang = c20.scopeManifest_(man);
  const tokenDipakai = []; const f0 = c20.UrlFetchApp.fetch; c20.UrlFetchApp.fetch = (u, o) => { if (o && o.headers && o.headers.Authorization) tokenDipakai.push(o.headers.Authorization); return f0(u, o); };
  assert.strictEqual(c20.updateDariGitHub(), 'terpasang versi 11'); assert.ok(tokenDipakai.every(t => t === 'Bearer dari-kunci') && tokenDipakai.length, 'API dipanggil pakai token dari kunci deploy');
  console.log('Uji update otomatis lulus');
}

// 21. Katalog Produk nyambung dengan Kelola Mitra
{
  const { setNow: sn21, portal: p21 } = require('./gas-mock');
  sn21(new Date(2026, 11, 3, 22, 0));
  const O21 = post({ aksi: 'login', pin: '123456' });
  const nb = post({ aksi: 'kelolaMitra', token: O21.token, m: { sapaan: 'Teh', panggilan: 'Vera', produk: 'Kue Lumpur', ukuran: 'Standard', cara: 'Transfer', status: 'Aktif', kresek: 18 } });
  assert.ok(nb.ok, nb.pesan);
  let K = post({ aksi: 'produk', token: O21.token });
  assert.ok(K.produk.some(x => x.mitra === 'Teh Vera' && x.produk === 'Kue Lumpur' && x.status === 'Produk utama' && x.harga === 10000), 'mitra baru langsung masuk katalog');
  const KD = post({ aksi: 'kelolaData', token: O21.token }), v = KD.mitra.find(m => m.nama === 'Teh Vera (Kue Lumpur)');
  const ub = post({ aksi: 'kelolaMitra', token: O21.token, m: Object.assign({}, v, { lama: v.nama, panggilan: 'Vera', produk: 'Kue Lumpur Pandan' }) });
  assert.ok(ub.ok, ub.pesan);
  K = post({ aksi: 'produk', token: O21.token });
  const vera = K.produk.filter(x => x.mitra === 'Teh Vera');
  assert.deepStrictEqual(vera.map(x => x.produk), ['Kue Lumpur Pandan'], 'ganti nama produk ikut pindah, tidak dobel: ' + JSON.stringify(vera));
  // Produk kedua Teh Vera lewat Kelola: kode sama; produk lama yang terlanjur beda kode tetap digabung
  const nb2 = post({ aksi: 'kelolaMitra', token: O21.token, m: { sapaan: 'Teh', panggilan: 'Vera', produk: 'Bolu', ukuran: 'Standard', cara: 'Transfer', status: 'Aktif', kresek: 18 } });
  assert.ok(nb2.ok, nb2.pesan);
  const kodeSh = p21.getSheetByName('Mitra'), kv = kodeSh.getDataRange().getValues();
  const kVera = kv.filter(r => String(r[0]).startsWith('Teh Vera')).map(r => r[1]);
  assert.strictEqual(new Set(kVera).size, 1, 'produk baru orang yang sama pakai kode sama: ' + JSON.stringify(kVera));
  kodeSh.appendRow(['Teh Vera (Brownies)', 'lama0001']);
  const Hv = ['Teh Vera (Kue Lumpur Pandan)', 'Teh Vera (Bolu)', 'Teh Vera (Brownies)', 'Pa Yoga'].map(n => ({ nama: n })); require('./gas-mock').ctx.pasangGrup_(Hv);
  assert.notStrictEqual(Hv[3].grup, Hv[0].grup, 'orang lain beda grup'); Hv.pop();
  assert.ok(Hv.length === 3 && new Set(Hv.map(m => m.grup)).size === 1, 'semua produk Teh Vera satu grup: ' + JSON.stringify(Hv.map(m => [m.nama, m.grup])));
  const MV = post({ aksi: 'mitra', k: kVera[0] });
  assert.ok(MV.ok && MV.produk.includes('Teh Vera (Brownies)'), 'laporan mitra ikut menampilkan produk berkode lama: ' + JSON.stringify(MV.produk));
  // Pisah Bu Lin & suami: ganti nama jadi "Pa Lin" -> kode sendiri, beda grup
  const lin = post({ aksi: 'kelolaMitra', token: O21.token, m: { sapaan: 'Ibu', panggilan: 'Lin', produk: '', ukuran: 'Standard', cara: 'Cash', status: 'Aktif', kresek: 18 } });
  const suami = post({ aksi: 'kelolaMitra', token: O21.token, m: { sapaan: 'Ibu', panggilan: 'Lin', produk: 'Suami', ukuran: 'Standard', cara: 'Cash', status: 'Aktif', kresek: 18 } });
  assert.ok(lin.ok && suami.ok, JSON.stringify([lin, suami]));
  const kodeLin = () => { const m = {}; p21.getSheetByName('Mitra').getDataRange().getValues().forEach(r => { m[r[0]] = r[1]; }); return m; };
  assert.strictEqual(kodeLin()['Ibu Lin'], kodeLin()['Ibu Lin (Suami)'], 'awalnya satu kode');
  const KD2 = post({ aksi: 'kelolaData', token: O21.token }), sm = KD2.mitra.find(m => m.nama === 'Ibu Lin (Suami)');
  const ren = post({ aksi: 'kelolaMitra', token: O21.token, m: Object.assign({}, sm, { lama: sm.nama, sapaan: 'Pa', panggilan: 'Lin', produk: '' }) });
  assert.ok(ren.ok, ren.pesan);
  const k2 = kodeLin();
  assert.ok(k2['Pa Lin'] && k2['Pa Lin'] !== k2['Ibu Lin'], 'Pa Lin dapat kode sendiri: ' + JSON.stringify([k2['Pa Lin'], k2['Ibu Lin']]));
  const G = [{ nama: 'Ibu Lin' }, { nama: 'Pa Lin' }]; require('./gas-mock').ctx.pasangGrup_(G);
  assert.notStrictEqual(G[0].grup, G[1].grup, 'Bu Lin dan Pa Lin tidak digabung lagi');
  assert.ok(!post({ aksi: 'mitra', k: k2['Ibu Lin'] }).produk.includes('Pa Lin'), 'laporan Bu Lin tidak memuat Pa Lin');
  console.log('Uji katalog nyambung lulus');
}

// 22. Tanda "kemarin setor" untuk urutan Setoran pagi
{
  const { setNow: sn22 } = require('./gas-mock');
  sn22(new Date(2026, 11, 4, 8, 0)); // Jumat; Kamis sudah ada kirim dari uji 17
  const H22 = post({ aksi: 'hari', token: post({ aksi: 'login', pin: '2222' }).token });
  assert.ok(H22.mitra.some(m => m.kemarin) && H22.mitra.every(m => typeof m.kemarin === 'boolean'), JSON.stringify(H22.mitra.map(m => [m.nama, m.kemarin])));
  console.log('Uji kemarin setor lulus');
}

// 23. Data diri satu orang disimpan ke semua golongannya
{
  const O23 = post({ aksi: 'login', pin: '123456' });
  const KD = post({ aksi: 'kelolaData', token: O23.token }), vera = KD.mitra.filter(m => m.nama.startsWith('Teh Vera'));
  assert.ok(vera.length >= 2, JSON.stringify(vera.map(m => m.nama)));
  const r = post({ aksi: 'kelolaMitraBanyak', token: O23.token, list: vera.map(m => Object.assign({}, m, { lama: m.nama, wa: '081299990000' })) });
  assert.ok(r.ok, r.pesan);
  const KD2 = post({ aksi: 'kelolaData', token: O23.token });
  assert.ok(KD2.mitra.filter(m => m.nama.startsWith('Teh Vera')).every(m => m.wa === '081299990000'), 'WA berubah di semua golongan');
  console.log('Uji data diri per orang lulus');
}

// 24. Mitra lupa dicatat minggu lalu: ditambahkan ke file minggu itu, lalu masuk/sisanya bisa diisi
{
  const { lama, Sheet: Sh } = require('./gas-mock');
  const ms = new Sh('Master Supplier');
  ms.cell(4, 2).v = 'Pa Yoga'; ms.cell(4, 3).v = 'Extra Large'; ms.cell(4, 6).v = 'CASH';
  [['Extra Large', 9000, 10000], ['Large', 8500, 10000]].forEach((h, i) => { ms.cell(4 + i, 8).v = h[0]; ms.cell(4 + i, 9).v = h[1]; ms.cell(4 + i, 10).v = h[2]; });
  const sel = new Sh('Selasa (24 Nov)');
  sel.cell(4, 2).v = 'Pa Yoga'; sel.cell(4, 4).v = 9000; sel.cell(4, 6).v = 10; sel.cell(4, 11).f = '=R[0]C[-3]*R[0]C[-7]'; sel.cell(4, 11).v = 0;
  lama.sh.push(ms, sel);
  const O24 = post({ aksi: 'login', pin: '123456' });
  const sebelum = post({ aksi: 'riwayat', token: O24.token, nama: 'Ibu Risma', dari: '2026-11-24', sampai: '2026-11-24' });
  assert.ok(sebelum.ok && sebelum.hari[0].rows.length === 0, 'belum ada di minggu lalu: ' + JSON.stringify(sebelum));
  const t = post({ aksi: 'kelolaTambahLama', token: O24.token, nama: 'Ibu Risma', tanggal: '2026-11-24' });
  assert.ok(t.ok, t.pesan);
  assert.ok(t.ditambah.length >= 1 && t.ditambah.every(n => n.startsWith('Ibu Risma')), JSON.stringify(t));
  const r5 = 5; // baris kosong pertama di file lama
  assert.strictEqual(ms.cell(r5, 2).v, t.ditambah[0], 'masuk ke Master Supplier file minggu itu');
  assert.strictEqual(sel.cell(r5, 2).v, t.ditambah[0], 'nama muncul di sheet hari');
  assert.ok(sel.cell(r5, 4).v > 0, 'harga setor terisi dari tabel minggu itu');
  assert.strictEqual(sel.cell(r5, 11).f, '=R[0]C[-3]*R[0]C[-7]', 'rumus hak disalin dari baris lain');
  const sesudah = post({ aksi: 'riwayat', token: O24.token, nama: 'Ibu Risma', dari: '2026-11-24', sampai: '2026-11-24' });
  const row = sesudah.hari[0].rows[0];
  assert.ok(row && row.row === r5, JSON.stringify(sesudah));
  const sv = post({ aksi: 'simpan', token: O24.token, ops: [{ id: 'x24a', tanggal: '2026-11-24', row: r5, nama: row.nama, jenis: 'kirim', nilai: 12 }, { id: 'x24b', tanggal: '2026-11-24', row: r5, nama: row.nama, jenis: 'sisa', nilai: 2 }] });
  assert.ok(sv.ok && sv.hasil.every(h => h.ok), JSON.stringify(sv));
  assert.strictEqual(sel.cell(r5, 6).v, 12); assert.strictEqual(sel.cell(r5, 7).v, 2);
  assert.strictEqual(post({ aksi: 'kelolaTambahLama', token: O24.token, nama: 'Ibu Risma', tanggal: '2026-11-24' }).ok, false, 'tidak dobel');
  console.log('Uji tambah ke minggu lalu lulus');
}

// 25. Masuk dikosongkan (baris dobel): masuk dan sisa jadi kosong, tidak muncul di laporan
{
  const { lama } = require('./gas-mock');
  const O25 = post({ aksi: 'login', pin: '123456' }), sel = lama.getSheetByName('Selasa (24 Nov)');
  const r = post({ aksi: 'simpan', token: O25.token, ops: [{ id: 'x25', tanggal: '2026-11-24', row: 5, nama: sel.cell(5, 2).v, jenis: 'kirim', nilai: null }] });
  assert.ok(r.ok && r.hasil[0].ok, JSON.stringify(r));
  assert.strictEqual(sel.cell(5, 6).v, ''); assert.strictEqual(sel.cell(5, 7).v, '');
  console.log('Uji kosongkan baris lulus');
}

// 26. Pesanan: bayar dengan tanggal mundur, lalu hapus pembayaran yang salah catat
{
  const O26 = post({ aksi: 'login', pin: '123456' });
  const sv = post({ aksi: 'pesananSet', token: O26.token, op: 'simpan', p: { nama: 'Samuel', tgl: '2026-12-05', items: [{ produk: 'Nasi', qty: 24, harga: 10000, setor: 9000 }], dp: 120000, lewat: 'Cash' } });
  assert.ok(sv.ok, sv.pesan);
  let o = post({ aksi: 'pesanan', token: O26.token }).pesanan.find(x => x.id === sv.id);
  assert.strictEqual(o.bayar.length, 1); assert.ok(o.bayar[0].baris >= 2);
  assert.ok(post({ aksi: 'pesananSet', token: O26.token, op: 'hapusBayar', id: sv.id, baris: o.bayar[0].baris }).ok);
  assert.strictEqual(post({ aksi: 'pesananSet', token: O26.token, op: 'hapusBayar', id: 'SALAH', baris: 2 }).ok, false, 'baris milik pesanan lain ditolak');
  assert.ok(post({ aksi: 'pesananSet', token: O26.token, op: 'bayar', id: sv.id, jumlah: 240000, lewat: 'Cash', jenis: 'Pelunasan', tgl: '2026-11-30' }).ok);
  o = post({ aksi: 'pesanan', token: O26.token }).pesanan.find(x => x.id === sv.id);
  assert.deepStrictEqual(o.bayar.map(b => [b.jumlah, b.jenis, b.tgl]), [[240000, 'Pelunasan', '2026-11-30']]);
  console.log('Uji hapus bayar pesanan lulus');
}

// 27. Info pembayaran pesanan: disimpan owner di server, dibaca semua petugas
{
  const O27 = post({ aksi: 'login', pin: '123456' }), R27 = post({ aksi: 'login', pin: '2222' });
  assert.strictEqual(post({ aksi: 'pesananSet', token: R27.token, op: 'infoBayar', teks: 'x' }).ok, false, 'petugas tidak bisa ubah');
  assert.ok(post({ aksi: 'pesananSet', token: O27.token, op: 'infoBayar', teks: 'Transfer BCA 123 a.n. Contoh' }).ok);
  assert.strictEqual(post({ aksi: 'pesanan', token: R27.token }).infoBayar, 'Transfer BCA 123 a.n. Contoh');
  console.log('Uji info pembayaran lulus');
}

// 28. Laporan mitra disiapkan sekaligus untuk semua mitra, lalu diambil dari simpanan
{
  const { ctx: c28, lupaLaporan } = require('./gas-mock');
  lupaLaporan();
  const r = c28.siapkanLaporanMitra();
  assert.ok(/laporan mitra disiapkan/.test(r), r);
  assert.strictEqual(c28.siapkanLaporanMitra(), 'tidak ada perubahan', 'tidak disusun ulang kalau data tidak berubah');
  const M = post({ aksi: 'mitra', k: 'au9szb25' });
  assert.ok(M.ok && M.nama === 'Pa Yoga', JSON.stringify(M).slice(0, 200));
  console.log('Uji laporan mitra disiapkan lulus');
}

// 29. PIN salah dikunci per HP: HP lain tetap bisa masuk
{
  const { lupaLaporan } = require('./gas-mock');
  for (let i = 0; i < 5; i++) post({ aksi: 'login', pin: '0000', perangkat: 'hpsalah123' });
  assert.strictEqual(post({ aksi: 'login', pin: '2222', perangkat: 'hpsalah123' }).ok, false, 'HP yang salah 5x terkunci');
  assert.ok(post({ aksi: 'login', pin: '123456', perangkat: 'hpowner999' }).ok, 'HP lain tetap bisa masuk');
  console.log('Uji kunci PIN per HP lulus');
}

// 30. Form pesanan pembeli (tanpa PIN): masuk ke Pesanan, harga Rp 10.000, dibatasi 3 per nomor per hari
{
  const { portal: p30 } = require('./gas-mock');
  const isi = { nama: 'Kak Dewi', wa: '0812 3456 7890', tgl: '2026-12-06', jam: '07:00', items: [{ produk: 'Sandwich katsu', qty: 20 }, { produk: 'Risol mayo', qty: 5 }], catatan: 'dipisah' };
  assert.strictEqual(post({ aksi: 'pesanForm', p: Object.assign({}, isi, { tgl: '2026-12-04' }) }).ok, false, 'hari ini ditolak (minimal H-1)');
  assert.strictEqual(post({ aksi: 'pesanForm', p: Object.assign({}, isi, { items: [] }) }).ok, false, 'tanpa jajanan ditolak');
  assert.strictEqual(post({ aksi: 'pesanForm', p: Object.assign({}, isi, { jam: '11:00', items: [{ produk: 'Risol', qty: 15 }] }) }).ok, false, 'di atas jam 10 kurang dari 20 pcs ditolak');
  assert.strictEqual(post({ aksi: 'pesanForm', p: Object.assign({}, isi, { jam: '10:00', items: [{ produk: 'Risol', qty: 5 }], antar: true, alamat: 'x' }) }).ok, true, 'jam 10.00 pas boleh sedikit; antar diabaikan');
  const r = post({ aksi: 'pesanForm', p: isi });
  assert.ok(r.ok && r.total === 250000, JSON.stringify(r));
  const row = p30.getSheetByName('Pesanan').getDataRange().getValues().find(x => x[0] === r.id);
  assert.ok(row && row[2] === 'Kak Dewi' && row[3] === '6281234567890' && row[10] === 'Form web' && row[9] === '[dari form] dipisah' && !row[13], JSON.stringify(row));
  assert.ok(JSON.parse(row[6]).every(x => x.harga === 10000 && x.mitra === ''), 'harga Rp 10.000, mitra dipilih petugas');
  assert.ok(post({ aksi: 'pesanForm', p: isi }).ok);
  assert.strictEqual(post({ aksi: 'pesanForm', p: isi }).ok, false, 'pesanan ke-4 dari nomor yang sama ditolak');
  assert.strictEqual(post({ aksi: 'pesanForm', p: isi, web: 'bot' }).id, 'OK', 'bot (kotak jebakan) tidak menyimpan apa-apa');
  assert.strictEqual(post({ aksi: 'formInfo' }).ok, true);
  console.log('Uji form pesanan pembeli lulus');
}

// 31. Tugas karyawan: tambah, untuk siapa, centang, terbawa ke besok kalau belum beres, catatan untuk besok
{
  const { setNow: sn31 } = require('./gas-mock');
  sn31(new Date(2026, 11, 4, 8, 0));
  const O = post({ aksi: 'login', pin: '123456' }), R = post({ aksi: 'login', pin: '2222', perangkat: 'hprama1234' });
  assert.ok(post({ aksi: 'tugasSet', token: O.token, op: 'tambah', tugas: 'Belanja kresek 24', untuk: 'Semua' }).ok);
  assert.ok(post({ aksi: 'tugasSet', token: O.token, op: 'tambah', tugas: 'Khusus Ujang', untuk: 'Ujang' }).ok);
  assert.ok(post({ aksi: 'tugasSet', token: O.token, op: 'tambah', tugas: 'Lap etalase', ulang: 'Harian' }).ok);
  assert.ok(post({ aksi: 'tugasSet', token: R.token, op: 'tambah', tugas: 'Catatan untuk besok', mulai: '2026-12-05' }).ok, 'petugas boleh menambah');
  let T = post({ aksi: 'tugas', token: R.token });
  assert.deepStrictEqual(T.tugas.map(t => t.tugas).sort(), ['Belanja kresek 24', 'Lap etalase'], 'Rama: tanpa tugas orang lain & belum termasuk catatan besok');
  assert.ok(T.orang.includes('Rama') && !T.orang.includes('Aa (Owner)'));
  const kresek = T.tugas.find(t => t.tugas === 'Belanja kresek 24'), lap = T.tugas.find(t => t.tugas === 'Lap etalase');
  assert.ok(post({ aksi: 'tugasSet', token: R.token, op: 'centang', id: lap.id }).ok);
  T = post({ aksi: 'tugas', token: R.token });
  assert.ok(T.tugas.find(t => t.id === lap.id).beres && T.tugas.find(t => t.id === lap.id).beresOleh === 'Rama');
  // Besok: tugas sekali yang belum beres terbawa; harian muncul lagi belum beres; catatan besok muncul
  sn31(new Date(2026, 11, 5, 8, 0));
  T = post({ aksi: 'tugas', token: R.token });
  assert.ok(T.tugas.some(t => t.id === kresek.id && !t.beres && t.jatuh === '2026-12-04'), 'belum beres terbawa ke besok');
  assert.ok(T.tugas.some(t => t.id === lap.id && !t.beres), 'tugas harian muncul lagi');
  assert.ok(T.tugas.some(t => t.tugas === 'Catatan untuk besok'));
  assert.ok(post({ aksi: 'tugasSet', token: R.token, op: 'centang', id: kresek.id }).ok);
  sn31(new Date(2026, 11, 6, 8, 0));
  assert.ok(!post({ aksi: 'tugas', token: R.token }).tugas.some(t => t.id === kresek.id), 'sudah beres kemarin: hilang');
  assert.strictEqual(post({ aksi: 'tugasSet', token: R.token, op: 'hapus', id: lap.id }).ok, false, 'petugas tidak bisa hapus tugas owner');
  assert.ok(post({ aksi: 'tugasSet', token: O.token, op: 'hapus', id: lap.id }).ok);
  sn31(new Date(2026, 11, 4, 12, 0));
  console.log('Uji tugas karyawan lulus');
}

// 32. Masuk/sisa diubah lewat aplikasi: laporan mitra itu langsung memakai angka baru (simpanan dibuang)
{
  const { lap: l32, setNow: sn32 } = require('./gas-mock');
  sn32(new Date(2026, 11, 4, 12, 0));
  const O = post({ aksi: 'login', pin: '123456' });
  const a = post({ aksi: 'mitra', k: 'au9szb25' });   // tersimpan di simpanan
  const kam = l32.getSheetByName('Kamis (3 Des)'), lama = kam.cell(4, 6).v;
  const r = post({ aksi: 'simpan', token: O.token, ops: [{ id: 'x32', tanggal: '2026-12-03', row: 4, nama: 'Pa Yoga', jenis: 'kirim', nilai: 77 }] });
  assert.ok(r.ok && r.hasil[0].ok, JSON.stringify(r));
  require('./gas-mock').lupaMingguIni();   // tiruan: di Google, tanggal ubah file ikut berubah sehingga data minggu ini dibaca ulang
  const b = post({ aksi: 'mitra', k: 'au9szb25' });
  const kirim = m => m.minggu.flatMap(w => w.hari).filter(h => h.iso === '2026-12-03').flatMap(h => h.item).map(x => x.kirim)[0];
  assert.strictEqual(kirim(b), 77, 'laporan langsung memakai angka baru');
  post({ aksi: 'simpan', token: O.token, ops: [{ id: 'x32b', tanggal: '2026-12-03', row: 4, nama: 'Pa Yoga', jenis: 'kirim', nilai: lama === '' ? null : lama }] });
  console.log('Uji laporan mitra langsung terbarui lulus');
}

// 33. Packaging: barang baru dengan isi per dus & harga per dus (khusus owner)
{
  const O = post({ aksi: 'login', pin: '123456' }), R = post({ aksi: 'login', pin: '2222', perangkat: 'hprama1234' });
  assert.strictEqual(post({ aksi: 'kelolaPkg', token: R.token, rows: [['X', 1, 2, 0]] }).ok, false, 'petugas tidak bisa ubah harga packaging');
  assert.ok(post({ aksi: 'kelolaPkg', token: O.token, rows: [['Sumo Rectangle 650 ml', 25500, 27000, 5, 25, 20, 0]] }).ok);
  const b = post({ aksi: 'hari', token: O.token }).pkg.barang.find(x => x.nama === 'Sumo Rectangle 650 ml');
  assert.ok(b && b.harga === 27000 && b.modal === 25500 && b.isi === 25 && b.packDus === 20, JSON.stringify(b));
  console.log('Uji packaging per dus lulus');
}

// 34. Pesanan masuk ke setoran harian: mitra wajib dipilih saat konfirmasi; Siap -> Masuk mitra bertambah; Batal -> ditarik lagi
{
  const { lap: l34, setNow: sn34 } = require('./gas-mock');
  sn34(new Date(2026, 11, 4, 9, 0));
  const O = post({ aksi: 'login', pin: '123456' }), jm = l34.getSheetByName('Jumat (4 Des)');
  const tanpa = post({ aksi: 'pesananSet', token: O.token, op: 'simpan', p: { nama: 'Bu Sari', tgl: '2026-12-04', items: [{ produk: 'Nasi bakar', mitra: '', qty: 5, harga: 10000, setor: 0 }] } });
  assert.strictEqual(post({ aksi: 'pesananSet', token: O.token, op: 'status', id: tanpa.id, status: 'Dikonfirmasi' }).ok, false, 'tanpa mitra tidak bisa dikonfirmasi');
  const sv = post({ aksi: 'pesananSet', token: O.token, op: 'simpan', p: { nama: 'Bu Sari', tgl: '2026-12-04', items: [{ produk: 'Nasi bakar', mitra: 'Pa Yoga', mitraNama: 'Pa Yoga', qty: 5, harga: 10000, setor: 9000 }] } });
  const lama = Number(jm.cell(4, 6).v) || 0;
  assert.ok(post({ aksi: 'pesananSet', token: O.token, op: 'status', id: sv.id, status: 'Dikonfirmasi' }).ok);
  assert.strictEqual(Number(jm.cell(4, 6).v) || 0, lama, 'konfirmasi belum mengubah Masuk');
  const r = post({ aksi: 'pesananSet', token: O.token, op: 'status', id: sv.id, status: 'Siap' });
  assert.ok(r.ok, r.pesan);
  assert.strictEqual(jm.cell(4, 6).v, lama + 5, 'Masuk Pa Yoga bertambah 5');
  const o = post({ aksi: 'pesanan', token: O.token }).pesanan.find(x => x.id === sv.id);
  assert.ok(o.masuk && o.masuk[0].qty === 5 && o.masuk[0].nama === 'Pa Yoga', JSON.stringify(o.masuk));
  assert.ok(post({ aksi: 'pesananSet', token: O.token, op: 'status', id: sv.id, status: 'Diambil' }).ok);
  assert.strictEqual(jm.cell(4, 6).v, lama + 5, 'Diambil tidak menambah dua kali');
  assert.ok(post({ aksi: 'pesananSet', token: O.token, op: 'status', id: sv.id, status: 'Batal' }).ok);
  assert.strictEqual(jm.cell(4, 6).v, lama, 'batal: Masuk ditarik lagi');
  sn34(new Date(2026, 11, 4, 12, 0));
  console.log('Uji pesanan masuk setoran harian lulus');
}

// 35. File minggu baru: harga terkunci yang ikut tersalin dari minggu lalu dikembalikan ke rumus, sekali saja per file
{
  const { ctx: c35, lap: l35, setNow: sn35 } = require('./gas-mock');
  sn35(new Date(2026, 11, 4, 12, 0));
  const props = c35.PropertiesService.getScriptProperties(); props.deleteProperty('pulih:LAP');
  const sab = l35.getSheetByName('Sabtu (28 Nov)');
  [3, 4, 5].forEach(c => { sab.cell(4, c).f = '=RUMUS' + c; });          // baris normal: rumus
  sab.cell(5, 3).f = null; sab.cell(5, 3).v = 'Small'; sab.cell(5, 4).f = null; sab.cell(5, 4).v = 4000; sab.cell(5, 5).f = '=RUMUS5';
  const O = post({ aksi: 'login', pin: '123456' });
  post({ aksi: 'hari', token: O.token });
  assert.strictEqual(sab.cell(5, 3).f, '=RUMUS3', 'ukuran terkunci dikembalikan ke rumus');
  assert.strictEqual(sab.cell(5, 4).f, '=RUMUS4', 'harga terkunci dikembalikan ke rumus');
  sab.cell(5, 4).f = null; sab.cell(5, 4).v = 4000;                      // kunci sah di tengah minggu (sesudah pemulihan)
  post({ aksi: 'hari', token: O.token });
  assert.strictEqual(sab.cell(5, 4).f, null, 'tidak dipulihkan dua kali (kunci sah tetap)');
  [3, 4, 5].forEach(c => { sab.cell(4, c).f = null; sab.cell(5, c).f = null; });
  console.log('Uji pulihkan harga minggu baru lulus');
}

// 36. Packaging ke pembeli luar: harus lunas, kurangi stok, tidak masuk tas/jatah lapak; dompet packaging terpisah
{
  const { ctx: c36, lap: l36, setNow: sn36, lupaLaporan: lL36, lupaMingguIni: lM36 } = require("./gas-mock"); const ll36 = () => { lL36(); lM36(); };
  sn36(new Date(2026, 11, 4, 12, 0)); c36.DOMPET_MULAI = '2026-12-04';
  const P = post({ aksi: 'login', pin: '2222' }), O = post({ aksi: 'login', pin: '123456' });
  const sp = l36.getSheetByName('Stok Packaging');
  assert.strictEqual(post({ aksi: 'simpan', token: P.token, ops: [{ id: 'L0', jenis: 'pkgLuar', barang: 'Sumo Thinwall 500 ml', pack: 2, lewat: 'Utang' }] }).hasil[0].ok, false, 'harus lunas: cara bayar lain ditolak');
  const r = post({ aksi: 'simpan', token: P.token, ops: [
    { id: 'L1', jenis: 'pkgLuar', pembeli: 'Warung  Bu Enok', barang: 'Sumo Thinwall 500 ml', pack: 2, lewat: 'Cash' },
    { id: 'L2', jenis: 'pkgLuar', pembeli: '', barang: 'Freshware Thinwall 500 ml', pack: 20, lewat: 'Transfer' }] });
  assert.ok(r.hasil.every(h => h.ok), JSON.stringify(r));
  const baris = sp.getRange(25, 1, 200, 9).getValues().filter(x => String(x[1]).startsWith('Luar: '));
  assert.deepStrictEqual(baris.map(x => [x[1], x[3], x[7]]), [['Luar: Warung Bu Enok', 2, 'Luar Cash'], ['Luar: Umum', 20, 'Luar Transfer']]);
  const hi = post({ aksi: 'hari', token: P.token }).pkg.hariIni.filter(e => e.nama.startsWith('Luar: '));
  assert.deepStrictEqual(hi.map(e => e.cara), ['luarCash', 'luarBank'], 'tampil di packaging hari ini');
  // Belanja stok dari dompet packaging + pindah jatah dari tas ke dompet
  assert.ok(post({ aksi: 'keluarSet', token: P.token, ket: 'Beli bowl', jumlah: 10000, dari: 'Dompet packaging' }).ok);
  assert.ok(post({ aksi: 'kelolaKasOwner', token: O.token, jenis: 'Ambil jatah packaging', jumlah: 30000 }).ok);
  ll36();
  const L = post({ aksi: 'kelolaLaporan', token: O.token }), d = L.hari['2026-12-04'];
  const hg = {}; post({ aksi: 'hari', token: P.token }).pkg.barang.forEach(x => { hg[x.nama] = x.harga; });
  const cashL = 2 * hg['Sumo Thinwall 500 ml'], bankL = 20 * hg['Freshware Thinwall 500 ml'];
  assert.strictEqual(d.pkgLuar, cashL + bankL, 'penjualan luar');
  assert.strictEqual(d.pkgLuarCash, cashL); assert.strictEqual(d.pkgLuarBank, bankL);
  assert.ok(d.pkgJual >= d.pkgLuar, 'pembeli luar ikut penjualan packaging');
  assert.ok(d.pkgCash <= d.pkgJual - d.pkgLuar, 'cash luar tidak masuk tas');
  assert.strictEqual(d.keluarDompet, 10000); assert.strictEqual(d.keluarLaci, (d.keluarItem || []).filter(x => x[2] === 'Laci kasir').reduce((a, x) => a + x[1], 0), 'dompet bukan laci');
  assert.strictEqual(L.dompet.isi, cashL + 30000 - 10000, 'dompet = luar cash + pindah dari tas − belanja: ' + JSON.stringify(L.dompet));
  // Hitung fisik dompet jadi titik awal baru
  assert.ok(post({ aksi: 'kelolaKasOwner', token: O.token, jenis: 'Hitung dompet packaging', jumlah: 65000 }).ok);
  ll36();
  assert.strictEqual(post({ aksi: 'kelolaLaporan', token: O.token }).dompet.isi, 65000, 'hitungan fisik dompet');
  // Batal penjualan luar lewat id
  assert.ok(post({ aksi: 'simpan', token: P.token, ops: [{ id: 'L3', jenis: 'hapusPackaging', ref: 'L2' }] }).hasil[0].ok);
  assert.strictEqual(sp.getRange(25, 1, 200, 9).getValues().filter(x => String(x[1]).startsWith('Luar: ')).length, 1, 'penjualan luar bisa dibatalkan');
  console.log('Uji packaging pembeli luar lulus');
}

// 37. Pesanan dikirim: ongkir masuk total, dicatat keluar dari laci sekali saat Terkirim, bukan biaya operasional
{
  const { portal: l37, setNow: sn37, lupaLaporan: lL37, lupaMingguIni: lM37 } = require('./gas-mock');
  sn37(new Date(2026, 11, 4, 12, 0));
  const O = post({ aksi: 'login', pin: '123456' }), it = [{ produk: 'Nasi bakar', mitra: 'Pa Yoga', mitraNama: 'Pa Yoga', qty: 3, harga: 10000, setor: 9000 }];
  assert.strictEqual(post({ aksi: 'pesananSet', token: O.token, op: 'simpan', p: { nama: 'Bu Lia', tgl: '2026-12-04', items: it, kirim: { alamat: 'x', ongkir: 2000000 } } }).ok, false, 'ongkir kebesaran ditolak');
  const k = post({ aksi: 'pesananSet', token: O.token, op: 'simpan', p: { nama: 'Bu Lia', tgl: '2026-12-04', items: it, kirim: { alamat: ' Jl. Cijerah 12 ', lewat: 'GoSend', ongkir: 0 } } });
  assert.ok(k.ok, k.pesan);
  let o = post({ aksi: 'pesanan', token: O.token }).pesanan.find(x => x.id === k.id);
  assert.deepStrictEqual([o.total, o.kirim.alamat, o.kirim.lewat], [30000, 'Jl. Cijerah 12', 'GoSend'], 'ongkir belum tahu: total jajanan saja');
  assert.ok(post({ aksi: 'pesananSet', token: O.token, op: 'simpan', p: { id: k.id, nama: 'Bu Lia', tgl: '2026-12-04', items: it, kirim: { alamat: 'Jl. Cijerah 12', lewat: 'Kurir aneh', ongkir: 18000 } } }).ok);
  o = post({ aksi: 'pesanan', token: O.token }).pesanan.find(x => x.id === k.id);
  assert.deepStrictEqual([o.total, o.kirim.ongkir, o.kirim.lewat], [48000, 18000, 'GoSend'], 'ongkir diisi lewat Ubah, masuk total');
  const peng = () => l37.getSheetByName('Pengeluaran').getDataRange().getValues().filter(r => String(r[1]).includes(k.id));
  assert.ok(post({ aksi: 'pesananSet', token: O.token, op: 'status', id: k.id, status: 'Dikonfirmasi' }).ok);
  assert.ok(post({ aksi: 'pesananSet', token: O.token, op: 'status', id: k.id, status: 'Diambil', bayar: 48000, lewat: 'Cash' }).ok);
  assert.ok(post({ aksi: 'pesananSet', token: O.token, op: 'status', id: k.id, status: 'Diambil' }).ok);
  assert.deepStrictEqual(peng().map(r => [r[2], r[3]]), [[18000, 'Laci kasir']], 'ongkir keluar dari laci sekali saja');
  lL37(); lM37();
  const d = post({ aksi: 'kelolaLaporan', token: O.token }).hari['2026-12-04'];
  assert.strictEqual(d.ongkir, 18000, 'laporan tahu ongkir, supaya tidak dihitung operasional');
  const tanpa = post({ aksi: 'pesananSet', token: O.token, op: 'simpan', p: { nama: 'Bu Ani', tgl: '2026-12-04', items: it, kirim: { alamat: '  ', ongkir: 5000 } } });
  assert.strictEqual(post({ aksi: 'pesanan', token: O.token }).pesanan.find(x => x.id === tanpa.id).kirim, null, 'tanpa alamat = diambil di lapak');
  console.log('Uji pesanan dikirim + ongkir lulus');
}

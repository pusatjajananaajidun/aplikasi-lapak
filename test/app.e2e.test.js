// Uji ujung-ke-ujung: aplikasi web di browser HP tiruan <-> Code.gs di atas spreadsheet tiruan.
// Jalankan: node test/app.e2e.test.js  (butuh Playwright + Chromium)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const { lap, post, portal } = require('./gas-mock');
const ROOT = path.join(__dirname, '..');
let apiMati = false;

const srv = http.createServer((req, res) => {
  if (req.url === '/api') {
    let body = ''; req.on('data', c => body += c);
    req.on('end', () => {
      if (apiMati) { res.destroy(); return; }
      const out = post(JSON.parse(body));
      res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(out));
    });
    return;
  }
  if (req.url.split('?')[0] === '/config.js') { res.setHeader('Content-Type', 'text/javascript'); res.end('window.API_URL="/api";'); return; }
  const f = path.join(ROOT, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.statusCode = 404; res.end(); return; }
  const ext = path.extname(f);
  res.setHeader('Content-Type', { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }[ext] || 'application/octet-stream');
  res.end(fs.readFileSync(f));
});

(async () => {
  // Menu selain Pagi/Sisa/Rekap/Kas ada di lembar "Lainnya"
  const buka = async (p, id) => { if (!['#t-pagi', '#t-sisa', '#t-rekap', '#t-kas'].includes(id)) await p.click('#t-lain'); await p.click(id); };
  await new Promise(r => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const b = await chromium.launch();
  const ctxB = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const p = await ctxB.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(url);
  const jum = lap.getSheetByName('Jumat (4 Des)');
  jum.cell(4, 6).v = ''; jum.cell(4, 7).v = ''; jum.cell(4, 14).v = '';

  // Masuk pakai PIN Rama
  for (const k of '2222') await p.click(`[data-k="${k}"]`);
  await p.click('[data-k="OK"]');
  await p.waitForSelector('text=Halo, Rama');
  await p.waitForSelector('#list .m');

  // Setoran pagi: ketik kirim 40 untuk Pa Yoga
  const kirim = p.locator('#list .m').filter({ hasText: 'Pa Yoga' }).locator('input');
  await kirim.fill('40'); await kirim.press('Enter');
  await p.waitForFunction(() => window.__lapak.S.antre.length === 0, null, { timeout: 5000 });
  assert.strictEqual(jum.cell(4, 6).v, 40, 'kirim tertulis ke sheet');

  // Sisa & bayar: sisa 6 -> laku 34 x 9.000 = 306.000; kresek (180+34) x 85 = 18.190 -> 18.000; bayar 288.000
  await p.click('#t-sisa');
  const baris = () => p.locator('#list .m').filter({ hasText: 'Pa Yoga' });
  const sisa = baris().locator('input'); await sisa.fill('6'); await sisa.press('Enter');
  await p.waitForFunction(() => window.__lapak.S.antre.length === 0 && !window.__lapak.S.muat, null, { timeout: 5000 });
  const teks = await baris().innerText();
  assert.ok(teks.includes('Rp 306.000'), teks);
  assert.ok(teks.includes('− Rp 18.000'), teks);
  assert.ok(teks.toLowerCase().includes('sudah dibayar rp 288.000'), teks);
  assert.strictEqual(jum.cell(4, 18).v, 18000, 'kresek tertulis di kolom R');

  // Sinyal putus: bayar tetap tercatat di HP, terkirim setelah sinyal kembali
  apiMati = true;
  await baris().locator('.pay').click();
  await p.waitForTimeout(1500);
  assert.strictEqual(await p.evaluate(() => window.__lapak.S.antre.length), 1, 'masuk antrean');
  assert.ok((await p.innerText('.sync')).includes('1 data belum terkirim'));
  assert.notStrictEqual(jum.cell(4, 14).v, 'Lunas Cash');
  apiMati = false;
  await p.click('#muat');
  await p.waitForFunction(() => window.__lapak.S.antre.length === 0, null, { timeout: 5000 });
  assert.strictEqual(jum.cell(4, 14).v, 'Lunas Cash', 'bayar terkirim setelah sinyal kembali');

  // Mitra transfer tidak punya tombol bayar
  const tr = await p.locator('#list .m').filter({ hasText: 'Teh Dini' }).count();
  if (tr) assert.strictEqual(await p.locator('#list .m').filter({ hasText: 'Teh Dini' }).locator('.pay').count(), 0);

  // Packaging: Pa Yoga ambil 3 pack Sumo 500, potong setoran besok
  await buka(p, '#t-pkg');
  await p.fill('#pk-q', 'yog');
  await p.click('[data-pm="4"]');
  assert.ok((await p.innerText('#pkg')).includes('Ganti'), 'mitra terpilih lewat pencarian');
  await p.click('[data-b="Sumo Thinwall 500 ml"]');
  const jp = p.locator('#pkg .m').first().locator('input'); await jp.fill('3'); await jp.press('Enter');
  assert.ok((await p.innerText('#pkg')).includes('Rp 75.000'), 'total 3 x 25.000');
  assert.ok((await p.innerText('#pkg')).includes('Perlu restock'), 'peringatan restock');
  // Barang kedua sekaligus: Freshware 1 pack -> total 100.000, dua catatan
  await p.click('[data-b="Freshware Thinwall 500 ml"]');
  assert.ok((await p.innerText('#pkg')).includes('Rp 100.000'), 'total 2 barang');
  await p.click('#pk-simpan');
  await p.waitForTimeout(800); // tombol tampil "✓ Tersimpan" dulu sebelum menyimpan
  await p.waitForFunction(() => window.__lapak.S.antre.length === 0, null, { timeout: 5000 });
  const sp = lap.getSheetByName('Stok Packaging');
  const brsPkg = [25, 26, 27, 28, 29, 30].find(r => sp.cell(r, 2).v === 'Pa Yoga' && sp.cell(r, 4).v === 3);
  assert.ok(brsPkg, 'packaging tertulis di Tabel 2');
  assert.strictEqual(sp.cell(brsPkg, 8).v, 'Potong Hari Ini', 'pilihan awal: potong setoran hari ini');
  assert.ok([25, 26, 27, 28, 29, 30].some(r => sp.cell(r, 2).v === 'Pa Yoga' && sp.cell(r, 3).v === 'Freshware Thinwall 500 ml' && sp.cell(r, 4).v === 1), 'barang kedua ikut tersimpan');
  // Pembeli luar: Warung Bu Enok beli 2 pack Sumo, cash (dompet packaging), nota siap disalin; tidak ganggu mitra
  await p.click('[data-pmode="luar"]');
  await p.fill('#pl-nama', 'Warung Bu Enok');
  await p.click('[data-lb="Sumo Thinwall 500 ml"]');
  const jl = p.locator('[data-lit="Sumo Thinwall 500 ml"] input'); await jl.fill('2'); await jl.press('Enter');
  assert.ok((await p.innerText('#pkg')).includes('Rp 50.000') && (await p.innerText('#pkg')).includes('dompet packaging'), 'total luar + catatan dompet');
  await p.click('#pl-simpan');
  await p.waitForSelector('#pl-salin');
  assert.ok((await p.innerText('#pkg')).includes('LUNAS (Cash)'), 'nota pembeli luar');
  await p.waitForFunction(() => window.__lapak.S.antre.length === 0, null, { timeout: 5000 });
  assert.ok([25, 26, 27, 28, 29, 30, 31].some(r => sp.cell(r, 2).v === 'Luar: Warung Bu Enok' && sp.cell(r, 4).v === 2 && sp.cell(r, 8).v === 'Luar Cash'), 'penjualan luar tertulis di Tabel 2');
  assert.strictEqual(await p.evaluate(() => document.documentElement.scrollWidth), 390, 'packaging luar pas di layar HP');
  await p.click('[data-pmode="mitra"]');
  // Packaging pagi langsung mengurangi bayar sore: 306.000 - 18.000 kresek - 100.000 = 188.000
  await p.click('#t-sisa');
  const tYoga = (await baris().innerText()).toLowerCase();
  assert.ok(tYoga.includes('packaging diambil pagi') && tYoga.includes('rp 188.000'), tYoga);
  await buka(p, '#t-pkg');
  // Rama boleh input stok masuk
  await p.selectOption('#st-barang', 'Freshware Thinwall 500 ml');
  const sm = p.locator('#st-step input'); await sm.fill('10'); await sm.press('Enter');
  const awal = sp.cell(3, 3).v;
  await p.click('#st-simpan');
  await p.waitForFunction(() => window.__lapak.S.antre.length === 0, null, { timeout: 5000 });
  assert.strictEqual(sp.cell(3, 3).v, awal + 10, 'stok masuk tertulis');
  // Hitung stok fisik: Sumo 500 sisa 16
  await p.fill('[data-op="Sumo Thinwall 500 ml"]', '16');
  await p.click('#op-simpan');
  await p.waitForFunction(() => window.__lapak.S.antre.length === 0, null, { timeout: 5000 });
  assert.strictEqual(sp.cell(5, 3).v, 16 + (Number(sp.cell(5, 7).v) || 0), 'stok awal disesuaikan dari hitungan fisik');
  await p.screenshot({ path: path.join(__dirname, 'layar-packaging.png'), fullPage: true });

  // Katalog produk: petugas cari "katsu", buka mitranya, tambah produk dengan peringatan mirip
  await buka(p, '#t-produk');
  await p.waitForSelector('#pr-q', { timeout: 5000 });
  await p.fill('#pr-q', 'katsu');
  await p.waitForSelector('[data-pm="Ibu Risma"]');
  await p.click('[data-pm="Ibu Risma"]');
  await p.click('#pr-baru');
  await p.fill('#pf-nama', 'Katsu pedas');
  assert.ok((await p.innerText('#pf-cek')).includes('Mirip'), 'peringatan produk mirip');
  assert.ok(await p.locator('#pf-harga').isHidden(), 'harga ikut golongan baris laporan (satu baris)');
  await p.selectOption('#pf-gol', ''); // harga lain
  await p.fill('#pf-harga', '12000'); await p.selectOption('#pf-st', 'Kadang-kadang');
  await p.click('#pf-simpan');
  await p.waitForSelector('text=Katsu pedas', { timeout: 5000 });
  const prSh = portal.getSheetByName('Produk').getDataRange().getValues();
  assert.ok(prSh.some(r => r[0] === 'Ibu Risma' && r[1] === 'Katsu pedas' && r[2] === 'Kadang-kadang' && r[3] === 12000 && r[5] === 'Rama'), 'produk baru tersimpan');
  await p.screenshot({ path: path.join(__dirname, 'layar-produk.png'), fullPage: true });

  // Kas: Rama isi batch 1, batch 2 + QRIS, dan pengeluaran plastik dari laci
  await p.click('#t-kas');
  await p.waitForSelector('#ks-c1', { timeout: 5000 });
  await p.fill('#ks-m', '200000'); await p.click('#ks-bm');
  await p.waitForSelector('#ks-m[value="200.000"]', { timeout: 5000 });
  await p.fill('#ks-c1', '500000'); await p.click('#ks-b1');
  await p.waitForSelector('#ks-c1[value="500.000"]', { timeout: 5000 });
  await p.fill('#ks-c2', '300000'); await p.fill('#ks-q', '120000'); await p.click('#ks-b2');
  await p.waitForSelector('#ks-q[value="120.000"]', { timeout: 5000 });
  await p.fill('#ks-ket', 'Plastik 2 pak'); await p.fill('#ks-j', '24000'); await p.click('#ks-k');
  await p.waitForSelector('text=Plastik 2 pak', { timeout: 5000 });
  await p.fill('#ks-tas', '483000'); await p.click('#ks-bt');
  await p.waitForSelector('#ks-tas[value="483.000"]', { timeout: 5000 });
  // Cek kas untuk petugas: tanpa omset/untung, ada isi tas dan uang kas bebas
  await p.click('#ks-cek');
  await p.waitForSelector('text=Uang kas bebas', { timeout: 8000 });
  const cek = await p.innerText('#kas');
  assert.ok(/Penjualan hari ini/.test(cek) && /Isi tas/.test(cek) && !/margin|Omset/i.test(cek), cek);
  await p.locator('#kas .m').last().screenshot({ path: path.join(__dirname, 'layar-cek-kas.png') });
  const kasRow = portal.getSheetByName('Kas Harian').getDataRange().getValues().slice(1).find(r => r[1] === 500000);
  assert.ok(kasRow && kasRow[2] === 300000 && kasRow[3] === 120000 && kasRow[4] === 'Rama' && kasRow[6] === 200000 && kasRow[7] === 483000, 'kas tersimpan: ' + JSON.stringify(kasRow));
  assert.ok(!(await p.innerText('#kas')).includes('Omset'), 'petugas tidak lihat omset');
  assert.strictEqual(await p.evaluate(() => document.documentElement.scrollWidth), 390, 'tab Kas pas di layar HP');
  await p.waitForTimeout(800);
  assert.strictEqual(await p.locator('#t-lap').count(), 0, 'petugas tidak punya tab Laporan');
  await p.screenshot({ path: path.join(__dirname, 'layar-kas.png'), fullPage: true });

  // Pesanan: Rama catat pesanan Bu Ani (risol dari katalog), DP tidak otomatis, diisi bebas 75rb, nota langsung muncul
  await buka(p, '#t-psn');
  await p.waitForSelector('#ps-baru', { timeout: 5000 });
  await p.click('#ps-baru');
  await p.fill('#pf2-nm', 'Bu Ani'); await p.fill('#pf2-wa', '0813 2244 5566');
  // Mitra tanpa produk di katalog (nama laporan tanpa "(produk)", seperti Teh Eris) tetap bisa dipilih
  await p.fill('#pf2-cari', 'yoga');
  await p.waitForSelector('[data-am]', { timeout: 5000 });
  await p.click('[data-am]');
  assert.ok((await p.innerText('.ps-it')).includes('Pa Yoga'), 'mitra tanpa katalog bisa dipilih di pesanan');
  await p.click('[data-ix="0"]');
  await p.fill('#pf2-cari', 'katsu');
  await p.waitForSelector('[data-ad="0"]', { timeout: 5000 });
  await p.click('[data-ad="0"]');
  // Yang dipilih mitranya; nama produk diisi sendiri (bukan nama kategori)
  const ip = p.locator('[data-ip="0"]');
  if (!(await ip.inputValue())) { await ip.fill('Sandwich katsu'); await ip.dispatchEvent('change'); }
  await p.fill('[data-iq="0"]', '20'); await p.locator('[data-iq="0"]').dispatchEvent('change');
  await p.fill('[data-ih="0"]', '10000'); await p.locator('[data-ih="0"]').dispatchEvent('change');
  // Di atas jam 10.00 minimal 20 pcs: peringatan muncul kalau kurang, tidak ada pilihan Dikirim lagi
  assert.strictEqual(await p.locator('[data-kr="k"]').count(), 0, 'pesanan baru tidak ada pilihan Dikirim');
  await p.fill('[data-iq="0"]', '12'); await p.locator('[data-iq="0"]').dispatchEvent('change');
  await p.fill('#pf2-jm', '11:00'); await p.locator('#pf2-jm').dispatchEvent('change');
  assert.ok((await p.innerText('.m')).includes('minimal 20 pcs'), 'peringatan minimal 20 pcs muncul');
  await p.fill('[data-iq="0"]', '20'); await p.locator('[data-iq="0"]').dispatchEvent('change');
  assert.ok(!(await p.innerText('.m')).includes('minimal 20 pcs'), 'cukup 20 pcs: tanpa peringatan');
  await p.fill('#pf2-jm', ''); await p.locator('#pf2-jm').dispatchEvent('change');
  assert.strictEqual(await p.inputValue('#pf2-dp'), '', 'DP kosong kalau belum diisi');
  await p.fill('#pf2-dp', '75000'); await p.locator('#pf2-dp').dispatchEvent('change');
  await p.click('#pf2-simpan');
  await p.waitForSelector('#nota-img img', { timeout: 8000 });
  assert.ok(await p.locator('#nota a.wa-btn').getAttribute('href').then(h => decodeURIComponent(h).includes('Sisa Rp') && decodeURIComponent(h).includes('Sudah dibayar Rp')), 'pesan WA berisi DP dan sisa');
  await p.locator('#nota').screenshot({ path: path.join(__dirname, 'layar-nota.png') });
  await p.click('#nota button.btn-s[data-tutup]');
  await p.waitForSelector('.ps-card', { timeout: 5000 });
  // Konfirmasi + minta DP: jumlah bebas, pesan siap disalin
  await p.click('[data-kf]');
  await p.fill('#kf-dp', '60000'); await p.locator('#kf-dp').dispatchEvent('change');
  const konf = decodeURIComponent(await p.getAttribute('#kf-salin', 'data-t'));
  assert.ok(konf.includes('Halo Bu Ani,') && konf.includes('DP dulu *Rp 60.000*') && konf.includes('Sisanya Rp 65.000') && konf.includes('Sudah dibayar Rp 75.000'), konf);
  await p.locator('.ps-card').first().screenshot({ path: path.join(__dirname, 'layar-konfirmasi.png') });
  await p.click('#kf-tutup');
  // Pesan ke mitra: tombol salin (tanpa perlu no WA), menyebut hari ini/besok
  const salinM = p.locator('.ps-card').first().locator('[data-cm][data-ke]:not([data-ke="pemesan"])').first();
  const tm = decodeURIComponent(await salinM.getAttribute('data-cm'));
  assert.ok(/^Halo .+, punten/.test(tm) && /(Hari ini|Besok|Tanggal .+) ada pesanan ya/.test(tm) && tm.includes('× 20'), tm);
  assert.ok(await p.locator('.ps-card').first().locator('[data-ke="pemesan"]').count() === 1, 'tombol salin pesan pemesan');
  const psSh = portal.getSheetByName('Pesanan').getDataRange().getValues().find(r => r[2] === 'Bu Ani');
  assert.ok(psSh && psSh[7] === 200000 && psSh[8] === 'Baru', 'pesanan tersimpan: ' + JSON.stringify(psSh));
  assert.ok(portal.getSheetByName('Bayar Pesanan').getDataRange().getValues().some(r => r[2] === 75000 && r[4] === 'DP'), 'DP tercatat');
  // Lanjut status sampai Diambil dengan pelunasan
  for (let i = 0; i < 2; i++) { await p.click('[data-nx]'); await p.waitForFunction(() => !document.querySelector('#psn .skel') , null, { timeout: 5000 }); await p.waitForTimeout(300); }
  await p.click('[data-pf2="a"]'); await p.waitForSelector('[data-nx]'); await p.click('[data-nx]');
  await p.waitForSelector('[data-lok]'); await p.click('[data-lok]');
  await p.waitForTimeout(600);
  const st = portal.getSheetByName('Pesanan').getDataRange().getValues().find(r => r[2] === 'Bu Ani')[8];
  assert.strictEqual(st, 'Diambil', 'status sampai Diambil');
  assert.ok(portal.getSheetByName('Bayar Pesanan').getDataRange().getValues().some(r => r[2] === 125000 && r[4] === 'Pelunasan'), 'pelunasan tercatat');
  await p.click('[data-pf2="s"]'); await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(__dirname, 'layar-pesanan.png'), fullPage: true });
  // Pembayaran salah catat bisa dihapus (mis. DP otomatis padahal langsung lunas)
  p.once('dialog', d => d.accept());
  await p.locator('.ps-card').first().locator('[data-hb]').last().click();
  await p.waitForFunction(() => document.querySelectorAll('.ps-card [data-hb]').length === 1, null, { timeout: 8000 });
  assert.ok(!portal.getSheetByName('Bayar Pesanan').getDataRange().getValues().some(r => r[2] === 125000), 'pembayaran terhapus');
  // Stok kresek di tab Pack
  await buka(p, '#t-pkg');
  await p.waitForSelector('.kr-row', { timeout: 5000 });
  await p.fill('[data-kh="18"]', '7,5'); await p.click('#kr-hitung');
  await p.waitForSelector('text=7,5 pak', { timeout: 5000 });

  // Menu Kelola: petugas tidak melihatnya
  assert.strictEqual(await p.locator('#t-kelola').count(), 1, 'petugas juga punya tab Kelola');
  assert.strictEqual(await p.locator('#t-absen').count(), 1, 'petugas juga punya tab Absen');
  // Owner: buka Kelola, tambah mitra baru
  await p.click('#keluar').catch(() => {});
  await p.evaluate(() => { localStorage.clear(); });
  jum.cell(6, 13).v = 850000; jum.cell(6, 14).v = 'Siap Transfer'; jum.cell(151, 3).v = '';
  await p.goto(url);
  for (const k of '123456') await p.click(`[data-k="${k}"]`);
  await p.click('[data-k="OK"]');
  await p.waitForSelector('#t-kelola', { state: 'attached' });
  // Daftar transfer: owner centang Teh Dini -> Lunas Transfer + C151
  await p.click('#t-sisa');
  await p.waitForSelector('#tf-drop');
  assert.ok((await p.innerText('#tf')).includes('Teh Dini (Bolen)'), await p.innerText('#tf'));
  assert.ok((await p.innerText('#tf')).includes('Rp 850.000'));
  await p.check('[data-tf="0"]');
  await p.waitForFunction(() => window.__lapak.S.antre.length === 0, null, { timeout: 5000 });
  assert.strictEqual(jum.cell(6, 14).v, 'Lunas Transfer', 'transfer dicentang tertulis');
  assert.strictEqual(jum.cell(151, 3).v, 'Sudah Ditransfer', 'C151 otomatis');
  assert.ok((await p.innerText('#tf')).includes('1 dari 1 sudah'));
  await p.screenshot({ path: path.join(__dirname, 'layar-transfer.png'), fullPage: true });
  await buka(p, '#t-kelola');
  await p.waitForSelector('#k-baru');
  await p.click('#k-baru');
  await p.selectOption('#k-sp', 'Teh'); await p.fill('#k-pg', 'Sari'); await p.fill('#k-pr', 'Lumpia');
  assert.strictEqual(await p.innerText('#k-nm'), 'Teh Sari (Lumpia)');
  await p.click('#k-simpan');
  assert.ok(lap.getSheetByName('Master Supplier').getDataRange().getValues().every(r => r[1] !== 'Teh Sari (Lumpia)'), 'tanpa centang sepakat tidak tersimpan');
  await p.check('#k-sepakat'); await p.click('#k-simpan');
  await p.waitForSelector('#k-salin', { timeout: 5000 });
  assert.ok(lap.getSheetByName('Master Supplier').getDataRange().getValues().some(r => r[1] === 'Teh Sari (Lumpia)'), 'mitra baru masuk Master Supplier');
  // Halaman mitra per orang: golongan + tambah produk
  await p.waitForSelector('text=Golongan harga di laporan harian', { timeout: 5000 });
  await p.click('[data-kp]'); await p.fill('#k-pn', 'Lumpia sayur'); await p.click('#k-pok');
  await p.waitForSelector('text=Lumpia sayur', { timeout: 5000 });
  assert.ok(portal.getSheetByName('Produk').getDataRange().getValues().some(r => r[0] === 'Teh Sari' && r[1] === 'Lumpia sayur' && r[7] === 'Teh Sari (Lumpia)'), 'produk tersimpan dengan golongan');
  await p.screenshot({ path: path.join(__dirname, 'layar-kelola.png'), fullPage: true });

  // Satu mitra dua produk beda harga: ada kotak total gabungan, sekali pencet bayar dua-duanya
  const ms = lap.getSheetByName('Master Supplier');
  ms.cell(7, 2).v = 'Ibu Risma (Nasi)'; ms.cell(7, 6).v = 'CASH';
  [[5, 'Ibu Risma (Katsu)', 8500, 10], [7, 'Ibu Risma (Nasi)', 9000, 4]].forEach(([r, n, h, k]) => {
    jum.cell(r, 2).v = n; jum.cell(r, 4).v = h; jum.cell(r, 6).v = k; jum.cell(r, 7).v = 0; jum.cell(r, 8).v = k; jum.cell(r, 12).v = 0; jum.cell(r, 14).v = ''; });
  portal.getSheetByName('Mitra').appendRow(['Ibu Risma (Nasi)', 'dk7yf6cp']);
  await p.click('#t-sisa'); await p.click('#muat');
  await p.waitForSelector('.m.grup', { timeout: 5000 });
  const grup = await p.innerText('.m.grup');
  assert.ok(grup.includes('Ibu Risma (Katsu)') && grup.includes('Ibu Risma (Nasi)'), grup);
  const angka = t => Number(t.replace(/[^\d]/g, ''));
  const brs = await p.locator('.m.grup .calc .r').allInnerTexts();
  assert.strictEqual(angka(brs[2].split('\t').pop()), angka(brs[0].split('\t').pop()) + angka(brs[1].split('\t').pop()), 'total = jumlah dua produk: ' + JSON.stringify(brs));
  await p.locator('.m.grup .pay').click();
  await p.waitForFunction(() => window.__lapak.S.antre.length === 0, null, { timeout: 5000 });
  assert.strictEqual(jum.cell(5, 14).v, 'Lunas Cash'); assert.strictEqual(jum.cell(7, 14).v, 'Lunas Cash', 'dua produk dibayar sekaligus');
  await p.screenshot({ path: path.join(__dirname, 'layar-grup.png'), fullPage: true });
  // Mitra transfer dua produk: satu baris di daftar transfer, jumlah digabung, sekali centang
  ms.cell(8, 2).v = 'Teh Dini (Bakso)'; ms.cell(8, 6).v = 'TRANSFER';
  jum.cell(8, 2).v = 'Teh Dini (Bakso)'; jum.cell(8, 4).v = 8000; jum.cell(8, 13).v = 150000; jum.cell(8, 14).v = 'Siap Transfer';
  jum.cell(6, 14).v = 'Siap Transfer'; jum.cell(6, 13).v = 850000; jum.cell(151, 3).v = '';
  portal.getSheetByName('Mitra').appendRow(['Teh Dini (Bakso)', 'urjpeuc6']);
  await p.click('#muat'); await p.waitForSelector('#tf-drop', { timeout: 5000 }); await p.waitForTimeout(300);
  const tfTeks = await p.innerText('#tf');
  assert.ok(tfTeks.includes('Bolen + Bakso') && tfTeks.includes('Rp 1.000.000') && tfTeks.includes('dari 1'), 'transfer digabung: ' + tfTeks);
  await p.check('[data-tf="0"]');
  await p.waitForFunction(() => window.__lapak.S.antre.length === 0, null, { timeout: 5000 });
  assert.strictEqual(jum.cell(6, 14).v, 'Lunas Transfer'); assert.strictEqual(jum.cell(8, 14).v, 'Lunas Transfer', 'dua produk sekali centang');

  // Absen: owner centang Teh Indah masuk tanggal 1 & 2, libur tanggal 3, lalu ambil gaji
  await buka(p, '#t-absen');
  await p.waitForSelector('[data-at="2026-12-01"]', { timeout: 5000 });
  const tunggu = () => p.waitForTimeout(400);
  await p.click('[data-at="2026-12-01"]'); await tunggu();
  await p.click('[data-at="2026-12-02"]'); await tunggu();
  await p.click('[data-at="2026-12-03"]'); await tunggu(); await p.click('[data-at="2026-12-03"]'); await tunggu();
  const absenSh = portal.getSheetByName('Absen').getDataRange().getValues().filter(r => r[1] === 'Teh Indah');
  assert.strictEqual(absenSh.filter(r => r[2] === 'Masuk').length, 2, JSON.stringify(absenSh));
  assert.strictEqual(absenSh.filter(r => r[2] === 'Libur').length, 1);
  assert.ok((await p.innerText('#absen')).includes('Rp 240.000'), 'gaji 2 hari x 120.000');
  assert.ok(await p.locator('[data-at="2026-12-05"]').isDisabled(), 'tanggal depan tidak bisa dipencet');
  await p.fill('#a-jml', '100000'); await p.click('#a-ambil');
  await p.waitForFunction(() => document.querySelector('#absen') && document.querySelector('#absen').innerText.includes('Rp 140.000'), null, { timeout: 5000 });
  await p.screenshot({ path: path.join(__dirname, 'layar-absen.png'), fullPage: true });

  // Laporan owner
  await buka(p, '#t-lap');
  await p.waitForSelector('.lp-hero', { timeout: 10000 });
  const lap1 = (await p.innerText('#lap')).toLowerCase();
  assert.ok(lap1.includes('omset') && lap1.includes('cek penjualan') && lap1.includes('isi tas') && lap1.includes('rincian laba usaha') && lap1.includes('usaha packaging') && lap1.includes('dompet packaging') && lap1.includes('laba bersih') && lap1.includes('pengeluaran operasional'), lap1);
  // Owner catat transfer ke lapak
  await p.click('[data-oj="Transfer ke lapak"]'); await p.fill('#lp-oj', '500000'); await p.click('#lp-ook');
  await p.waitForFunction(() => document.querySelector('#lap') && !document.querySelector('#lp-oj'), null, { timeout: 8000 });
  assert.ok(portal.getSheetByName('Kas Owner').getDataRange().getValues().some(r => r[1] === 'Transfer ke lapak' && r[2] === 500000), 'transfer owner tercatat');
  await p.waitForSelector('.lp-hero', { timeout: 10000 });
  await p.click('[data-lp="b"]');
  assert.ok((await p.innerText('#lap')).includes('Gaji'), 'gaji dikurangi di laporan bulanan');
  await p.click('[data-lp="h"]'); await p.waitForTimeout(800);
  await p.screenshot({ path: path.join(__dirname, 'layar-laporan.png'), fullPage: true });

  // Rekap: tabel semua mitra, filter belum isi sisa, pencet nama langsung ke tab yang benar
  jum.cell(4, 7).v = ''; // Pa Yoga: sisa belum diisi
  await p.click('#muat'); await p.waitForTimeout(500);
  await p.click('#t-rekap'); await p.waitForSelector('.rk-tab', { timeout: 5000 });
  await p.click('[data-rf="bad"]');
  const rk = await p.innerText('.rk-tab');
  assert.ok(rk.includes('Pa Yoga') && !rk.includes('Ibu Risma (Nasi)'), 'filter belum isi sisa: ' + rk);
  await p.screenshot({ path: path.join(__dirname, 'layar-rekap.png'), fullPage: true });
  // Sisa bisa diketik langsung di tabel Rekap
  await p.fill('[data-rs="Pa Yoga"]', '5'); await p.press('[data-rs="Pa Yoga"]', 'Enter');
  await p.waitForFunction(() => window.__lapak.S.antre.length === 0, null, { timeout: 5000 });
  assert.strictEqual(jum.cell(4, 7).v, 5, 'sisa dari Rekap tersimpan');
  jum.cell(4, 7).v = ''; await p.click('#muat'); await p.waitForTimeout(500); await p.click('[data-rf="bad"]');
  await p.click('[data-rn="Pa Yoga"]');
  assert.strictEqual(await p.inputValue('#q'), 'Pa Yoga', 'langsung ke Sisa dengan pencarian nama');
  await p.locator('#list .m').filter({ hasText: 'Pa Yoga' }).first().locator('.habis').click();
  await p.waitForFunction(() => window.__lapak.S.antre.length === 0, null, { timeout: 5000 });
  assert.strictEqual(jum.cell(4, 7).v, 0, 'tombol Habis menulis sisa 0');
  jum.cell(4, 7).v = 6;
  // Kurang bayar dilunasi cash: Ibu Risma laku 1 (Rp 8.500) tapi kresek seminggu lebih besar
  [[5, 1, 0]].forEach(([r, k, sisa]) => { jum.cell(r, 6).v = k; jum.cell(r, 7).v = sisa; jum.cell(r, 8).v = k - sisa; jum.cell(r, 14).v = ''; });
  await p.fill('#q', 'Katsu'); await p.click('#muat'); await p.waitForTimeout(800);
  const kartu = p.locator('#list .m').filter({ hasText: 'Ibu Risma (Katsu)' }).first();
  assert.ok((await kartu.innerText()).toLowerCase().includes('bayar kurangnya'), await kartu.innerText());
  await kartu.locator('.pay').click();
  await p.waitForFunction(() => window.__lapak.S.antre.length === 0, null, { timeout: 5000 });
  assert.strictEqual(jum.cell(5, 14).v, 'Lunas Cash', 'kekurangan dilunasi cash');
  await p.fill('#q', '');

  // Laporan mitra: tampilan per minggu seperti laporan mitra, masuk/sisa bisa langsung diubah
  await buka(p, '#t-ubah');
  await p.fill('#u-q', 'yoga'); await p.click('[data-un="Pa Yoga"]');
  await p.waitForSelector('.lp-sum', { timeout: 5000 });
  assert.strictEqual(await p.locator('.lp-r:not(.lp-h)').count(), 7, 'minggu ini Sabtu sampai Jumat');
  const kam = lap.getSheetByName('Kamis (3 Des)');
  const inKam = p.locator('[data-uh="5"][data-uj="kirim"]');
  await inKam.fill('25'); await inKam.press('Enter');
  await p.waitForFunction(() => window.__lapak.S.antre.length === 0, null, { timeout: 5000 });
  assert.strictEqual(kam.cell(4, 6).v, 25, 'masuk Kamis tertulis tanpa ganti tanggal');
  const sKam = p.locator('[data-uh="5"][data-uj="sisa"]');
  await sKam.fill('30'); await sKam.press('Enter');
  assert.notStrictEqual(kam.cell(4, 7).v, 30, 'sisa lebih dari masuk ditolak');
  await p.locator('[data-uh="5"][data-uj="sisa"]').fill('5'); await p.locator('[data-uh="5"][data-uj="sisa"]').press('Enter');
  await p.waitForFunction(() => window.__lapak.S.antre.length === 0, null, { timeout: 5000 });
  assert.strictEqual(kam.cell(4, 7).v, 5, 'sisa Kamis tertulis');
  assert.ok((await p.textContent('.lp-sum')).includes('Rp'), 'ringkasan penjualan minggu ini');
  assert.ok(/dipotong kresek/.test(await p.textContent('.lp-sum')), 'ada hitungan setelah dipotong kresek');
  // Pilih tanggal sendiri: rentang bebas dengan total
  await p.click('[data-um="bebas"]');
  await p.fill('#u-dari', '2026-11-30'); await p.fill('#u-sampai', '2026-12-03'); await p.locator('#u-sampai').dispatchEvent('change');
  await p.waitForFunction(() => document.querySelectorAll('.lp-r:not(.lp-h)').length === 4, null, { timeout: 8000 });
  assert.ok((await p.textContent('.lp-sum')).includes('30 Nov'), 'judul rentang tanggal');
  await p.click('[data-um="minggu"]'); await p.waitForFunction(() => document.querySelectorAll('.lp-r:not(.lp-h)').length === 7, null, { timeout: 8000 });
  await p.locator('.lp-sum').screenshot({ path: path.join(__dirname, 'layar-laporan-kresek.png') });
  // Pesanan: mitra pembuat dicari dengan mengetik, bukan menggulir daftar
  await buka(p, '#t-psn'); await p.waitForSelector('#ps-baru', { timeout: 8000 }); await p.click('#ps-baru');
  await p.fill('#pf2-cari', 'sandwich'); await p.click('#pf2-manual');
  await p.fill('[data-ims="0"]', 'yoga'); await p.click('[data-imp^="0|"]');
  assert.ok((await p.textContent('.ps-it')).includes('Pa Yoga'), 'mitra terpilih lewat pencarian');
  await p.click('#pf2-kembali');
  await p.screenshot({ path: path.join(__dirname, 'layar-ubah.png'), fullPage: true });
  await p.click('#t-sisa');

  // Tugas karyawan: tambah catatan, centang, angka di tombol Lainnya
  await buka(p, '#t-tugas');
  await p.waitForSelector('#tg-teks', { timeout: 8000 });
  await p.fill('#tg-teks', 'Lap etalase depan'); await p.click('#tg-simpan');
  await p.waitForSelector('.tg:has-text("Lap etalase depan")', { timeout: 8000 });
  assert.ok(/1/.test(await p.textContent('#t-lain')), 'angka tugas belum beres di tombol Lainnya');
  await p.locator('.tg:has-text("Lap etalase depan") input').check();
  await p.waitForSelector('.tg.done:has-text("Lap etalase depan")', { timeout: 5000 });
  await p.waitForTimeout(400);
  assert.ok(portal.getSheetByName('Tugas Selesai').getDataRange().getValues().length >= 2, 'centang tersimpan');
  await p.screenshot({ path: path.join(__dirname, 'layar-tugas.png'), fullPage: true });
  await p.click('#t-sisa');

  // Lebar halaman pas di HP
  assert.strictEqual(await p.evaluate(() => document.documentElement.scrollWidth), 390);
  await p.screenshot({ path: path.join(__dirname, 'layar-sisa.png'), fullPage: false });
  assert.deepStrictEqual(errs, []);
  await b.close(); srv.close();
  console.log('Uji aplikasi web lulus');
})().catch(e => { console.error(e); process.exit(1); });

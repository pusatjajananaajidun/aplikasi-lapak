// Uji halaman laporan mitra di browser HP tiruan dengan Code.gs + spreadsheet tiruan.
// Jalankan: node test/mitra.e2e.test.js
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const { lap, post, setNow } = require('./gas-mock');
const ROOT = path.join(__dirname, '..');
setNow(new Date(2026, 11, 4, 15, 0)); // Jumat 4 Des, sesudah rekap
// Ibu Risma (baris 5): Sabtu-Kamis kirim 30 sisa 0 (laku 30), Jumat kirim 14 sisa 2 (laku 12); harga setor 8.500
['Sabtu (28 Nov)', 'Minggu (29 Nov)', 'Senin (30 Nov)', 'Selasa (1 Des)', 'Rabu (2 Des)', 'Kamis (3 Des)'].forEach(n => {
  const s = lap.getSheetByName(n); s.cell(5, 6).v = 30; s.cell(5, 7).v = 0; s.cell(5, 8).v = 30; s.cell(5, 11).v = 255000; s.cell(5, 14).v = 'Lunas Cash';
});
const j = lap.getSheetByName('Jumat (4 Des)'); j.cell(5, 6).v = 14; j.cell(5, 7).v = 2; j.cell(5, 8).v = 12; j.cell(5, 11).v = 102000;
lap.getSheetByName('Minggu (29 Nov)').cell(5, 6).v = ''; lap.getSheetByName('Minggu (29 Nov)').cell(5, 7).v = ''; lap.getSheetByName('Minggu (29 Nov)').cell(5, 11).v = 0; lap.getSheetByName('Minggu (29 Nov)').cell(5, 8).v = 0;
// Kresek dihitung saat petugas membuka hari Jumat: (5 x 30 + 12) = 162 pcs x 155 = 25.110 -> 25.000
const O = post({ aksi: 'login', pin: '123456' }); post({ aksi: 'hari', token: O.token });
assert.strictEqual(j.cell(5, 18).v, 25000);

const srv = http.createServer((req, res) => {
  if (req.url === '/api') { let b = ''; req.on('data', c => b += c); req.on('end', () => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(post(JSON.parse(b)))); }); return; }
  if (req.url.split('?')[0] === '/config.js') { res.end('window.API_URL="/api";'); return; }
  const f = path.join(ROOT, req.url.split('?')[0]);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; res.end(); return; }
  res.setHeader('Content-Type', { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' }[path.extname(f)] || 'application/octet-stream');
  res.end(fs.readFileSync(f));
});
(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port;
  const b = await chromium.launch(), p = await (await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(base + '/mitra.html?k=dk7yf6cp');
  await p.waitForSelector('text=Ibu Risma');
  await p.waitForTimeout(900); // tunggu angka total selesai berlari
  const t = await p.innerText('#app');
  assert.ok(t.includes('28–4 Des') || t.includes('28 Nov–4 Des'), t);
  assert.ok(t.includes('Min 29') && t.includes('Tidak setor'), 'hari libur tampil Tidak setor');
  assert.ok(t.includes('Rp 255.000'), 'penjualan harian');
  assert.ok(t.includes('− Rp 25.000'), 'kresek Jumat');
  assert.ok(t.includes('162 pcs × Rp155 = Rp25.110 → Rp 25.000'), t);
  assert.ok(t.includes('Dibayar hari ini') && t.includes('Rp 77.000'), 'Jumat: 102.000 - 25.000');
  // total minggu: 5 x 255.000 + 102.000 = 1.377.000 - 25.000 = 1.352.000
  assert.ok(t.includes('Rp 1.352.000'), 'ringkasan minggu sudah dipotong kresek');
  assert.ok(!t.includes('8.500'), 'harga setor per pcs tidak tampil');
  await p.screenshot({ path: path.join(__dirname, 'layar-mitra.png'), fullPage: true });
  // Minggu lalu dari arsip: Ibu Risma 21 Nov laku 18, Rp 153.000
  await p.click('[aria-label="Minggu sebelumnya"]');
  const lalu = await p.innerText('#app');
  assert.ok(lalu.includes('Minggu lalu') && lalu.includes('Rp 153.000'), lalu);
  // Minggu sebelum iuran kresek: tampil sebagai gambaran (18 pcs x Rp155 = Rp2.790 -> Rp3.000), tidak ada kata "hari ini"
  assert.ok(lalu.includes('Kresek minggu itu (gambaran)') && lalu.includes('Rp 3.000') && lalu.includes('ditanggung Aa'), lalu);
  assert.ok(!(await p.innerText('.fri')).toLowerCase().includes('hari ini'), 'kotak Jumat minggu lalu tidak menyebut hari ini');
  await p.waitForTimeout(700); await p.locator('.fri').screenshot({ path: path.join(__dirname, 'layar-mitra-lalu.png') });
  await p.click('[data-t="bulan"]');
  assert.ok((await p.innerText('#app')).includes('Desember 2026'));
  await p.click('button.wk');
  assert.ok((await p.innerText('#app')).includes('Minggu ini'));
  await p.goto(base + '/mitra.html?k=salah123');
  await p.waitForSelector('text=Link tidak dikenal');
  // Form pesanan pembeli: ketik jajanan sendiri, total otomatis, sesudah kirim tampil QRIS + tombol WA lapak
  await p.goto(base + '/pesan.html');
  await p.fill('#nm', 'Kak Rina'); await p.fill('#wa', '081299998888');
  await p.fill('[data-p="0"]', 'Sandwich katsu'); await p.fill('[data-q="0"]', '12');
  await p.click('#tambah'); await p.fill('[data-p="1"]', 'Risol'); await p.fill('[data-q="1"]', '8');
  assert.strictEqual(await p.textContent('#total'), 'Rp 200.000');
  await p.click('#kirim');
  await p.waitForSelector('#sukses:not([hidden])', { timeout: 8000 });
  assert.ok((await p.getAttribute('#s-wa', 'href')).startsWith('https://wa.me/628875700700?text='), 'tombol ke WA lapak');
  assert.strictEqual(await p.evaluate(() => document.documentElement.scrollWidth), 390);
  await p.screenshot({ path: path.join(__dirname, 'layar-form-pesanan.png'), fullPage: true });
  assert.strictEqual(await p.locator('.own').count(), 0, 'tanpa sesi owner: tidak ada mode owner');
  // Mode owner: HP yang masuk aplikasi dengan PIN owner bisa ganti-ganti mitra
  const O = post({ aksi: 'login', pin: '123456' });
  await p.evaluate(s => localStorage.setItem('lapak.sesi', JSON.stringify(s)), { token: O.token, peran: 'owner', nama: O.nama });
  await p.goto(base + '/mitra.html?k=dk7yf6cp');
  await p.waitForSelector('.own-h small:has-text("mitra")', { timeout: 8000 });
  await p.fill('#o-q', 'yoga');
  await p.click('.own-l button:has-text("Pa Yoga")');
  await p.waitForSelector('header.band h1:has-text("Pa Yoga")', { timeout: 8000 });
  assert.ok(p.url().includes('k=au9szb25'), p.url());
  await p.waitForTimeout(1200); await p.fill('#o-q', 'ri'); await p.waitForTimeout(500); await p.screenshot({ path: path.join(__dirname, 'layar-mitra-owner.png') });
  assert.strictEqual(await p.evaluate(() => document.documentElement.scrollWidth), 390);
  assert.deepStrictEqual(errs, []);
  await b.close(); srv.close();
  console.log('Uji halaman mitra lulus');
})().catch(e => { console.error(e); process.exit(1); });

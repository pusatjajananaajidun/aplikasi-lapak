// Google Sheets tiruan untuk menjalankan apps-script/Code.gs di Node (dipakai test/*.test.js).
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const col = s => s.split('').reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
function a1(s) { const m = s.match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/); return m ? [ +m[2], col(m[1]), m[3] ? +m[4] - +m[2] + 1 : 1, m[3] ? col(m[3]) - col(m[1]) + 1 : 1 ] : null; }
function Sheet(name, cells) {
  this.name = name; this.c = cells || {}; // key "r,c" -> {v, f}
}
Sheet.prototype.getName = function () { return this.name; };
Sheet.prototype.setFrozenRows = function () {};
Sheet.prototype.getLastColumn = function () { return 16; };
Sheet.prototype.cell = function (r, c) { return this.c[r + ',' + c] || (this.c[r + ',' + c] = { v: '' }); };
Sheet.prototype.getRange = function (a, b, n, m) {
  let r, c; if (typeof a === 'string') { if (/^[A-Z]+:[A-Z]+$/.test(a)) { const [c1, c2] = a.split(':').map(col), sh0 = this, o = { setNumberFormat() { return o; }, clearDataValidations() { return o; }, clearContent() { Object.keys(sh0.c).forEach(k => { const cc = +k.split(',')[1]; if (cc >= c1 && cc <= c2) delete sh0.c[k]; }); return o; } }; return o; } [r, c, n, m] = a1(a); } else { r = a; c = b; n = n == null ? 1 : n; m = m == null ? 1 : m; }
  const sh = this, mm = m, grid = f => Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => f(sh.cell(r + i, c + j))));
  const rg = {
    getValues: () => grid(x => x.v), getDisplayValues: () => grid(x => String(x.v)),
    getValue: () => sh.cell(r, c).v, getDisplayValue: () => String(sh.cell(r, c).v),
    setValue: v => { Object.assign(sh.cell(r, c), { v, f: null }); if ((c === 6 || c === 7) && r >= 4) sh.cell(r, 8).v = Math.max(0, (Number(sh.cell(r, 6).v) || 0) - (Number(sh.cell(r, 7).v) || 0)); }, // tiruan rumus H = MAX(0, F - G)
    setFormula: f => { Object.assign(sh.cell(r, c), { f, v: '#F' }); },
    setValues: vs => { vs.forEach((row, i) => row.forEach((v, j) => Object.assign(sh.cell(r + i, c + j), { v, f: null }))); return rg; },
    setFontWeight: () => rg, setDataValidation: () => rg, clearContent: () => { for (let i = 0; i < n; i++) for (let j = 0; j < mm; j++) sh.cell(r + i, c + j).v = ''; return rg; },
    getFormulas: () => grid(x => x.f || ''),
    getFormulasR1C1: () => grid(x => x.f || ''),
    getFormula: () => sh.cell(r, c).f || '', getFormulaR1C1: () => sh.cell(r, c).f || '', setFormulaR1C1: f => { Object.assign(sh.cell(r, c), { f }); return rg; },
    setFormulas: fs => fs.forEach((row, i) => row.forEach((f, j) => Object.assign(sh.cell(r + i, c + j), { f }))),
  };
  return rg;
};
Sheet.prototype.getDataRange = function () {
  let mr = 0, mc = 0; Object.keys(this.c).forEach(k => { const [r, c] = k.split(',').map(Number); mr = Math.max(mr, r); mc = Math.max(mc, c); });
  return this.getRange(1, 1, mr, mc);
};
Sheet.prototype.appendRow = function (row) { const r = this.getDataRange().getValues().length + 1; row.forEach((v, j) => this.cell(r, j + 1).v = v); };
Sheet.prototype.getLastRow = function () { return this.getDataRange().getValues().length; };
Sheet.prototype.deleteRow = function (r) { const c = {}; Object.keys(this.c).forEach(k => { const [rr, cc] = k.split(',').map(Number); if (rr < r) c[k] = this.c[k]; else if (rr > r) c[(rr - 1) + ',' + cc] = this.c[k]; }); this.c = c; };
function SS(id, name, sheets) { this.id = id; this.n = name; this.sh = sheets; }
SS.prototype.getId = function () { return this.id; }; SS.prototype.getName = function () { return this.n; };
SS.prototype.getSheetByName = function (n) { return this.sh.find(s => s.name === n) || null; };
SS.prototype.getSheets = function () { return this.sh; };
SS.prototype.insertSheet = function (n) { const s = new Sheet(n); this.sh.push(s); return s; };

// Data contoh: file minggu 28 Nov - 4 Des, 3 mitra
const hari = ['Sabtu (28 Nov)', 'Minggu (29 Nov)', 'Senin (30 Nov)', 'Selasa (1 Des)', 'Rabu (2 Des)', 'Kamis (3 Des)', 'Jumat (4 Des)'];
const mitra = [['Pa Yoga', 9000, 'CASH'], ['Ibu Risma (Katsu)', 8500, 'CASH'], ['Teh Dini (Bolen)', 8500, 'TRANSFER']];
const master = new Sheet('Master Supplier');
mitra.forEach((m, i) => { master.cell(4 + i, 2).v = m[0]; master.cell(4 + i, 3).v = i === 1 ? 'Large' : 'Extra Large'; master.cell(4 + i, 6).v = m[2]; });
[['Extra Large', 9000, 10000], ['Large', 8500, 10000], ['Standard', 8000, 10000]].forEach((h, i) => { master.cell(4 + i, 8).v = h[0]; master.cell(4 + i, 9).v = h[1]; master.cell(4 + i, 10).v = h[2]; });
const sheets = hari.map((h, di) => {
  const s = new Sheet(h); s.cell(3, 13).v = 'Total Tagihan';
  mitra.forEach((m, i) => { const r = 4 + i; s.cell(r, 2).v = m[0]; s.cell(r, 4).v = m[1]; s.cell(r, 8).v = di < 6 ? 30 : 0; s.cell(r, 12).v = 0; });
  return s;
});
const stokPkg = new Sheet('Stok Packaging');
[[3, 'Freshware Thinwall 500 ml', 25000, 68, 40], [5, 'Sumo Thinwall 500 ml', 25000, 11, 20]].forEach(([r, n, h, sisa, batas]) => {
  stokPkg.cell(r, 1).v = n; stokPkg.cell(r, 3).v = sisa; stokPkg.cell(r, 5).v = h; stokPkg.cell(r, 8).v = sisa; stokPkg.cell(r, 9).v = batas; });
const lap = new SS('LAP', 'Laporan_Keuangan_28_Nov-4_Des_2026', [master, stokPkg].concat(sheets));
const rekapBaru = new Sheet('Rekap Mingguan'); rekapBaru.cell(2, 2).v = new Date(2026, 10, 28); lap.sh.push(rekapBaru);
const rekapLama = new Sheet('Rekap Mingguan'); rekapLama.cell(2, 2).v = 46349; // 23 Nov 2026 sebagai angka seri
const sabtuLama = new Sheet('Sabtu (28 Nov)'); sabtuLama.cell(4, 2).v = 'FILE LAMA';
const lama = new SS('OLD', 'Laporan_Keuangan_23-29_November_2026', [rekapLama, sabtuLama]);
const files = [{ ss: lama, getId: () => 'OLD', getLastUpdated: () => new Date(2099, 0, 1) }, { ss: lap, getId: () => 'LAP', getLastUpdated: () => new Date(2026, 10, 28) }];
const arsipSh = new Sheet('Untitled');
[['Tanggal', 'Nama Mitra', 'Ukuran', 'Kirim', 'Sisa', 'Laku', 'Hak Mitra'],
 [new Date(2026, 10, 20), 'Pa Yoga', 'Extra Large', 50, 10, 40, 360000],
 [new Date(2026, 10, 21), 'Ibu Risma', 'Large', 20, 2, 18, 153000],
 [new Date(2026, 10, 25), 'Pa Yoga', 'Extra Large', 99, 0, 99, 891000]].forEach(r => arsipSh.appendRow(r));
const arsip = new SS('ARSIP', 'Arsip Penjualan Harian', [arsipSh]);
const dbSh = new Sheet('Data Mitra');
[['DATABASE MITRA'], ['ket'], [''], ['grup'], ['No', 'Nama Mitra', 'Ukuran', 'Status Mitra', 'No WhatsApp', 'Chat', 'Cara Bayar', 'Bank', 'Rek', 'Atas Nama', 'Kelengkapan', 'Catatan', 'Sapaan', 'Nama Panggilan', 'Produk', 'Nama di Laporan Lama'],
 [1, 'Pa Yoga', 'Extra Large', 'Aktif', '', '', 'Cash', '', '', '', '', '', 'Pa', 'Yoga', '', 'Pa Yoga'],
 [2, 'Ibu Risma (Katsu)', 'Large', 'Aktif', '', '', 'Cash', '', '', '', '', '', 'Ibu', 'Risma', 'Katsu', 'Ibu Risma (Katsu)']].forEach(r => dbSh.appendRow(r));
const database = new SS('DB', 'Database Mitra', [dbSh]);
const petugas = new Sheet('Petugas'); [['Nama', 'PIN', 'Peran', 'Status'], ['Aa (Owner)', '123456', 'owner', 'Aktif'], ['Rama', '2222', 'petugas', 'Aktif'], ['Om Toni', '3333', 'petugas', 'Nonaktif'], ['Ujang', '4444', 'petugas', 'Aktif', 'Tidak']].forEach(r => petugas.appendRow(r));
const ukuran = new Sheet('Ukuran Kresek'); [['Nama', 'Ukuran'], ['Ibu Risma (Katsu)', 26]].forEach(r => ukuran.appendRow(r));
const kodeMitra = new Sheet('Mitra'); [['URL portal', ''], ['', ''], ['Nama di spreadsheet', 'Kode'], ['Pa Yoga', 'au9szb25'], ['Ibu Risma (Katsu)', 'dk7yf6cp'], ['Teh Dini (Bolen)', 'urjpeuc6']].forEach(r => kodeMitra.appendRow(r));
const portal = new SS('PORTAL', 'Portal Mitra', [petugas, ukuran, kodeMitra]);

let now = new Date(2026, 11, 4, 12, 0); // Jumat 4 Des jam 12
const setNow = d => { now = d; };
const store = {};
const ctx = {
  SpreadsheetApp: { newDataValidation: () => { const b = { requireValueInList: () => b, setAllowInvalid: () => b, build: () => ({}) }; return b; }, openById: id => id === 'LAP' ? lap : id === 'OLD' ? lama : id === '1D_fhS4M2AtS4Xg6l2HiJ_kdASU6liMFsSiVG5pTl4Qk' ? arsip : id === '123WM_ptvSpmihW_ozPfAXf02ZX22lencyYPx7cqprYM' ? database : portal, open: f => f.ss, flush() {} },
  DriveApp: { getFileById: () => ({ getLastUpdated: () => new Date(2026, 0, 1) }), getFolderById: () => ({ searchFiles: () => { let i = 0; return { hasNext: () => i < files.length, next: () => files[i++] }; } }) },
  CacheService: { getScriptCache: () => ({ get: k => store[k] || null, put: (k, v) => store[k] = v, putAll: o => Object.assign(store, o), removeAll: ks => ks.forEach(k => delete store[k]), remove: k => delete store[k] }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  PropertiesService: (() => { const pr = {}; return { getScriptProperties: () => ({ getProperty: k => pr[k] == null ? null : pr[k], setProperty: (k, v) => { pr[k] = String(v); }, deleteProperty: k => { delete pr[k]; } }) }; })(),
  Utilities: { getUuid: () => 'tok-' + Math.random().toString(36).slice(2), formatDate: d => d.toISOString().slice(0, 10).replace(/(\d+)-(\d+)-(\d+)/, (_, y, m, dd) => y + '-' + m + '-' + dd) },
  Session: { getScriptTimeZone: () => 'Asia/Jakarta' },
  ContentService: { MimeType: { JSON: 1 }, createTextOutput: s => ({ setMimeType: () => JSON.parse(s) }) },
};
// formatDate tiruan: pakai tanggal lokal
ctx.Utilities.formatDate = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
ctx.Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + '/../apps-script/Code.gs', 'utf8'), ctx);
const post = o => ctx.doPost({ postData: { contents: JSON.stringify(o) } });

module.exports = { ctx, lap, lama, portal, post, Sheet, setNow, database, lupaMingguIni: () => Object.keys(store).forEach(k => { if (k.startsWith('wk2:')) delete store[k]; }), lupaLaporan: () => Object.keys(store).forEach(k => { if (k.startsWith('mr')) delete store[k]; }) };

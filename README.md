# Aplikasi Lapak Aa Jidun

Aplikasi web untuk lapak Pasir Koja:

- **Petugas** (`index.html`): masuk pakai PIN, catat setoran pagi (kirim), sisa jam 13.00, pembayaran cash ke mitra, dan packaging (thinwall, mika bento) yang diambil mitra. Data langsung masuk ke spreadsheet laporan mingguan di Google Drive.
- **Mitra** (`mitra.html?k=KODE`): tiap mitra membuka link rahasianya sendiri untuk melihat penjualan harian, mingguan, bulanan, dan potongan kresek hari Jumat. Kode mitra diambil dari sheet **Mitra** di file Portal Mitra.

- **Alamat aplikasi:** https://pusatjajananaajidun.github.io/aplikasi-lapak/
- **Data tetap di Google Sheets.** Repository ini cuma berisi tampilan aplikasi dan kode penghubung, tanpa data mitra atau uang.
- **Bisa dipakai saat sinyal putus.** Input disimpan dulu di HP dan terkirim sendiri waktu sinyal kembali.

## Tampilan

Huruf Plus Jakarta Sans, header merah ringkas dengan logo, navigasi 5 tombol di bawah (**Masuk · Sisa · Rekap · Kas · Lainnya**). Menu lain (Packaging, Produk, Pesanan, Absen, Laporan untuk owner, Kelola, Link) ada di lembar **Lainnya**. Disusun mengikuti skill `ui-ux-pro-max` (`.claude/skills/`).

## Isi repository

| File | Fungsi |
|---|---|
| `index.html`, `app.css`, `app.js` | Tampilan aplikasi petugas |
| `mitra.html`, `mitra.css`, `mitra.js` | Laporan untuk mitra |
| `config.js` | Alamat penghubung Apps Script |
| `sw.js`, `manifest.webmanifest`, `icon*` | Supaya aplikasi bisa dibuka cepat dan ditambahkan ke layar utama HP |
| `apps-script/Code.gs` | Penghubung ke Google Sheets (dipasang di script.google.com) |
| `test/` | Uji otomatis dengan spreadsheet tiruan |

## Cara pasang (sekali saja)

### 1. Pasang penghubung di Google Apps Script

1. Buka https://script.google.com dari akun Google yang punya folder **DATA USAHA PUSAT JAJANAN AA JIDUN**.
2. Klik **Proyek baru**. Ganti namanya jadi `Penghubung Aplikasi Lapak`.
3. Hapus isi `Kode.gs`, lalu tempel seluruh isi file [`apps-script/Code.gs`](apps-script/Code.gs).
4. Klik ikon **⚙️ Setelan proyek**, centang **Tampilkan file manifes "appsscript.json"**. Buka file `appsscript.json` di editor, ganti isinya dengan [`apps-script/appsscript.json`](apps-script/appsscript.json).
5. Simpan (ikon disket).
6. Di bagian atas editor, pilih fungsi **`siapkanSheet`**, lalu klik **Jalankan**. Google akan minta izin akses Drive dan Spreadsheet. Pilih akunmu, klik **Lanjutan**, lalu **Buka Penghubung Aplikasi Lapak (tidak aman)**, lalu **Izinkan**. Peringatan "tidak aman" muncul karena ini script buatan sendiri, bukan dari toko aplikasi.
7. Buka file **Portal Mitra** di Drive. Sekarang ada 3 sheet baru:
   - **Petugas**: isi kolom **PIN**. Owner 6 angka, petugas 4 angka. Jangan pakai PIN yang mudah ditebak (1234, tanggal lahir). Kalau ada petugas keluar, ganti Status jadi `Nonaktif`.
   - **Ukuran Kresek**: jalankan juga fungsi **`rapikanKresek`** sekali. Sheet ini lalu berisi semua mitra (kolom B: pilih ukuran kresek) dan tabel harga per lembar (kolom D–E, bisa diubah kapan saja). Mitra baru otomatis dihitung ukuran 18 sampai ukurannya dipilih; jalankan `rapikanKresek` lagi supaya nama mitra baru muncul di daftar.
   - **Log Aplikasi**: catatan siapa mengubah apa. Diisi otomatis.

### 2. Jadikan Web App

1. Di editor Apps Script, klik **Terapkan → Deployment baru**.
2. Klik ikon ⚙️ di sebelah "Pilih jenis", pilih **Aplikasi web**.
3. Isi:
   - **Jalankan sebagai:** Saya
   - **Siapa yang memiliki akses:** Siapa saja
4. Klik **Terapkan**, lalu salin **URL aplikasi web** (berakhiran `/exec`).
5. Kirim URL itu ke Claude untuk diisikan ke `config.js`, atau isi sendiri di `config.js` di GitHub.

"Siapa saja" artinya alamat itu bisa dihubungi dari HP mana pun. Datanya tetap aman karena setiap permintaan butuh PIN yang benar, dan salah PIN 5 kali membuat aplikasi terkunci 5 menit.

### 3. Nyalakan GitHub Pages

1. Buka https://github.com/pusatjajananaajidun/aplikasi-lapak/settings/pages
2. Di **Source** pilih **Deploy from a branch**, branch **main**, folder **/ (root)**, lalu **Save**.
3. Tunggu 1–2 menit, lalu buka https://pusatjajananaajidun.github.io/aplikasi-lapak/

### 4. Pasang di HP petugas

1. Buka alamat aplikasi di Chrome (Android) atau Safari (iPhone).
2. Android: menu ⋮ → **Tambahkan ke layar utama**. iPhone: tombol Bagikan → **Tambah ke Layar Utama**.
3. Masuk pakai PIN masing-masing.

## Cara kerja dengan spreadsheet

- Aplikasi mencari file Google Sheets di folder DATA USAHA yang **namanya mengandung "Laporan"** dan punya sheet hari ini (misalnya `Sabtu (28 Nov)`). Jangan ada dua file berisi sheet dengan nama hari yang sama.
- Yang ditulis aplikasi di sheet harian:
  - kolom **F** (Stok Masuk) dari menu Setoran pagi
  - kolom **G** (Sisa) dari menu Sisa & bayar
  - kolom **N** (Status Bayar): `Lunas Cash` waktu ditekan "Sudah dibayar", `Belum Bayar` waktu ditekan "Belum diambil". "Batalkan" mengembalikan rumus otomatisnya.
- **Hari Jumat mulai 4 Des 2026:** aplikasi menambah kolom **R "Kresek Minggu Ini"** di sheet Jumat dan mengubah rumus **Total Tagihan** jadi `hak + saldo kemarin − kresek`. Jadi yang dibayar atau ditransfer hari Jumat sudah bersih dari kresek. Kalau hasilnya minus (Jumat libur), sisanya terbawa dan terpotong di setoran berikutnya.
- **Iuran kresek:** harga kresek × jumlah laku seminggu (Sabtu–Jumat). Ukuran per mitra dan harga per lembar diatur di sheet **Ukuran Kresek** di Portal Mitra (awal: 15 = Rp65, 18 = Rp85, 24 = Rp125, 26 = Rp155). Di bawah Rp5.000 dibulatkan ke atas ke Rp500; Rp5.000 ke atas dibulatkan normal ke Rp500 terdekat.
- **Packaging:** menu Packaging mencatat ke Tabel 2 sheet **Stok Packaging** (tanggal, nama mitra persis, barang, pack, status, id). Pilihan bayar: `Potong Hari Ini` (ambil pagi, dipotong sore itu), `Potong Setoran` (ambil sore, dipotong besok), atau `Lunas Cash`. Di semua sheet harian aplikasi menambah kolom **S "Packaging (potong besok)"** dengan **Sisa Saldo (P)** = `Tagihan − Dibayar − S`, dan kolom **T "Packaging (potong hari ini)"** dengan **Total Tagihan (M)** = `hak + saldo kemarin − kresek − T`. **Stok masuk** menambah kolom Stok Awal di Tabel 1A; **Hitung stok** (sisa fisik) mengatur Stok Awal = sisa fisik + terjual minggu ini; yang boleh: owner, Rama, Teh Indah (atau isi kolom E "Input Stok" = Ya/Tidak di sheet Petugas).
- **Mitra per orang (Lainnya → Kelola → Mitra):** satu orang tampil sekali (baris dengan kode sama atau nama orang sama digabung). Halaman mitra: data diri (WA, cara bayar, rekening, diisi sekali untuk semua golongan lewat `kelolaMitraBanyak`), tombol Chat WA / Kirim link / Minta daftar produk, **golongan harga** (tiap baris laporan, nama golongan bebas) dengan produknya, **+ produk** (cukup nama, ikut golongan), **+ Tambah golongan**. Harga setor hanya bisa diubah lewat form golongan atau Kelola → Harga dengan centang **sudah disepakati dengan mitra**.
- **Menu Kelola (khusus PIN owner):** ubah/tambah mitra (nama tersusun dari sapaan + panggilan + produk, ukuran, kresek, cara bayar, status, kontak), harga setor per ukuran, harga packaging, harga kresek. Perubahan ukuran/harga berlaku mulai hari ini: hari-hari sebelumnya di file minggu ini dikunci (rumus diganti nilai). Ganti nama dicatat di sheet **Riwayat Nama** (Portal Mitra) supaya riwayat lama tetap nyambung ke kode mitra yang sama. Semua perubahan mitra juga ditulis ke **Database Mitra**. Mitra baru langsung mendapat kode + link laporan. **Hapus mitra** hanya bisa untuk mitra yang minggu ini belum ada setoran, saldo, atau packaging (biasanya salah input); yang sudah pernah setor diubah Status jadi Berhenti. Pilihan ukuran menampilkan harga setornya, dan di Setoran pagi tiap mitra tertulis ukuran + harga setor per pcs.
- **Daftar transfer (khusus PIN owner):** di tab Sisa & bayar ada daftar mitra transfer yang punya tagihan, lengkap dengan bank dan no rekening dari Database Mitra (tombol Salin). Centang = kolom N jadi `Lunas Transfer`. Kalau semua sudah dicentang, **C151** otomatis jadi `Sudah Ditransfer` sehingga laporan mitra menampilkan "Sudah ditransfer ✓".
- **Satu mitra beberapa produk/harga:** di tab Sisa & bayar produk-produk satu mitra (satu kode di sheet **Mitra**, atau nama depan yang sama) dijejerkan dan ditutup kotak **Total**, dengan satu tombol bayar untuk semuanya.
- **Laporan mitra sebelum sisa diisi:** yang tampil cuma jumlah kirim dengan tulisan "sisa belum diinput"; penjualan baru muncul setelah sisa diisi.
- **Absen & gaji (tab Absen, khusus PIN owner):** pilih nama, pencet tanggal di kalender (sekali Masuk, dua kali Libur, tiga kali kosong). Gaji = jumlah upah hari Masuk − gaji yang sudah diambil; sisa yang belum diambil terus terbawa. Data di Portal Mitra: sheet **Karyawan** (nama, gaji harian, status), **Absen** (tanggal, nama, status, upah hari itu), **Ambil Gaji**. Ganti gaji harian hanya berlaku untuk hari yang dicentang sesudahnya.
- **Golongan harga:** baris di laporan harian (mis. "Pa Yoga" Extra Large) = golongan harga. Produk di katalog bisa **ikut golongan** (harga jual otomatis dari ukuran barisnya, kolom H sheet Produk) atau **harga lain**. Halaman mitra di tab Produk menampilkan golongannya dan tombol **Minta daftar produk lewat WA**.
- **Katalog produk (tab Produk, semua petugas):** cari produk ("siapa yang bisa bikin risol?"), lihat semua produk satu mitra, tambah/ubah produk dengan harga jual dan status **Produk utama / Kadang-kadang / Berhenti**, tombol WA langsung chat mitra. Waktu menambah, muncul peringatan kalau ada produk mirip. Data di sheet **Produk** (Portal Mitra), isi awalnya dari nama mitra yang ada produknya. No WA dari Database Mitra.
- **Kas (tab Kas, semua petugas):** urutan kerja: **1 Modal pagi** (kembalian dari tas ke laci) → **2 Batch 1** (± 11.45, semua uang laci pindah ke tas) → **3 Batch 2 + QRIS** (tutup) → **4 Hitung isi tas**. Pengeluaran: uang dari **Laci**, **Tas**, atau **Tas · beli packaging**. Sheet **Kas Harian** (kolom G Modal pagi, H Isi tas dihitung), **Pengeluaran**, **Kas Owner** (transfer/ambil owner). Petugas tidak melihat hasil cek.
- **Loading:** laporan mitra menampilkan kerangka berkilau selagi memuat; Laporan owner langsung menampilkan angka terakhir yang tersimpan di HP lalu memperbarui diam-diam (dihapus waktu Keluar).
- **Laporan (tab Laporan, khusus PIN owner):** omset, profit, grafik, **cek penjualan** (batch 1 + batch 2 − modal + belanja dari laci + QRIS dibanding penjualan jajanan + uang pesanan), **isi tas** (seharusnya = isi kemarin + laci dipindah − modal − bayar mitra cash − belanja dari tas + packaging cash ± transfer/ambil owner, dibanding hitungan petugas; dimulai dari hitungan pertama), **jatah packaging** (catatan: packaging terjual − beli stok − diambil owner), **uang kas bebas**, peringatan kalau uang kas bebas di bawah rata-rata bayar mitra 7 hari, tombol **Transfer ke lapak / Ambil dari lapak / Ambil jatah packaging**, uang mitra belum diambil, mitra terlaris.
- **Pesanan (tab Pesanan, semua petugas):** catat pesanan pembeli (nama, WA, tanggal & jam ambil, produk dari katalog atau manual, jumlah, harga jual, setor ke mitra, catatan). DP otomatis 50%. Status Baru → Dikonfirmasi → Siap → Diambil (atau Batal); waktu Diambil, sisa bayar dicatat sebagai pelunasan. Tombol WA pemesan dan WA mitra dengan pesan otomatis. Uang DP/pelunasan masuk penjualan di hari diterima (laporan & cek kas); hak mitra dihitung waktu ditekan "Mitra sudah dibayar". Data di sheet **Pesanan** dan **Bayar Pesanan** (Portal Mitra).
- **Stok kresek (tab Pack):** stok per ukuran dalam pak (1 pak = 100 lembar, bisa diubah di sheet **Stok Kresek**). Berkurang otomatis 1 lembar per jajanan laku sesuai ukuran kresek mitranya, ditambah lewat **Kresek datang** (sheet **Kresek Masuk**), dan dipatok ulang lewat **Hitung stok kresek** (sebaiknya setelah tutup). Ada perkiraan cukup berapa hari dan peringatan restock.
- **Urutan pintar:** Setoran pagi menaruh mitra yang kemarin setor di atas; Sisa menaruh yang belum isi sisa, lalu yang belum dibayar, di atas. Urutan dihitung waktu tab dibuka/dimuat ulang supaya kartu tidak loncat saat diisi. Tombol **Habis (sisa 0)** di kartu Sisa.
- **Rekap (tab Rekap, semua petugas):** satu tabel semua mitra hari itu (kirim, sisa, laku, bayar, status) dengan filter **Belum isi sisa / Belum dibayar / Beres / Tidak setor**. Pencet nama mitra untuk langsung ke Pagi atau Sisa.
- **Kurang bayar:** kalau packaging/kresek lebih besar dari penjualan, ada pilihan **"bayar kurangnya (cash)"** (status Lunas Cash, Dibayar = tagihan minus, besok tidak dipotong) atau **"Potong dari setoran besok"**.
- **Pisah mitra:** kalau nama orangnya diganti di Kelola (mis. "Ibu Lin (Suami)" → "Pa Lin") dan kodenya dipakai orang lain, otomatis dibuatkan kode & link laporan sendiri.
- **Akses:** semua petugas punya menu yang sama (termasuk Kelola, Absen, daftar transfer, buka tanggal lain). Yang khusus PIN owner cuma **Laporan**. Kolom E "Input Stok" di sheet Petugas diisi `Tidak` kalau ada yang tidak boleh ubah stok. Owner yang namanya diawali "Aa" disapa "Halo, Jidun".
- **Packaging ke pembeli luar (usaha packaging/distributor):** di menu Packaging pilih **Pembeli luar**: nama boleh kosong, barang per pack atau per dus (harga sama dengan mitra), bayar **harus lunas** (Cash / Transfer / QRIS). Tercatat di Tabel 2 dengan nama `Luar: ...` dan status `Luar Cash` / `Luar Transfer` / `Luar QRIS`, jadi stok ikut berkurang tapi tidak menyentuh tagihan mitra. Ada tombol **Salin nota** untuk WA pembeli. Uang cash masuk **dompet packaging** (terpisah dari laci & tas). Belanja stok dicatat di Kas → Pengeluaran dengan uang dari **Dompet packaging**. Laporan owner → **Usaha packaging**: jual ke mitra, jual ke pembeli luar, modal, untung, isi dompet, uang packaging yang masih di tas lapak, tombol **Pindah dari tas ke dompet** dan **Hitung isi dompet** (hitungan fisik jadi titik awal baru).
- **Packaging:** satu mitra bisa ambil beberapa barang sekaligus (pencet beberapa barang, atur jumlah pack masing-masing, sekali Simpan). Owner bisa memilih tanggal lain untuk input susulan.

## Link laporan mitra

Format: `https://pusatjajananaajidun.github.io/aplikasi-lapak/mitra.html?k=KODE`. KODE ada di sheet **Mitra** file Portal Mitra (kolom Kode). Kumpulan semua link (aplikasi petugas + laporan tiap mitra, bisa dicari, Salin, WA) ada di **Kelola → Link**. Dari HP: **Kelola → Mitra → pilih mitra** menampilkan link laporannya dengan tombol **Salin** dan **Kirim WA** (kalau No WA sudah diisi). Mitra yang punya beberapa produk memakai satu kode. Riwayat sampai sekitar 3 bulan ke belakang: sebelum 23 Nov 2026 diambil dari file **Arsip Penjualan Harian 19 Okt – 22 Nov 2026** (nama mitra sudah dirapikan), mulai 23 Nov dari file laporan mingguan. Data arsip dikelompokkan per minggu Sabtu–Jumat. Harga setor per pcs tidak ditampilkan. Minggu sebelum iuran kresek berlaku (sebelum 4 Des 2026) menampilkan **kresek (gambaran)** dengan rinciannya, tanpa dipotong. Kotak Jumat menulis "hari ini" hanya kalau Jumat itu memang hari ini; Jumat lain tertulis "Jumat itu".

## Form pesanan pembeli
- **Dikirim:** pilih "Dikirim" di form, isi alamat dan ongkir (GoSend/GrabExpress/kurir). Ongkir masuk total; saat ditandai Terkirim, ongkir otomatis tercatat keluar dari laci untuk bayar driver dan tidak dihitung biaya di laporan.

`pesan.html` (https://pusatjajananaajidun.github.io/aplikasi-lapak/pesan.html) bisa dibuka siapa saja tanpa PIN. Pembeli mengetik sendiri nama jajanan dan jumlahnya (Rp 10.000/pcs), tanggal ambil paling cepat besok, lalu pesanan masuk ke menu **Pesanan** dengan tanda "dari form web" (status Baru, mitra belum dipilih). Setelah terkirim, pembeli melihat QRIS (`brand/qris.jpg`), info rekening (dari info pembayaran yang disimpan owner, bukan dari kode), dan tombol WA ke nomor lapak. Pengaman: kotak jebakan untuk bot, maksimal 3 pesanan per nomor WA per hari, 40 pesanan form per jam. Petugas mengirim link lewat tombol **Salin pesan + link form pesanan** di menu Pesanan.

## Semua link

Halaman `semua-link.html` (https://pusatjajananaajidun.github.io/aplikasi-lapak/semua-link.html) mengumpulkan semua halaman dan file yang pernah dibuat: aplikasi, panduan, brand book, logo, simulasi cabang, contoh form pesanan, draf perjanjian, catatan. Owner bisa membukanya dari **Lainnya → Link**. **Setiap membuat halaman atau file baru, tambahkan ke daftar `GRUP` di `semua-link.html`.** Link laporan tiap mitra sengaja tidak dimasukkan (rahasia).

## Laporan per mitra untuk owner

`mitra.html` di HP yang sedang masuk aplikasi lapak dengan **PIN owner** menampilkan kotak **Mode owner** di atas laporan: cari nama mitra lain lalu pencet, laporan langsung berganti tanpa mencari linknya. Dibuka dari tombol **Lihat persis seperti yang dilihat mitra** di Lainnya → Laporan mitra. HP mitra tidak punya sesi owner, jadi mitra tetap hanya melihat laporannya sendiri.

## Mitra lupa dicatat minggu lalu

**Lainnya → Laporan mitra** → pilih mitra (tampilan per minggu, angka masuk/sisa bisa langsung diubah). Kalau di hari minggu lalu tertulis "belum ada di daftar minggu itu", pencet **+ Tambahkan … ke daftar minggu itu**: semua produk orang itu dimasukkan ke Master Supplier file minggu tersebut (ukuran dan cara bayar seperti minggu ini, harga dari tabel harga minggu itu), lalu masuk dan sisanya bisa diisi.

## Mengubah aplikasi

- Ubah tampilan: edit file di repository ini. GitHub Pages memperbarui alamat aplikasi otomatis dalam 1–2 menit. HP petugas memakai versi baru pada pembukaan berikutnya.
- Ubah penghubung (`apps-script/`): cukup push ke GitHub. **Apps Script memperbarui dirinya sendiri** tiap 15 menit (fungsi `updateDariGitHub`, dipasang sekali lewat `pasangUpdateOtomatis` dari editor): Code.gs + appsscript.json terbaru diambil dari GitHub dan dipasang sebagai versi baru di deployment yang sama (URL tetap). Kalau versi baru butuh izin tambahan, tidak dipasang otomatis; tercatat di Log Aplikasi "butuh izin baru" — buka editor dan jalankan `pasangUpdateOtomatis` lagi. Cara manual tetap bisa: **Terapkan → Kelola deployment → ✏️ → Versi baru**.

## Uji otomatis

```bash
node test/gas-mock.test.js
node test/app.e2e.test.js
node test/mitra.e2e.test.js
```

Yang pertama menguji `Code.gs` (PIN, kunci 5 menit, penulisan kolom, kresek, pembulatan). Yang kedua menjalankan aplikasi di browser HP tiruan, termasuk saat sinyal putus. Uji kedua butuh Playwright dan Chromium.

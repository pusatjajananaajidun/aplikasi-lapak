# Daftar Skill

Skill = buku panduan untuk Claude: aturan dan contoh cara mengerjakan sesuatu (misalnya desain website).
Skill tidak mengubah aplikasi. Skill hanya mengubah cara Claude bekerja.

Folder `skill-tersimpan/` ini **cuma simpanan, tidak aktif**. Claude tidak memakainya otomatis.
Supaya aktif di semua sesi yang membuka repository ini, foldernya harus dipindah ke `.claude/skills/<nama>/`.
Cukup minta ke Claude: "pasang skill X".

## Status

| Skill | Status | Disimpan di | Sumber | Ukuran | Cocok untuk |
|---|---|---|---|---|---|
| **awwwards** | Pernah dipasang **hanya di server sesi Claude 28–30 Nov 2026**. Hilang kalau sesi ditutup. Belum aktif di repository. | `skill-tersimpan/awwwards/` (salinan lengkap) | https://github.com/SandroHub013/awwwards-skill (MIT) | 264 KB | Desain, animasi, tombol, shimmer. Dipakai untuk tampilan merah-putih aplikasi lapak. |
| **ui-ux-pro-max** | ✅ **Terpasang** (30 Nov 2026), aktif di semua sesi Claude yang membuka repository ini | `.claude/skills/ui-ux-pro-max/` (lengkap, tanpa folder tes) | https://github.com/nextlevelbuilder/ui-ux-pro-max-skill (MIT) | 3,9 MB | Desain antarmuka **web dan aplikasi HP**: 141 aturan UX, 194 palet warna, 74 pasangan huruf, aksesibilitas, grafik. **Paling cocok untuk aplikasi lapak** di antara tiga skill ini. |
| **founder-skill** (10 skill: founder-board, -consumer, -pricing, -offer, -competitors, -cfo, -ops, -marketing, -brand, -launch, -plan) | ✅ **Terpasang** (30 Nov 2026) | `.claude/skills/founder-*/` | https://github.com/Jakeschincariol/founder-skill (MIT) | 484 KB | Perencanaan bisnis: uji ide, harga, margin & titik impas (**cfo**), SOP harian & risiko (**ops**). Catatan: `founder-consumer` menjalankan sampai 100 asisten sekaligus, jadi berat. |
| **graphify** | ✅ **Terpasang** (7 Des 2026) di proyek, aktif di semua sesi yang membuka repository ini. Pengingat otomatis (hook) sengaja **tidak** dipasang. | `.claude/skills/graphify/` + `.claude/CLAUDE.md` + aturan di `CLAUDE.md` | https://github.com/safishamsi/graphify (paket PyPI `graphifyy` 0.9.127) | 132 KB | Membuat peta (knowledge graph) kode dan dokumen: file mana terhubung ke mana, fungsi siapa memanggil siapa. Ketik `/graphify .`. Kode diproses lokal tanpa kunci API. |
| **Brand Building Skills** (30 skill) | ✅ **Terpasang** (8 Des 2026) di proyek. Mulai dari `brand-context` (profil merek di `.agents/brand-context.md`), lalu brand-strategy, positioning, voice, messaging, identity, packaging, launch, audit, whatsapp-marketing, meta-ads, dll. | `.claude/skills/brand-*`, `target-audience`, `competitor-branding`, `rebranding`, `whatsapp-marketing`, dst. | https://github.com/arnabbagxd/Brand-building-skills (MIT) | ±490 KB | Branding: strategi, posisi, suara merek, pesan, identitas, kemasan, peluncuran, pemasaran WA & iklan. Isinya teks panduan saja, tanpa script. |
| **taste-skill** (design-taste-frontend 2.5.1) | **Belum dipasang** | `skill-tersimpan/taste-skill-ringan/` (versi ringan: panduan tulisan saja) | https://github.com/Leonxlnx/taste-skill (MIT) | 480 KB (ringan) / 40 MB (lengkap) | Website promosi atau company profile (landing page). Kurang cocok untuk aplikasi kerja seperti aplikasi lapak. |

## Catatan ui-ux-pro-max

- Tidak ada hook (tidak ada perintah otomatis). Skrip `scripts/search.py` cuma mencari di data CSV di folder `data/`,
  tanpa internet. Butuh Python 3, dan Python sudah ada di server Claude.
- Repository aslinya punya 6 skill tambahan yang **tidak disimpan** di sini: `brand`, `design`, `design-system`, `slides`,
  `ui-styling` (5,8 MB), `banner-design`. Kalau perlu, ambil dari link sumber.

## Catatan taste-skill

- Versi **ringan** yang disimpan di sini: `SKILL.md` + folder `references/`. **Hook-nya sudah dibuang**. Hook itu perintah otomatis
  yang menjalankan Chrome untuk memeriksa halaman setiap kali Claude selesai menjawab.
- Yang **tidak disimpan**: folder `assets/` (38 MB ikon, foto, komponen) dan `scripts/` (alat pemeriksa, butuh Node 22 + Chrome).
  Bagian `SKILL.md` yang menyebut `assets/` atau `scripts/` tidak akan jalan di versi ringan.
- Kalau nanti mau bikin **website promosi Pusat Jajanan Aa Jidun**, pasang versi lengkap dari link sumber di atas.

## Skill bawaan Claude (selalu ada, tidak perlu dipasang)

Desain artifact/halaman, grafik (dataviz), dokumen (docx/pdf/xlsx/pptx), review kode, dan lain-lain.
Semuanya disediakan Claude dan tidak disimpan di repository ini.

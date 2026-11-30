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
| **taste-skill** (design-taste-frontend 2.5.1) | **Belum dipasang** | `skill-tersimpan/taste-skill-ringan/` (versi ringan: panduan tulisan saja) | https://github.com/Leonxlnx/taste-skill (MIT) | 480 KB (ringan) / 40 MB (lengkap) | Website promosi atau company profile (landing page). Kurang cocok untuk aplikasi kerja seperti aplikasi lapak. |

## Catatan taste-skill

- Versi **ringan** yang disimpan di sini: `SKILL.md` + folder `references/`. **Hook-nya sudah dibuang**. Hook itu perintah otomatis
  yang menjalankan Chrome untuk memeriksa halaman setiap kali Claude selesai menjawab.
- Yang **tidak disimpan**: folder `assets/` (38 MB ikon, foto, komponen) dan `scripts/` (alat pemeriksa, butuh Node 22 + Chrome).
  Bagian `SKILL.md` yang menyebut `assets/` atau `scripts/` tidak akan jalan di versi ringan.
- Kalau nanti mau bikin **website promosi Pusat Jajanan Aa Jidun**, pasang versi lengkap dari link sumber di atas.

## Skill bawaan Claude (selalu ada, tidak perlu dipasang)

Desain artifact/halaman, grafik (dataviz), dokumen (docx/pdf/xlsx/pptx), review kode, dan lain-lain.
Semuanya disediakan Claude dan tidak disimpan di repository ini.

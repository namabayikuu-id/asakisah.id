# Standar Utama Template Kategori `Game 3D` (Asakisah / Orvia)

Referensi emas (*gold standard*): `frontend/templates/game-3d-keraton-jawa/` (**Keraton Jawa 3D**).

Seluruh template baru di kategori **`Game 3D`** (`game-3d-*`) wajib memenuhi standar kualitas berikut sebelum di-merge ke `main` dan dirilis live:

## 1. Visual 16-Bit HD (*Stardew Valley* / *Guardian Tales* Top-Down 3/4)
- **9 Sprite Arsitektur & Flora Transparan (`assets/sp-*.webp`, 30–100 KB per file, total < 600 KB)**:
  - `sp-pelaminan.webp` — Paviliun pelaminan adat utama (520px)
  - `sp-gapura.webp` — Gerbang masuk adat dengan jalur tengah terbuka yang bisa dilewati (440px)
  - `sp-rumah.webp` — Rumah adat tradisional (untuk profil mempelai, galeri, & RSVP, 380px)
  - `sp-musik.webp` — Paviliun terbuka alat musik daerah (400px)
  - `sp-sanggar.webp` — Sanggar seni / tari / kerajinan khas daerah (400px)
  - `sp-warung.webp` — Paviliun kuliner tradisional & peti kado pernikahan (400px)
  - `sp-taman.webp` — Paviliun tepi air / kolam / danau adat (380px)
  - `sp-pohon1.webp` — Pohon/flora sakral khas daerah di alun-alun (260px)
  - `sp-pohon2.webp` — Pohon taman berbunga khas daerah (220px)
  - Wajib sudut kamera **straight-on front-facing orthogonal 3/4 top-down RPG** (bukan isometrik miring 45°), diekstrak bersih dari latar chroma `#FF00FF` dengan defringe agar **0% halo pink**.
- **5 Ilustrasi Editorial 16-Bit (`assets/*.jpg`) + `thumb.jpg`**:
  - `hero-bg.jpg` (9:16), `groom.jpg` (3:4), `bride.jpg` (3:4), `gallery-1.jpg` (4:3), `gallery-2.jpg` (4:3), lalu jalankan `node automation/optimize-assets.mjs --slug=<slug>`.

## 2. Medan, Air & Pencahayaan
- **Rumput organik seamless `128×128`** (tanpa pola kotak berulang).
- **Jalan batu andesit bertepi trotoar** + bayangan lembut + **plaza bermotif kain/ornamen daerah** berbingkai emas.
- **Kolam/Danau animasi** dengan gradasi air, riak cahaya, 2 ikan Koi berenang + riak, bunga teratai, dan jembatan kayu.
- **16 lentera taman batu** di sepanjang jalan dengan halo cahaya hangat berkedip + **sinar *golden-hour*** + kunang-kunang/kelopak melayang.
- Label pos (`01`–`10`) digambar di atas lapisan atap (`drawLandmarkBadges`) agar tidak pernah tertutup puncak atap bangunan.

## 3. Karakter Chibi, Animasi Jalan 4-Arah & NPC
- **Karakter Utama (P1 Pria & P2 Wanita)** dengan busana & tutup kepala adat autentik, siluet kepala membulat, shading 3-warna, **kedipan mata alami**, **lengan + manset + tangan warna kulit**, langkah kaki/sepatu berlawanan arah saat berjalan 4 arah, pantulan tubuh, dan partikel debu langkah.
- **6 NPC Adat** dengan lengan/tangan jelas, properti budaya di tangan kiri, animasi napas, serta **melambaikan tangan kanan** saat pemain mendekat (termasuk pasangan di Pelaminan).

## 4. Gameplay, Navigasi A\*, Kontrol Mobile & Kepatuhan Platform
- **Algoritma Pathfinding A\* penghindar bangunan (`findPath` + *line-of-sight smoothing*)**: Wajib digunakan pada **`AUTO ▶`**, **`BUKA`**, **`PETA`**, dan **Tap-to-Walk** (dengan prioritas jalan batu & collider solid pada menara gerbang kiri-kanan) agar karakter tidak pernah terhalang atau tersangkut bangunan.
- **Jeda `AUTO ▶` hingga tombol tutup diklik**: Saat karakter tiba di pos tujuan, kartu undangan terbuka dan karakter **berhenti menunggu** sampai tamu menekan tombol tutup (`× JALAN` / `Jelajah Bebas` / klik luar / `Esc`), baru otomatis melanjutkan rute ke pos berikutnya.
- **Gerbang 2-Lapis 3D (`drawGateFloor` + `drawCandiBentar`)**: Tangga/lantai tengah gerbang wajib digambar di lapisan tanah (*di bawah kaki karakter*), sedangkan menara kiri-kanan & lengkungan atas di lapisan Y-sorted 3D agar karakter tidak pernah tertutup gambar 2D gerbang.
- **Label pos dinamis (`measureText`)**: Lebar kotak label pos (`01`–`10`) wajib dihitung dinamis dengan `ctx.measureText(label).width` agar nama lokasi kustom klien yang panjang tidak pernah terpotong.
- **Utilitas HUD & Undangan**: Wajib menyertakan tombol **Sprint (`#sprint-toggle` `1×`/`2×` + tombol `Shift`)**, tombol **Bagikan Undangan (`#share-toggle` Web Share / Salin Link)**, serta tombol **Unduh Kalender `.ics`** di samping tautan Google Calendar pada kartu acara (`#acara`).
- **4-Way D-Pad anti-select** (`touch-action: none`, `user-select: none`, `-webkit-touch-callout: none`, `setPointerCapture`), radar **`PETA`** (minimap langsung), dan **popup dialog di bagian bawah** lengkap dengan tombol tutup `×`.
- **Audio Web Audio pentatonis daerah** (tanpa tag `<audio>` `.wav` eksternal agar **0 console errors**).
- Kompatibel penuh dengan **Design Studio (`?edit=1`)**, tombol `#open-invitation` (`btn-open-invitation`, `data-open-invitation`), `#guestNameSlot` (`data-guest-name`), tanpa `✦`, tanpa teks `"Canva"` terlihat, dan drawer peta memakai `<div role="navigation">`.

# Orvia Invitation — Remote Template Batch Builder Playbook

Gunakan panduan ini saat menjalankan pembuatan batch template dari **Antigravity Remote (Cloud Agent di antigravity.google.com)** agar hasil konsisten 100%, hemat kuota, siap edit otomatis, dan langsung sinkron ke laptop pengguna lewat GitHub.

> **Penting untuk lingkungan Cloud / Linux:**
> Jangan mencoba konek ke PostgreSQL lokal (`backend/`). Database lokal ada di laptop pengguna dan sudah memiliki auto-discovery (`fs.watch` + `syncTemplatesFromDisk`) sehingga setiap folder baru di `frontend/templates/<slug>/` otomatis terdaftar saat pengguna melakukan `git pull`.

---

## Langkah Eksekusi 1 Batch (6 Template)

### 1. Cek Antrean Template
- Baca `automation/templates-100-queue.json` dan `automation/asset-packs.json`.
- Ambil **6 item pertama** dengan `"status": "pending"` (sesuai `batch_size`, default `6`).
- Lewati item jika foldernya sudah ada dan lengkap di `frontend/templates/<slug>/`. Jika sudah ada lengkap di disk tapi masih `pending`, tandai `done` terlebih dahulu.
- Jika semua 200 item sudah `done`, laporkan selesai tanpa membuat perubahan baru.

### 2. Siapkan Artwork Nano Banana (Mode Hemat Kuota + Anti-Macet Limit)
Gunakan aturan di `automation/asset-packs.json` dengan **standar ukuran konsisten**:
- `hero-bg.jpg`: **1080×1920 px (`9:16`)** — Cover / Hero Utama
- `groom.jpg` & `bride.jpg`: **900×1200 px (`3:4`)** — Foto Mempelai
- `gallery-1.jpg` & `gallery-2.jpg`: **1200×900 px (`4:3`)** — Galeri Prewedding

Langkah pembuatan gambar:
- Untuk **setiap template baru**, coba generate **HANYA 1 gambar unik 9:16** memakai tool `image-generator` (Nano Banana):
  - Simpan ke `frontend/templates/<slug>/assets/hero-bg.jpg`
  - Prompt harus sesuai adat/tema, warna `primary_color` & `accent_color`, dan motif dari item antrean (**wajib tanpa teks, tanpa huruf, tanpa watermark**).
  - Setelah berhasil, catat statusnya:
    `node automation/mark-asset-status.mjs ready <slug> hero-bg.jpg custom_ready`
- Untuk 4 foto lainnya (`groom.jpg`, `bride.jpg`, `gallery-1.jpg`, `gallery-2.jpg`):
  - Cocokkan tema template dengan pack di `frontend/assets/template-packs/<pack-name>/` berdasarkan daftar `matches` di `automation/asset-packs.json`.
  - Jika pack sudah `"ready": true`, copy 4 file tersebut ke `frontend/templates/<slug>/assets/`, lalu tandai:
    `node automation/mark-asset-status.mjs ready <slug> <slotFile> pack_reused <pack-name>/<slotFile>`
  - Jika pack masih `"ready": false` (misalnya `floral-modern-luxury`), coba generate 4 file pack tersebut sekali saja; **jika kena limit**, sementara copy dari pack terdekat (`jawa-keraton` / `bali-nusantara` / `sumatra-melayu`) dan tandai sebagai `placeholder`.
- **ATURAN WAJIB ANTI-MACET (Jika Nano Banana terkena limit / HTTP 429 / Quota Exhausted / error):**
  - **DILARANG menghentikan atau membatalkan batch!** Lanjutkan pembuatan seluruh 6 template HTML/CSS/JS sampai selesai penuh!
  - Untuk setiap template yang belum sempat mendapat `hero-bg.jpg` (atau slot lain) dari Nano Banana, jalankan 1 perintah fallback berikut agar template tetap tampil dengan foto asli sementara sekaligus **ditandai otomatis untuk Administrator Dashboard (`Audit Foto AI`)**:
    ```bash
    node automation/mark-asset-status.mjs fallback <slug> hero-bg.jpg <fallback_hero_path_dari_asset-packs.json> nano_banana_rate_limit
    ```
  - Perintah tersebut otomatis menyalin foto sementara ke `frontend/templates/<slug>/assets/hero-bg.jpg` **dan** menulis `frontend/templates/<slug>/asset-status.json` lengkap dengan referensi prompt Nano Banana dan target ukuran `1080x1920`, sehingga Administrator cukup membuka menu **Audit Foto AI**, salin prompt, dan upload penggantinya kapan saja!
- **Dilarang** memakai file `.svg` sebagai thumbnail/cover utama atau gambar ilustrasi besar (semua visual utama harus `.jpg`).

### 3. Bangun Folder Template Lengkap & Auto-Editable
Ikuti pola kualitas dari template referensi:
- `frontend/templates/bali-agung/`
- `frontend/templates/keraton-solo/`
- `frontend/templates/jade-dynasty/`

Setiap folder `frontend/templates/<slug>/` **wajib** memiliki:
1. `index.html`
   - Memuat `styles.css`, `app.js`, `editor.js`, dan `../workspace-assets.js?v=20261202-01`.
   - Sampul pembuka (*cover*) memakai background `assets/hero-bg.jpg` dengan scrim kontras tinggi agar teks mudah dibaca.
   - Tombol buka undangan wajib memiliki `id="open-invitation"`, `class="... btn-open-invitation"`, dan `data-open-invitation`.
   - Slot nama tamu wajib memiliki `id="guestNameSlot"` dan `data-guest-name` (terisi otomatis dari query `?to=...` atau `?guest=...`).
   - Bagian lengkap & rapi: Sampul Pembuka, Hero Mempelai, Ayat/Kutipan Budaya, Profil Mempelai (Pria & Wanita dengan `assets/groom.jpg` & `assets/bride.jpg`), Hitung Mundur Acara, Detail Akad/Pemberkatan & Resepsi, Peta Lokasi Google Maps yang editable (`<iframe>` + link tombol Google Maps), Galeri Foto (`assets/gallery-1.jpg`, `assets/gallery-2.jpg` + lightbox), Kisah Cinta, Amplop Digital / Tanda Kasih (tombol salin rekening), Buku Tamu & RSVP, Musik Backsound + Navigasi Bawah.
2. `styles.css`
   - Desain khas budaya/tema masing-masing (palet sesuai `primary_color` & `accent_color`, tipografi elegan Google Fonts sesuai `font_pair`, animasi CSS halus yang sesuai budaya).
   - **Aturan Wajib anti-bug klik:**
     - Setiap elemen dekorasi / overlay / pseudo-element (`::before`, `::after`) **wajib** `pointer-events: none;`.
     - Elemen induk dari pseudo-element `position: absolute` **wajib** memiliki `position: relative;`.
     - Tombol `#open-invitation` wajib `position: relative; z-index: 10; cursor: pointer;`.
   - Responsif sempurna di layar HP (`360px`–`430px`) maupun desktop.
3. `app.js`
   - Buka sampul undangan dengan animasi halus, unlock scroll body, mulai audio opsional.
   - Baca query `?to=` / `?guest=` / `?nama=` untuk mengisi `[data-guest-name]` dan personalisasi salam undangan.
   - Countdown timer real-time, copy nomor rekening dengan toast, lightbox galeri, form RSVP & ucapan (simpan ke `localStorage` fallback + kompatibel dengan API publik Orvia Invitation).
   - Animasi partikel/kelopak/aksen budaya ringan (CSS/DOM, bukan berat).
4. `editor.js`
   ```js
   (() => {
     window.__CANVA_STUDIO_ACTIVE__ = true;
     window.CANVA_STUDIO_CONFIG = { slug: '<slug>', name: '<Name>' };
     if (document.querySelector('script[data-canva-studio]')) return;
     const script = document.createElement('script');
     script.src = '../canva-studio.js?v=20261204-01';
     script.dataset.canvaStudio = 'true';
     document.head.appendChild(script);
   })();
   ```
5. `assets/` berisi `hero-bg.jpg`, `groom.jpg`, `bride.jpg`, `gallery-1.jpg`, `gallery-2.jpg`.

### 4. Aturan Ketat Branding & Kualitas
- **DILARANG** menuliskan kata `"Canva"` pada teks UI yang terlihat pengguna di HTML/CSS/JS (nama file internal `../canva-studio.js` tetap dipakai untuk bridge teknis).
- **DILARANG** memakai simbol bintang empat sudut `✦` di mana pun pada HTML, CSS, atau JS.
- **DILARANG** menaruh `<img>` dengan URL eksternal rusak; semua foto utama memakai file lokal `assets/*.jpg`.

### 5. Update Antrean & Verifikasi Otomatis
1. Update `automation/templates-100-queue.json`:
   - Set `"status": "done"` dan `"completed_at": "<ISO timestamp>"` pada setiap template yang berhasil selesai di batch ini.
   - Jalankan `node automation/batch-gate.mjs finish` agar `schedule_state` ikut tersinkron.
2. Verifikasi semua file yang baru dibuat:
   - Jalankan `node --check frontend/templates/<slug>/app.js` dan `node --check frontend/templates/<slug>/editor.js` untuk setiap template baru.
   - Pastikan semua 5 file gambar di `frontend/templates/<slug>/assets/` ada dan ukurannya > 5 KB.
   - Pastikan tidak ada string `✦` dan tidak ada kata `Canva` (case-insensitive di konten teks terlihat) di file `index.html` baru.

### 6. Commit & Push ke GitHub
- Cek `git status`. Pastikan **tidak** ada file sensitif atau file sementara ikut ter-stage.
- Commit dengan pesan jelas, misalnya:
  `feat(templates): add batch <N> (<slug1>, <slug2>, ...)`
- Push ke remote GitHub (ke `main` jika diizinkan, atau ke branch baru + buka PR jika environment cloud memakai branch terpisah).
- Tutup dengan laporan singkat dalam Bahasa Indonesia: daftar template yang berhasil dibuat, progres terbaru (`X/200`), dan status push/branch GitHub agar pengguna tinggal `git pull` di laptop.

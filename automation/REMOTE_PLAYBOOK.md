# Orvia Invitation — Remote Template Batch Builder Playbook

Gunakan panduan ini saat menjalankan pembuatan batch template dari **Antigravity Remote (Cloud Agent di antigravity.google.com)** agar hasil konsisten 100%, hemat kuota, siap edit otomatis, dan langsung sinkron ke laptop pengguna lewat GitHub.

> **Penting untuk lingkungan Cloud / Linux:**
> Jangan mencoba konek ke PostgreSQL lokal (`backend/`). Database lokal ada di laptop pengguna dan sudah memiliki auto-discovery (`fs.watch` + `syncTemplatesFromDisk`) sehingga setiap folder baru di `frontend/templates/<slug>/` otomatis terdaftar saat pengguna melakukan `git pull`.

---

## Langkah Eksekusi 1 Batch (6 Template)

### 0. Preflight Anti-Looping & Checkpoint (WAJIB Sebelum Mulai)
Jalankan urutan ini **sebelum** membuat file apa pun agar automation tidak pernah looping di batch yang sama dan pengguna selalu memiliki titik rollback aman:
1. **Sinkronkan `main` terbaru dari GitHub:**
   ```bash
   git fetch origin --prune --tags && git checkout main && git pull --ff-only origin main
   ```
2. **Jalankan Preflight Anti-Looping:**
   ```bash
   node automation/batch-gate.mjs preflight
   ```
   - Jika output `ALL_DONE`: laporkan selesai tanpa perubahan baru.
   - Jika output **`OPEN_PR_DETECTED`**: **DILARANG keras** membuat branch baru atau meng-generate ulang batch yang sama! Periksa PR yang sudah terbuka tersebut: jika verifikasinya lengkap dan `MERGEABLE`, langsung **merge PR terbaik** ke `main` (ikuti Langkah 6) dan tutup PR duplikat lainnya beserta branch-nya.
   - Jika output `PREFLIGHT_OK`: lanjut ke langkah berikutnya.
3. **Pastikan Checkpoint Pre-Batch Sudah Ditandai di GitHub:**
   - Jika `checkpoint_pushed=false` pada output preflight, buat dan push Git tag checkpoint **sebelum** memulai batch ini:
     ```bash
     node automation/checkpoint.mjs create --push
     ```
   - Checkpoint ini menandai commit `main` tepat sebelum Batch `<N>` masuk (`checkpoint/pre-batch-<N>`) dan mencatat detailnya di `automation/batch-checkpoints.json`, sehingga pemilik repo bisa membatalkan/menghapus batch ini kapan saja jika hasilnya tidak sesuai.
4. **Tandai Batch Dimulai:**
   ```bash
   node automation/batch-gate.mjs start
   ```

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

### 5. Update Antrean, Katalog Statis & Verifikasi Otomatis
1. Update `automation/templates-100-queue.json`:
   - Set `"status": "done"` dan `"completed_at": "<ISO timestamp>"` pada setiap template yang berhasil selesai di batch ini.
   - Jalankan `node automation/batch-gate.mjs finish` agar `schedule_state` ikut tersinkron.
2. Optimasi aset gambar otomatis (Progressive JPEG + thumbnail katalog `thumb.jpg` + `loading="lazy"`) & rebuild katalog statis agar preview Vercel / server produksi / mode offline selalu cepat & sinkron:
   ```bash
   node automation/optimize-assets.mjs --add-lazy
   node automation/build-static-catalog.mjs
   ```
   *(Catatan: `mark-asset-status.mjs` juga otomatis mengompres file baru setiap kali `ready`/`fallback` dipanggil; `build-static-catalog.mjs` otomatis memakai `thumb.jpg` ~30 KB dan mendeduplikasi URL thumbnail untuk template `placeholder` agar kena browser cache.)*
3. Verifikasi semua file yang baru dibuat:
   - Jalankan `node --check frontend/templates/<slug>/app.js` dan `node --check frontend/templates/<slug>/editor.js` untuk setiap template baru.
   - Pastikan semua 5 file gambar di `frontend/templates/<slug>/assets/` ada dan ukurannya > 5 KB.
   - Pastikan semua `<img>` konten (`groom.jpg`, `bride.jpg`, `gallery-1.jpg`, `gallery-2.jpg`) memakai `loading="lazy" decoding="async"`.
   - Pastikan tidak ada string `✦` dan tidak ada kata `Canva` (case-insensitive di konten teks terlihat) di file `index.html` baru.
   - Pastikan seluruh `::before`/`::after` memakai `pointer-events: none;` dan `#open-invitation` memakai `position: relative; z-index: 10; cursor: pointer;`.

### 6. Commit, Push, WAJIB Auto-Merge ke `main`, & Tandai Checkpoint Berikutnya
> **Kebijakan Pemilik Repo (Disetujui Eksplisit):**
> Setiap batch yang sudah **lulus 100% verifikasi di Langkah 5** **WAJIB langsung di-merge ke `main`** agar automation pada jadwal berikutnya langsung membaca progres terbaru dan **tidak pernah looping di batch yang sama**.

1. **Pastikan Checkpoint Pre-Batch Sudah Ter-Push di GitHub** (jika belum dari Langkah 0):
   ```bash
   node automation/checkpoint.mjs create --push
   ```
   Pastikan `automation/batch-checkpoints.json` ikut ter-stage jika berubah.
2. **Commit pada branch baru** (karena environment cloud umumnya menolak push langsung ke `main` dengan `HTTP 403`):
   - Cek `git status`. Pastikan **tidak** ada file sensitif atau file sementara ikut ter-stage.
   - Buat branch: `git checkout -b feat/templates-batch-<N>`
   - Commit dengan pesan jelas:
     `feat(templates): add batch <N> (<slug1>, <slug2>, ...)`
   - Push branch: `git push -u origin feat/templates-batch-<N>`
3. **Buka Pull Request lalu WAJIB Langsung Auto-Merge ke `main`:**
   ```bash
   gh pr create -R namabayikuu-id/asakisah.id --base main --head feat/templates-batch-<N> \
     --title "feat(templates): add batch <N> (<slug1>, <slug2>, ...)" \
     --body "Ringkasan Batch <N> (<X>/200), status aset AI, dan checkpoint rollback: checkpoint/pre-batch-<N>."

   gh pr merge <PR_NUMBER> -R namabayikuu-id/asakisah.id --merge --delete-branch
   ```
   - **WAJIB gunakan `--merge`** (merge commit, bukan `--squash` / `--rebase`) supaya seluruh 1 batch bisa dihapus/dibatalkan secara utuh cukup dengan 1 perintah `git revert -m 1 <merge_commit>`.
   - Jika `gh pr merge` gagal karena pembatasan GraphQL (`HTTP 403`), gunakan fallback REST API:
     ```bash
     gh api -X PUT repos/namabayikuu-id/asakisah.id/pulls/<PR_NUMBER>/merge -f merge_method=merge
     ```
4. **Sinkronkan `main` & Tandai Checkpoint untuk Batch Berikutnya (`pre-batch-<N+1>`):**
   ```bash
   git fetch origin --prune --tags && git checkout main && git pull --ff-only origin main
   node automation/checkpoint.mjs create --push --no-file
   ```
   Perintah `--no-file` membuat dan mendorong Git tag `checkpoint/pre-batch-<N+1>` tepat pada commit `main` hasil merge Batch `<N>` (tanpa meninggalkan file kotor di working tree), sehingga checkpoint aman sudah siap sebelum Batch `<N+1>` dimulai.
5. **Laporan Akhir (Bahasa Indonesia):**
   Sertakan: daftar 6 template yang dibuat, progres terbaru (`X/200`), URL PR yang sudah **MERGED**, hash `merge_commit`, tag checkpoint sebelum batch (`checkpoint/pre-batch-<N>`) & tag checkpoint untuk batch berikutnya (`checkpoint/pre-batch-<N+1>`), serta perintah 1 baris untuk rollback jika pengguna ingin membatalkan batch tersebut.

---

## Panduan Rollback / Penghapusan Batch (Jika Merge atau Template Salah)
Setiap batch selalu ditandai dengan Git tag `checkpoint/pre-batch-<N>` pada commit `main` tepat sebelum batch tersebut di-merge, serta dicatat di `automation/batch-checkpoints.json`.

- **Lihat daftar checkpoint & info rollback:**
  ```bash
  node automation/checkpoint.mjs list
  node automation/checkpoint.mjs rollback-info pre-batch-<N>
  ```
- **Opsi 1 — Rollback aman (disarankan, tanpa force-push):**
  Batalkan 1 merge commit batch tertentu di `main`:
  ```bash
  git checkout main && git pull origin main
  git revert -m 1 <MERGE_COMMIT_SHA>
  git push origin main
  ```
- **Opsi 2 — Kembali penuh ke titik checkpoint tertentu (hard reset ke tag):**
  ```bash
  git fetch origin --tags
  git checkout main
  git reset --hard checkpoint/pre-batch-<N>
  ```
  *(Jika ingin mendorong reset penuh ke GitHub, lakukan manual dengan `git push --force-with-lease origin main` setelah memastikan tidak ada commit lain setelahnya yang ingin dipertahankan.)*

# Orvia Invitation — Remote Hero Decoration Upgrade Playbook (Nano Banana)

Gunakan panduan ini untuk **automation berkala di Antigravity Remote** guna mengganti dekorasi cover (`hero-bg.jpg`) pada seluruh template yang masih berstatus `placeholder` menjadi artwork unik 9:16 berkualitas tinggi dari **Nano Banana**, **tanpa mengubah HTML/CSS/JS** dan **tanpa menyentuh foto pengantin (`groom.jpg`, `bride.jpg`, `gallery-*.jpg`)**.

> **Fokus & Prioritas Otomatis (`hero-upgrade-gate.mjs`):**
> Urutan upgrade otomatis diprioritaskan dari dekorasi yang paling jomplang secara visual terlebih dahulu:
> 1. **Ulang Tahun** (Safari Kids, Sweet 17, Milestone Gold, Celebration Gala)
> 2. **Khitanan & Aqiqah**
> 3. **Lamaran**
> 4. **Floral** → **Modern** → **Luxury** → **Islami / Minimalis** → **Tradisional**

---

## Prompt 1 Baris untuk Jadwal Antigravity Remote
```text
Jalankan 1 batch upgrade dekorasi hero-bg.jpg mengikuti seluruh aturan di repo asakisah.id/automation/HERO_UPGRADE_PLAYBOOK.md, lalu commit, push, dan merge ke main.
```

---

## Langkah Eksekusi 1 Batch Upgrade Dekorasi (Default: 6 Template)

### 0. Preflight Anti-Looping & Checkpoint (WAJIB Sebelum Generate)
1. **Sinkronkan `main` terbaru dari GitHub:**
   ```bash
   git fetch origin --prune --tags && git checkout main && git pull --ff-only origin main
   ```
2. **Jalankan Preflight Hero Upgrade:**
   ```bash
   node automation/hero-upgrade-gate.mjs preflight --limit 6
   ```
   - Jika output **`ALL_HEROES_UPGRADED`**: seluruh template sudah memiliki dekorasi `hero-bg.jpg` unik (`remaining=0`). Laporkan selesai tanpa perubahan baru.
   - Jika output **`OPEN_PR_DETECTED`**: **DILARANG** membuat branch baru atau generate ulang! Periksa PR terbuka tersebut; jika verifikasinya lengkap dan `MERGEABLE`, langsung merge ke `main` dengan `--merge --delete-branch`.
   - Jika output **`HERO_PREFLIGHT_OK`**: lanjut ke langkah berikutnya.
3. **Pastikan Checkpoint Pre-Batch Sudah Ter-Push:**
   - Jika `checkpoint_pushed=false` pada output preflight, jalankan:
     ```bash
     node automation/hero-upgrade-gate.mjs checkpoint --push
     ```

### 1. Ambil Daftar Target Batch & Prompt Siap Pakai
Jalankan perintah berikut untuk mendapatkan maksimal **6 template** prioritas tertinggi beserta `prompt` Nano Banana 9:16 yang sudah disesuaikan kategori, warna (`primary_color`, `accent_color`), dan motif masing-masing:
```bash
node automation/hero-upgrade-gate.mjs next --limit 6
```

### 2. Generate Dekorasi `hero-bg.jpg` via Nano Banana (Sekuensial & Hemat Kuota)
**WAJIB generate 1 per 1 (sekuensial, JANGAN paralel)** memakai tool `generate_image` (`AspectRatio: "9:16"`):
- Gunakan `prompt` dari output `hero-upgrade-gate.mjs next` (dipastikan **tanpa teks, tanpa huruf, tanpa angka, tanpa orang/wajah, tanpa watermark, tanpa logo**, dengan ruang kosong bersih di tengah untuk teks undangan).
- Setelah setiap gambar **berhasil** di-generate:
  1. Salin file hasil generate ke `frontend/templates/<slug>/assets/hero-bg.jpg`.
  2. Jalankan perintah berikut agar status di `asset-status.json` berubah menjadi **`custom_ready`**, gambar otomatis terkompres Progressive JPEG (`1080×1920`), dan thumbnail katalog `assets/thumb.jpg` (~30–55 KB) otomatis terbentuk:
     ```bash
     node automation/mark-asset-status.mjs ready <slug> hero-bg.jpg custom_ready
     ```
- **ATURAN WAJIB ANTI-HILANG PROGRES SAAT KENA LIMIT (`resource_exhausted` / HTTP 429):**
  - **Jika gambar ke-1 langsung kena limit (0 gambar berhasil):**
    **STOP bersih!** Jangan membuat branch baru, jangan membuat commit/PR kosong. Laporkan status `QUOTA_EXHAUSTED` + sisa template agar jadwal cron berikutnya otomatis mencoba lagi saat kuota reset.
  - **Jika kena limit di tengah batch (misalnya sudah berhasil 2, 3, atau 4 gambar lalu gambar berikutnya kena 429):**
    **JANGAN dibatalkan dan JANGAN dibuang!** Langsung hentikan loop generate, lalu lanjutkan ke **Langkah 3 & 4** untuk memverifikasi, commit, push, dan merge semua template yang sudah berhasil di-upgrade pada sesi ini agar progres tersimpan permanen di `main`.

### 3. Optimasi Katalog & Verifikasi Otomatis
Jalankan hanya jika minimal **1 template** berhasil di-upgrade pada Langkah 2:
```bash
node automation/optimize-assets.mjs
node automation/build-static-catalog.mjs
```
Lalu verifikasi setiap `<slug>` yang baru di-upgrade:
- `frontend/templates/<slug>/assets/hero-bg.jpg` ada dan ukurannya `> 5 KB` (format JPEG valid).
- `frontend/templates/<slug>/assets/thumb.jpg` ada dan ukurannya `> 5 KB`.
- `frontend/templates/<slug>/asset-status.json` memiliki `"hero-bg.jpg": { "status": "custom_ready", ... }`.
- `frontend/templates-catalog.json` sudah mengarah ke `templates/<slug>/assets/thumb.jpg` (bukan lagi URL thumbnail fallback).
- Pastikan **tidak ada** file HTML/CSS/JS yang rusak atau file sementara ikut ter-stage.

### 4. Commit, Push, WAJIB Auto-Merge ke `main`, & Checkpoint Berikutnya
> **Kebijakan Pemilik Repo (Disetujui Eksplisit):**
> Setiap batch upgrade dekorasi yang **lulus 100% verifikasi di Langkah 3** **WAJIB langsung di-merge ke `main`** dengan `--merge` agar progres langsung masuk ke produksi (`deploy.yml`) dan jadwal berikutnya tidak pernah mengulang slug yang sama.

1. Buat branch baru sesuai `next_hero_batch` (`<N>`):
   ```bash
   git checkout -b feat/hero-upgrade-batch-<N>
   ```
2. Stage hanya file milik template yang di-upgrade + `frontend/templates-catalog.json`, lalu commit:
   ```bash
   git add frontend/templates-catalog.json frontend/templates/<slug1> ...
   git commit -m "feat(assets): upgrade hero-bg batch <N> (<slug1>, <slug2>, ...)"
   git push -u origin feat/hero-upgrade-batch-<N>
   ```
3. Buka Pull Request lalu langsung merge dengan `--merge --delete-branch`:
   ```bash
   gh pr create -R namabayikuu-id/asakisah.id --base main --head feat/hero-upgrade-batch-<N> \
     --title "feat(assets): upgrade hero-bg batch <N> (<slug1>, <slug2>, ...)" \
     --body "Upgrade dekorasi hero-bg.jpg Nano Banana (9:16) batch <N>. Progres terbaru: <ready>/<total> (sisa <remaining>). Rollback checkpoint: checkpoint/pre-hero-batch-<N>."

   gh pr merge <PR_NUMBER> -R namabayikuu-id/asakisah.id --merge --delete-branch
   ```
   *(Jika `gh pr merge` gagal karena GraphQL 403, pakai fallback REST: `gh api -X PUT repos/namabayikuu-id/asakisah.id/pulls/<PR_NUMBER>/merge -f merge_method=merge`.)*
4. Sinkronkan `main` dan pasang checkpoint tag untuk batch berikutnya (`checkpoint/pre-hero-batch-<N+1>`):
   ```bash
   git fetch origin --prune --tags && git checkout main && git pull --ff-only origin main
   node automation/hero-upgrade-gate.mjs checkpoint --push
   ```

### 5. Laporan Akhir (Bahasa Indonesia)
Sertakan:
- Daftar template yang berhasil di-upgrade (`custom_ready`) + apakah kena limit di tengah batch (parsial) atau penuh 6/6.
- Progres terbaru (`ready/total`, sisa `remaining` template placeholder).
- URL PR yang sudah **MERGED** dan hash `merge_commit`.
- Tag checkpoint sebelum batch (`checkpoint/pre-hero-batch-<N>`) & sesudah batch (`checkpoint/pre-hero-batch-<N+1>`).
- Perintah rollback 1 baris:
  ```bash
  git checkout main && git pull origin main && git revert -m 1 <MERGE_COMMIT_SHA> && git push origin main
  ```

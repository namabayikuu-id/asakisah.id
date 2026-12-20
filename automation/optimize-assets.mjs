#!/usr/bin/env node
/**
 * Automated Image Compression & Catalog Thumbnail Generator for Orvia Invitation
 *
 * Features:
 * - Deterministically compresses JPEGs in frontend/assets/template-packs/ and
 *   frontend/templates/<slug>/assets/ to Progressive JPEG (quality 78, stripped metadata)
 *   using SHA-256 deduplication so pack-reused assets keep identical hashes.
 * - Embeds a marker comment ("orvia-opt-v1") so re-running is 100% idempotent
 *   with zero generational quality loss.
 * - Generates lightweight 480px catalog thumbnails (assets/thumb.jpg, ~25-45 KB)
 *   for templates with unique/fallback-source heroes (skipping placeholder-only templates
 *   so catalog & storefront deduplicate placeholder URLs into a single browser cache entry).
 * - Optionally adds loading="lazy" decoding="async" to template <img> tags (--add-lazy).
 *
 * Usage:
 *   node automation/optimize-assets.mjs                 # Optimize all packs + templates + thumbs
 *   node automation/optimize-assets.mjs --slug <slug>   # Optimize one template + its thumb
 *   node automation/optimize-assets.mjs --file <path>   # Optimize one image file in-place
 *   node automation/optimize-assets.mjs --add-lazy      # Also ensure lazy loading in template HTMLs
 *   node automation/optimize-assets.mjs --json          # Print JSON summary at end
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const FRONTEND_DIR = path.join(ROOT, 'frontend');
const TEMPLATES_DIR = path.join(FRONTEND_DIR, 'templates');
const PACKS_DIR = path.join(FRONTEND_DIR, 'assets', 'template-packs');
const ASSET_PACKS_JSON = path.join(__dirname, 'asset-packs.json');

const args = process.argv.slice(2);
const flagValue = (flag) => {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : null;
};
const singleSlug = flagValue('--slug');
const singleFile = flagValue('--file');
const addLazy = args.includes('--add-lazy');
const jsonOut = args.includes('--json');

const PY_SCRIPT = String.raw`
import hashlib, io, json, os, sys
from PIL import Image, ImageOps

OPT_MARKER = b'orvia-opt-v1'
THUMB_MARKER = b'orvia-thumb-v1'

SLOT_MAX = {
    'hero-bg.jpg': (1080, 1920),
    'groom.jpg': (900, 1200),
    'bride.jpg': (900, 1200),
    'gallery-1.jpg': (1200, 900),
    'gallery-2.jpg': (1200, 900),
}

def detect_marker(raw_bytes):
    # Quick scan in JPEG comment segments near start/end without full parse overhead
    return OPT_MARKER in raw_bytes[:4096] or THUMB_MARKER in raw_bytes[:4096]

def compress_jpeg_bytes(raw_bytes, filename, quality=78):
    if detect_marker(raw_bytes):
        return raw_bytes, False
    try:
        im = Image.open(io.BytesIO(raw_bytes))
        im = ImageOps.exif_transpose(im)
        if im.mode not in ('RGB', 'L'):
            im = im.convert('RGB')
        elif im.mode == 'L':
            im = im.convert('RGB')

        base = os.path.basename(filename).lower()
        max_w, max_h = SLOT_MAX.get(base, (1400, 1400))
        w, h = im.size
        if w > max_w or h > max_h:
            im.thumbnail((max_w, max_h), Image.Resampling.LANCZOS)

        buf = io.BytesIO()
        im.save(
            buf,
            format='JPEG',
            quality=quality,
            optimize=True,
            progressive=True,
            subsampling='4:2:0',
            comment=OPT_MARKER,
        )
        out = buf.getvalue()
        # Keep original if compression did not shrink or unexpectedly too small (<5KB)
        if len(out) < 5120 or len(out) >= len(raw_bytes):
            return raw_bytes, False
        return out, True
    except Exception:
        return raw_bytes, False

def generate_thumb(src_path, dst_path, width=480, quality=74):
    try:
        if os.path.exists(dst_path):
            if os.path.getmtime(dst_path) + 1.0 >= os.path.getmtime(src_path):
                with open(dst_path, 'rb') as f:
                    head = f.read(4096)
                if THUMB_MARKER in head:
                    return 'skipped', os.path.getsize(dst_path)

        with open(src_path, 'rb') as f:
            im = Image.open(io.BytesIO(f.read()))
            im = ImageOps.exif_transpose(im)
            if im.mode != 'RGB':
                im = im.convert('RGB')
            w, h = im.size
            if w > width:
                new_h = max(1, round(h * (width / float(w))))
                im = im.resize((width, new_h), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            im.save(
                buf,
                format='JPEG',
                quality=quality,
                optimize=True,
                progressive=True,
                subsampling='4:2:0',
                comment=THUMB_MARKER,
            )
            out = buf.getvalue()
            with open(dst_path, 'wb') as out_f:
                out_f.write(out)
            # Ensure thumb mtime >= src mtime
            src_m = os.path.getmtime(src_path)
            dst_m = os.path.getmtime(dst_path)
            if dst_m < src_m:
                os.utime(dst_path, (src_m + 1, src_m + 1))
            return 'created', len(out)
    except Exception as e:
        return f'error:{e}', 0

payload = json.loads(sys.stdin.read())
files = payload.get('files', [])
thumb_jobs = payload.get('thumb_jobs', [])
stale_thumbs = payload.get('stale_thumbs', [])

# Deterministic SHA-256 cache so identical images across packs & templates yield identical bytes
cache = {}
before_bytes = 0
after_bytes = 0
optimized_count = 0
skipped_count = 0

for fp in files:
    if not os.path.isfile(fp):
        continue
    with open(fp, 'rb') as f:
        raw = f.read()
    orig_len = len(raw)
    before_bytes += orig_len
    base = os.path.basename(fp).lower()
    max_spec = SLOT_MAX.get(base, (1400, 1400))
    cache_key = (hashlib.sha256(raw).hexdigest(), max_spec)
    if cache_key in cache:
        out_bytes, changed = cache[cache_key]
    else:
        out_bytes, changed = compress_jpeg_bytes(raw, fp)
        cache[cache_key] = (out_bytes, changed)
    if changed:
        with open(fp, 'wb') as f:
            f.write(out_bytes)
        after_bytes += len(out_bytes)
        optimized_count += 1
    else:
        after_bytes += orig_len
        skipped_count += 1

thumbs_created = 0
thumbs_skipped = 0
thumbs_removed = 0
thumbs_bytes = 0

for stale in stale_thumbs:
    if os.path.isfile(stale):
        os.remove(stale)
        thumbs_removed += 1

for job in thumb_jobs:
    status, sz = generate_thumb(job['src'], job['dst'])
    thumbs_bytes += sz
    if status == 'created':
        thumbs_created += 1
    elif status == 'skipped':
        thumbs_skipped += 1

print(json.dumps({
    'files_scanned': len(files),
    'files_optimized': optimized_count,
    'files_skipped': skipped_count,
    'before_bytes': before_bytes,
    'after_bytes': after_bytes,
    'saved_bytes': before_bytes - after_bytes,
    'thumbs_created': thumbs_created,
    'thumbs_skipped': thumbs_skipped,
    'thumbs_removed': thumbs_removed,
    'thumbs_bytes': thumbs_bytes,
}))
`;

function collectFallbackHeroTargets() {
  const targets = new Set();
  if (!fs.existsSync(ASSET_PACKS_JSON)) return targets;
  try {
    const doc = JSON.parse(fs.readFileSync(ASSET_PACKS_JSON, 'utf8'));
    const sources = doc.fallback_hero_sources || {};
    for (const rel of Object.values(sources)) {
      const m = String(rel || '').match(/frontend\/templates\/([^/]+)\/assets\/hero-bg\.jpg$/i);
      if (m) targets.add(m[1]);
    }
  } catch {
    // ignore malformed asset-packs.json
  }
  return targets;
}

function readHeroStatus(templateDir) {
  const p = path.join(templateDir, 'asset-status.json');
  if (!fs.existsSync(p)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    return parsed?.assets?.['hero-bg.jpg'] || null;
  } catch {
    return null;
  }
}

function collectJpegsInDir(dirPath) {
  const out = [];
  if (!fs.existsSync(dirPath)) return out;
  const walk = (d, depth = 0) => {
    if (depth > 3) return;
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile() && /\.jpe?g$/i.test(entry.name) && entry.name.toLowerCase() !== 'thumb.jpg') {
        out.push(full);
      }
    }
  };
  walk(dirPath);
  return out;
}

function findPrimaryHeroForThumb(templateDir) {
  const preferred = [
    'assets/hero-bg.jpg',
    'assets/hero-bg.png',
    'assets/hero-bg.webp',
    'assets/cover.jpg',
    'assets/hero.jpg',
    'assets/gallery-1.jpg'
  ];
  for (const rel of preferred) {
    const fp = path.join(templateDir, rel);
    if (fs.existsSync(fp)) return fp;
  }
  const candidates = [];
  const walk = (dirPath, depth = 0) => {
    if (depth > 3) return;
    let entries;
    try {
      entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
      } else if (entry.isFile() && /\.(jpe?g|webp|png)$/i.test(entry.name) && entry.name.toLowerCase() !== 'thumb.jpg') {
        try {
          const stat = fs.statSync(fullPath);
          const lower = entry.name.toLowerCase();
          const isBadName =
            /(favicon|logo|icon|bank|bca|bri|bni|mandiri|dana|ovo|gopay|qris|qr-|whatsapp|instagram|avatar|^(bl|br|tl|tr|bar|top|bottom)\.)/i.test(
              lower
            );
          let score = 100;
          if (/(hero|cover|bg|background|banner|sampul)/i.test(lower)) score += 60;
          else if (/(gallery|couple|bride|groom|mempelai|photo)/i.test(lower)) score += 40;
          if (stat.size >= 40000) score += 35;
          else if (stat.size >= 15000) score += 20;
          else if (stat.size < 4000) score -= 45;
          if (isBadName) score -= 80;
          candidates.push({ fullPath, score, size: stat.size });
        } catch {
          // ignore
        }
      }
    }
  };
  walk(templateDir);
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score || b.size - a.size);
  return candidates[0].fullPath;
}

function ensureLazyImagesInTemplates(slugs) {
  let htmlUpdated = 0;
  let imgsUpdated = 0;
  for (const slug of slugs) {
    const indexPath = path.join(TEMPLATES_DIR, slug, 'index.html');
    if (!fs.existsSync(indexPath)) continue;
    const orig = fs.readFileSync(indexPath, 'utf8');
    let count = 0;
    const updated = orig.replace(/<img\b([^>]*)>/gi, (full, attrs) => {
      // Only touch local asset images (groom, bride, gallery, etc.) and skip lightbox preview shell
      if (/lightbox-img/i.test(attrs)) return full;
      let nextAttrs = attrs;
      let modified = false;
      if (!/\bloading\s*=/i.test(nextAttrs)) {
        nextAttrs = nextAttrs.replace(/\s*\/?$/, ' loading="lazy"$&');
        modified = true;
      }
      if (!/\bdecoding\s*=/i.test(nextAttrs)) {
        nextAttrs = nextAttrs.replace(/\s*\/?$/, ' decoding="async"$&');
        modified = true;
      }
      if (modified) {
        count += 1;
        return `<img${nextAttrs}>`;
      }
      return full;
    });
    if (count > 0 && updated !== orig) {
      fs.writeFileSync(indexPath, updated, 'utf8');
      htmlUpdated += 1;
      imgsUpdated += count;
    }
  }
  return { htmlUpdated, imgsUpdated };
}

function runPythonOptimizer(payload) {
  const pyBins = ['python3', 'python'];
  for (const bin of pyBins) {
    const check = spawnSync(bin, ['-c', 'import PIL'], { stdio: 'ignore' });
    if (check.status !== 0) continue;
    const res = spawnSync(bin, ['-c', PY_SCRIPT], {
      input: JSON.stringify(payload),
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024
    });
    if (res.status !== 0) {
      throw new Error(res.stderr || `Optimizer exited with code ${res.status}`);
    }
    return JSON.parse(res.stdout.trim());
  }
  return null;
}

function main() {
  const files = [];
  const thumbJobs = [];
  const staleThumbs = [];
  const fallbackTargets = collectFallbackHeroTargets();

  if (singleFile) {
    const resolved = path.resolve(ROOT, singleFile);
    if (fs.existsSync(resolved) && /\.jpe?g$/i.test(resolved)) {
      files.push(resolved);
    }
  } else {
    const slugs = singleSlug
      ? [singleSlug]
      : fs
          .readdirSync(TEMPLATES_DIR, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => d.name)
          .sort();

    if (!singleSlug && fs.existsSync(PACKS_DIR)) {
      files.push(...collectJpegsInDir(PACKS_DIR));
    }

    for (const slug of slugs) {
      const templateDir = path.join(TEMPLATES_DIR, slug);
      if (!fs.existsSync(templateDir)) continue;
      const assetsDir = path.join(templateDir, 'assets');
      if (fs.existsSync(assetsDir)) {
        files.push(...collectJpegsInDir(assetsDir));
      } else {
        files.push(...collectJpegsInDir(templateDir));
      }

      // Decide thumbnail generation:
      // Generate assets/thumb.jpg for non-placeholder templates & all fallback target templates.
      // Remove any stale assets/thumb.jpg in placeholder templates (they share the fallback thumb URL).
      const heroInfo = readHeroStatus(templateDir);
      const isPlaceholderHero =
        heroInfo?.status === 'placeholder' &&
        Boolean(heroInfo?.source_fallback) &&
        !fallbackTargets.has(slug);

      const thumbPath = path.join(assetsDir, 'thumb.jpg');
      if (isPlaceholderHero) {
        if (fs.existsSync(thumbPath)) staleThumbs.push(thumbPath);
      } else {
        const heroSrc = findPrimaryHeroForThumb(templateDir);
        if (heroSrc) {
          fs.mkdirSync(assetsDir, { recursive: true });
          thumbJobs.push({ src: heroSrc, dst: thumbPath });
        }
      }
    }

    if (addLazy) {
      const lazyStats = ensureLazyImagesInTemplates(slugs);
      if (!jsonOut) {
        console.log(
          `[optimize-assets] Lazy-loading updated: ${lazyStats.htmlUpdated} templates (${lazyStats.imgsUpdated} <img> tags)`
        );
      }
    }
  }

  const result = runPythonOptimizer({ files, thumb_jobs: thumbJobs, stale_thumbs: staleThumbs });
  if (!result) {
    console.warn('[optimize-assets] Skipped: Python3 + Pillow (PIL) not available in this environment.');
    process.exit(0);
  }

  if (jsonOut) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const mb = (b) => `${(b / (1024 * 1024)).toFixed(2)} MB`;
  const pct = result.before_bytes > 0 ? ((result.saved_bytes / result.before_bytes) * 100).toFixed(1) : '0.0';
  console.log(
    `[optimize-assets] Scanned=${result.files_scanned} Optimized=${result.files_optimized} Skipped=${result.files_skipped} | ${mb(result.before_bytes)} -> ${mb(result.after_bytes)} (saved ${mb(result.saved_bytes)} / -${pct}%) | Thumbs: created=${result.thumbs_created}, skipped=${result.thumbs_skipped}, removed=${result.thumbs_removed} (${mb(result.thumbs_bytes)})`
  );
}

main();

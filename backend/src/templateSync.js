import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pool } from './db.js';

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REMOVED_LEGACY_TEMPLATE_SLUGS = new Set([
  'adat-sunda', 'batak-merah', 'betawi-minang', 'chinese-java',
  'dayak-kalbar', 'java-yumna', 'jawa-x-betawi', 'maroon-aceh',
  'melayu-padang', 'songket', 'sunda-minang', 'sunda-x-aceh'
]);
const STUDIO_SCRIPT_VERSION = '20261208-01';
const ALLOWED_EVENT_TYPES = new Set(['pernikahan', 'aqiqah', 'ulang_tahun']);
const ALLOWED_CATEGORIES = new Set(['Adat', 'Classic', 'Luxury', 'Game 2D', 'Game 3D', 'Religion']);
const ALLOWED_BUNDLE_EXTS = new Set([
  '.html', '.css', '.js', '.json', '.jpg', '.jpeg', '.png', '.webp', '.svg', '.gif', '.woff', '.woff2', '.mp3', '.ogg'
]);

let lastSyncAt = 0;
let activeSyncPromise = null;
let watcherInstance = null;
let watchDebounceTimer = null;

function titleFromSlug(slug) {
  return String(slug || '')
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function normalizeHexColor(value, fallback) {
  const raw = String(value || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(raw)) return raw.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`.toLowerCase();
  }
  return fallback;
}

function inferEventType(text) {
  const hay = String(text || '').toLowerCase();
  if (/(aqiqah|akikah|khitan|sunat)/.test(hay)) return 'aqiqah';
  if (/(birthday|ulang tahun|sweet17|sweet seventeen)/.test(hay)) return 'ulang_tahun';
  return 'pernikahan';
}

function inferCategory(text) {
  const hay = String(text || '').toLowerCase();
  if (/(game-3d|game 3d)/.test(hay)) return 'Game 3D';
  if (/(game-2d|game 2d|pixel-quest|voxel-craft|citampi|8-bit|16-bit)/.test(hay)) return 'Game 2D';
  if (/(islami|religion|syar|maroko|arabesque|madinah|andalusia|ramadhan|masjid|mosque|kristen|natal|hindu|buddha)/.test(hay)) return 'Religion';
  if (/(luxury|royal|velvet|diamond|champagne|marble|art deco|noir|gatsby)/.test(hay)) return 'Luxury';
  if (/(adat|tradisional|jawa|bali|minang|sunda|bugis|palembang|toraja|batak|aceh|jogja|solo|imlek|dragon|phoenix|jade|ming|banjar|sasak|cirebon|melayu|betawi|sumba|papua|dayak|minahasa|maluku|lampung|keraton|songket|batik|wayang)/.test(hay)) {
    return 'Adat';
  }
  return 'Classic';
}

function extractHtmlMeta(html, slug) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = titleMatch
    ? titleMatch[1].replace(/\s+/g, ' ').replace(/\s*[—|–-]\s*(undangan|invitation|digital).*$/i, '').trim()
    : '';
  const descMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i);
  const themeColorMatch = html.match(/<meta[^>]+name=["']theme-color["'][^>]+content=["']([^"']+)["']/i);
  const name = (rawTitle && rawTitle.length >= 2 ? rawTitle : titleFromSlug(slug)).slice(0, 160);
  const description = (descMatch?.[1]?.trim() || `Template undangan digital ${name} siap diedit penuh di Design Studio.`).slice(0, 500);
  return {
    name,
    description,
    themeColor: themeColorMatch?.[1] || null
  };
}

function extractCssColors(templateDir) {
  const candidates = ['styles.css', 'style.css', 'main.css'];
  for (const file of candidates) {
    const filePath = path.join(templateDir, file);
    if (!fs.existsSync(filePath)) continue;
    try {
      const css = fs.readFileSync(filePath, 'utf8').slice(0, 12000);
      const primary = css.match(/--(?:primary|bg|brand|main-bg|crimson|theme-primary)[^:]*:\s*(#[0-9a-f]{3,6})/i)?.[1];
      const accent = css.match(/--(?:accent|gold|secondary|highlight|theme-accent)[^:]*:\s*(#[0-9a-f]{3,6})/i)?.[1];
      return { primary, accent };
    } catch {
      // ignore unreadable CSS
    }
  }
  return {};
}

function readTemplateManifest(templateDir, slug) {
  const manifestPath = path.join(templateDir, 'template.json');
  let manifest = {};
  if (fs.existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        manifest = parsed;
      }
    } catch {
      // fallback to inferred metadata if template.json is malformed
    }
  }

  let html = '';
  try {
    html = fs.readFileSync(path.join(templateDir, 'index.html'), 'utf8');
  } catch {
    html = '';
  }

  const htmlMeta = extractHtmlMeta(html, slug);
  const cssColors = extractCssColors(templateDir);

  const name = String(manifest.name || htmlMeta.name || titleFromSlug(slug)).trim().slice(0, 160);
  const rawKey = String(manifest.template_key || manifest.templateKey || slug)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72) || slug.toUpperCase();

  const rawEventType = String(manifest.event_type || manifest.eventType || '').trim().toLowerCase();
  const eventType = ALLOWED_EVENT_TYPES.has(rawEventType)
    ? rawEventType
    : inferEventType(`${slug} ${name} ${manifest.category || ''} ${htmlMeta.description}`);

  const rawCategory = String(manifest.category || '').trim();
  const category = ALLOWED_CATEGORIES.has(rawCategory)
    ? rawCategory
    : inferCategory(`${slug} ${name} ${manifest.motifs || ''} ${htmlMeta.description}`);

  const description = String(manifest.description || htmlMeta.description).trim().slice(0, 500);
  const primaryColor = normalizeHexColor(
    manifest.primary_color || manifest.primaryColor || htmlMeta.themeColor || cssColors.primary,
    '#1f2937'
  );
  const accentColor = normalizeHexColor(
    manifest.accent_color || manifest.accentColor || cssColors.accent,
    '#e6ff66'
  );
  const fontPair = String(manifest.font_pair || manifest.fontPair || 'Cormorant Garamond + Plus Jakarta Sans')
    .trim()
    .slice(0, 120);
  const parsedPrice = Number(manifest.base_price ?? manifest.basePrice ?? 175000);
  const basePrice = Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 175000;
  const rawStatus = String(manifest.status || 'published').trim().toLowerCase();
  const status = ['draft', 'published', 'archived'].includes(rawStatus) ? rawStatus : 'published';
  const isFeatured = Boolean(manifest.is_featured ?? manifest.isFeatured ?? false);

  return {
    templateKey: rawKey,
    name,
    slug,
    eventType,
    category,
    description,
    primaryColor,
    accentColor,
    fontPair,
    basePrice,
    status,
    isFeatured
  };
}

export function ensureTemplateEditable(templatesDir, slug, displayName) {
  const templateDir = path.join(templatesDir, slug);
  const indexPath = path.join(templateDir, 'index.html');
  const editorPath = path.join(templateDir, 'editor.js');
  if (!fs.existsSync(indexPath)) return { wired: false, createdEditor: false, patchedHtml: false };

  let createdEditor = false;
  let patchedHtml = false;
  const safeName = String(displayName || titleFromSlug(slug)).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

  let hasStudioLoader = false;
  if (fs.existsSync(editorPath)) {
    try {
      const existingEditor = fs.readFileSync(editorPath, 'utf8');
      hasStudioLoader = existingEditor.includes('__CANVA_STUDIO_ACTIVE__') || existingEditor.includes('canva-studio.js');
    } catch {
      hasStudioLoader = false;
    }
  }

  if (!hasStudioLoader) {
    const loaderSource = `(() => {\n  window.__CANVA_STUDIO_ACTIVE__ = true;\n  window.CANVA_STUDIO_CONFIG = { slug: '${slug}', name: '${safeName}' };\n  if (document.querySelector('script[data-canva-studio]')) return;\n  const script = document.createElement('script');\n  script.src = '../canva-studio.js?v=20261204-01';\n  script.dataset.canvaStudio = 'true';\n  document.head.appendChild(script);\n})();\n`;
    fs.writeFileSync(editorPath, loaderSource, 'utf8');
    createdEditor = true;
  }

  try {
    const html = fs.readFileSync(indexPath, 'utf8');
    const hasEditorScript = /<script[^>]+src=["'](?:\.\/)?editor\.js(?:\?[^"']*)?["']/i.test(html)
      || /<script[^>]+src=["']\.\.\/canva-studio\.js(?:\?[^"']*)?["']/i.test(html);
    if (!hasEditorScript) {
      const snippet = `  <script src="editor.js?v=${STUDIO_SCRIPT_VERSION}"></script>\n  <script src="../workspace-assets.js?v=20261202-01"></script>\n`;
      const updatedHtml = /<\/body>/i.test(html)
        ? html.replace(/<\/body>/i, `${snippet}</body>`)
        : `${html}\n${snippet}`;
      fs.writeFileSync(indexPath, updatedHtml, 'utf8');
      patchedHtml = true;
    }
  } catch {
    // ignore HTML patch failure
  }

  return { wired: true, createdEditor, patchedHtml };
}

export function listTemplateSlugsOnDisk(templatesDir) {
  if (!fs.existsSync(templatesDir)) return [];
  const entries = fs.readdirSync(templatesDir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && SLUG_REGEX.test(entry.name) && !REMOVED_LEGACY_TEMPLATE_SLUGS.has(entry.name))
    .map((entry) => entry.name)
    .filter((slug) => fs.existsSync(path.join(templatesDir, slug, 'index.html')))
    .sort();
}

export function getTemplateThumbnailUrl(templatesDir, slug) {
  if (!slug || !SLUG_REGEX.test(slug)) return null;
  const templateDir = path.join(templatesDir, slug);
  if (!fs.existsSync(templateDir)) return null;

  const encodeRelPath = (targetSlug, rel, fullPath) => {
    const encoded = `templates/${encodeURIComponent(targetSlug)}/${rel.split('/').map(encodeURIComponent).join('/')}`;
    try {
      const mtime = Math.floor(fs.statSync(fullPath).mtimeMs);
      return `${encoded}?v=${mtime}`;
    } catch {
      return encoded;
    }
  };

  const resolveBestThumbInDir = (dirPath, targetSlug) => {
    const thumbPath = path.join(dirPath, 'assets/thumb.jpg');
    const heroPath = path.join(dirPath, 'assets/hero-bg.jpg');
    if (fs.existsSync(thumbPath)) {
      try {
        const thumbMtime = fs.statSync(thumbPath).mtimeMs;
        const heroMtime = fs.existsSync(heroPath) ? fs.statSync(heroPath).mtimeMs : 0;
        if (thumbMtime + 1000 >= heroMtime) {
          return encodeRelPath(targetSlug, 'assets/thumb.jpg', thumbPath);
        }
      } catch {
        return encodeRelPath(targetSlug, 'assets/thumb.jpg', thumbPath);
      }
    }
    if (fs.existsSync(heroPath)) {
      return encodeRelPath(targetSlug, 'assets/hero-bg.jpg', heroPath);
    }
    return null;
  };

  // Prioritize rendered multi-screen showcase collage thumbnail when present
  const showcasePath = path.join(templateDir, 'assets/showcase-thumb.jpg');
  if (fs.existsSync(showcasePath)) {
    return encodeRelPath(slug, 'assets/showcase-thumb.jpg', showcasePath);
  }

  // Deduplicate placeholder thumbnails so browser caches 1 shared thumbnail across placeholder cards
  const statusDoc = readTemplateAssetStatus(templateDir);
  const heroMeta = statusDoc?.assets?.['hero-bg.jpg'];
  if (heroMeta?.status === 'placeholder' && heroMeta?.source_fallback) {
    const m = String(heroMeta.source_fallback).match(/frontend\/templates\/([^/]+)\/assets\/hero-bg\.jpg$/i);
    if (m && m[1] !== slug) {
      const fallbackSlug = m[1];
      const fallbackDir = path.resolve(templatesDir, fallbackSlug);
      const sharedUrl = resolveBestThumbInDir(fallbackDir, fallbackSlug);
      if (sharedUrl) return sharedUrl;
    }
  }

  const directThumb = resolveBestThumbInDir(templateDir, slug);
  if (directThumb) return directThumb;

  const preferred = [
    'assets/hero-bg.jpg',
    'assets/hero-bg.webp',
    'assets/hero-bg.png',
    'assets/cover.jpg',
    'assets/cover.webp',
    'assets/cover.png',
    'assets/hero.jpg',
    'assets/hero.webp',
    'assets/thumb.jpg',
    'assets/thumbnail.jpg',
    'assets/gallery-1.jpg',
    'cover.jpg',
    'hero.jpg'
  ];

  for (const rel of preferred) {
    const candidatePath = path.join(templateDir, rel);
    if (fs.existsSync(candidatePath)) {
      return encodeRelPath(slug, rel, candidatePath);
    }
  }

  // Recursive scan (handles assets/, assets/images/, and "Wedding - *_files/" folders)
  const candidates = [];
  const walk = (dirPath, relPrefix = '', depth = 0) => {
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
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(fullPath, rel, depth + 1);
      } else if (entry.isFile() && /\.(jpe?g|webp|png|svg)$/i.test(entry.name)) {
        try {
          const stat = fs.statSync(fullPath);
          const lower = entry.name.toLowerCase();
          const isRaster = /\.(jpe?g|webp|png)$/i.test(lower);
          const isBadName = /(favicon|logo|icon|bank|bca|bri|bni|mandiri|dana|ovo|gopay|qris|qr-|whatsapp|instagram|avatar|^(bl|br|tl|tr|bar|top|bottom)\.)/i.test(lower);
          let score = isRaster ? 100 : 20;
          if (/(hero|cover|bg|background|banner|sampul)/i.test(lower)) score += 60;
          else if (/(gallery|couple|bride|groom|mempelai|photo)/i.test(lower)) score += 40;
          if (stat.size >= 40000) score += 35;
          else if (stat.size >= 15000) score += 20;
          else if (stat.size < 4000 && isRaster) score -= 45;
          if (isBadName) score -= 80;
          candidates.push({ rel, score, size: stat.size });
        } catch {
          // ignore unreadable file
        }
      }
    }
  };
  walk(templateDir);

  if (!candidates.length) return null;
  candidates.sort((a, b) => (b.score - a.score) || (b.size - a.size));
  return encodeRelPath(slug, candidates[0].rel, path.join(templateDir, candidates[0].rel));
}

const SYNCABLE_CODE_FILES = ['index.html', 'styles.css', 'app.js', 'template.json', 'editor.js'];

export function seedMissingTemplatesFromDir(seedDir, targetDir) {
  const seededSlugs = [];
  const seededFiles = [];
  if (!seedDir || !targetDir) return { seededSlugs, seededFiles };

  const resolvedSeed = path.resolve(seedDir);
  const resolvedTarget = path.resolve(targetDir);
  if (resolvedSeed === resolvedTarget || !fs.existsSync(resolvedSeed)) {
    return { seededSlugs, seededFiles };
  }

  fs.mkdirSync(resolvedTarget, { recursive: true });
  for (const deprecatedSlug of REMOVED_LEGACY_TEMPLATE_SLUGS) {
    const deprecatedDir = path.join(resolvedTarget, deprecatedSlug);
    if (fs.existsSync(deprecatedDir)) {
      try {
        fs.rmSync(deprecatedDir, { recursive: true, force: true });
      } catch {
        // ignore volume cleanup error
      }
    }
  }
  const manifestPath = path.join(resolvedTarget, '.seed-manifest.json');
  let manifest = {};
  if (fs.existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        manifest = parsed;
      }
    } catch {
      manifest = {};
    }
  }
  let manifestDirty = false;

  const entries = fs.readdirSync(resolvedSeed, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const srcPath = path.join(resolvedSeed, entry.name);
    const dstPath = path.join(resolvedTarget, entry.name);

    if (entry.isDirectory()) {
      if (!SLUG_REGEX.test(entry.name)) continue;
      if (!fs.existsSync(path.join(srcPath, 'index.html'))) continue;

      if (!fs.existsSync(path.join(dstPath, 'index.html'))) {
        fs.cpSync(srcPath, dstPath, { recursive: true, force: false, errorOnExist: false });
        seededSlugs.push(entry.name);
        for (const codeFile of SYNCABLE_CODE_FILES) {
          const sf = path.join(srcPath, codeFile);
          if (fs.existsSync(sf)) {
            manifest[`${entry.name}/${codeFile}`] = sha256File(sf);
            manifestDirty = true;
          }
        }
        continue;
      }

      // Safely update unmodified code files without ever touching user uploads
      for (const codeFile of SYNCABLE_CODE_FILES) {
        const sf = path.join(srcPath, codeFile);
        const df = path.join(dstPath, codeFile);
        if (!fs.existsSync(sf)) continue;

        const relKey = `${entry.name}/${codeFile}`;
        const srcHash = sha256File(sf);
        if (!fs.existsSync(df)) {
          fs.copyFileSync(sf, df);
          manifest[relKey] = srcHash;
          manifestDirty = true;
          seededFiles.push(relKey);
          continue;
        }

        const dstHash = sha256File(df);
        const prevHash = manifest[relKey];
        if (dstHash === srcHash) {
          if (prevHash !== srcHash) {
            manifest[relKey] = srcHash;
            manifestDirty = true;
          }
          continue;
        }

        const isGameSeedSlug = entry.name === 'modern-pixel-quest'
          || entry.name === 'modern-voxel-craft'
          || entry.name === 'modern-citampi-story'
          || entry.name === 'game-2d-japanese-pixel'
          || entry.name === 'game-2d-china-pixel'
          || entry.name.startsWith('game-3d-');
        const isSafeCodePatch = codeFile === 'index.html' || codeFile === 'styles.css' || codeFile === 'editor.js';
        const canSafeUpdate = (prevHash && dstHash === prevHash) || (!prevHash && (isGameSeedSlug || isSafeCodePatch));
        if (canSafeUpdate) {
          fs.copyFileSync(sf, df);
          manifest[relKey] = srcHash;
          manifestDirty = true;
          seededFiles.push(relKey);
        }
      }

      // Safely sync newly added or hash-tracked assets (e.g., world-bg.jpg & upgraded game artwork)
      const srcAssetsDir = path.join(srcPath, 'assets');
      const dstAssetsDir = path.join(dstPath, 'assets');
      if (fs.existsSync(srcAssetsDir)) {
        fs.mkdirSync(dstAssetsDir, { recursive: true });
        const assetEntries = fs.readdirSync(srcAssetsDir, { withFileTypes: true });
        const isUpgradedGameArt = entry.name === 'modern-voxel-craft'
          || entry.name === 'modern-citampi-story'
          || entry.name === 'game-2d-japanese-pixel'
          || entry.name === 'game-2d-china-pixel'
          || entry.name.startsWith('game-3d-');
        for (const aEntry of assetEntries) {
          if (!aEntry.isFile() || aEntry.name.startsWith('.')) continue;
          const sf = path.join(srcAssetsDir, aEntry.name);
          const df = path.join(dstAssetsDir, aEntry.name);
          const relKey = `${entry.name}/assets/${aEntry.name}`;
          const srcHash = sha256File(sf);
          if (!fs.existsSync(df)) {
            fs.copyFileSync(sf, df);
            manifest[relKey] = srcHash;
            manifestDirty = true;
            seededFiles.push(relKey);
            continue;
          }
          const dstHash = sha256File(df);
          const prevHash = manifest[relKey];
          if (dstHash === srcHash) {
            if (prevHash !== srcHash) {
              manifest[relKey] = srcHash;
              manifestDirty = true;
            }
            continue;
          }
          const canSafeAssetUpdate = (prevHash && dstHash === prevHash) || (!prevHash && (isUpgradedGameArt || aEntry.name === 'showcase-thumb.jpg'));
          if (canSafeAssetUpdate) {
            fs.copyFileSync(sf, df);
            manifest[relKey] = srcHash;
            manifestDirty = true;
            seededFiles.push(relKey);
          }
        }
      }
    } else if (entry.isFile()) {
      const isSharedEngineFile = /\.(js|css)$/i.test(entry.name);
      const srcHash = sha256File(srcPath);
      const relKey = entry.name;
      if (!fs.existsSync(dstPath)) {
        fs.copyFileSync(srcPath, dstPath);
        manifest[relKey] = srcHash;
        manifestDirty = true;
        seededFiles.push(relKey);
      } else if (isSharedEngineFile) {
        const dstHash = sha256File(dstPath);
        if (dstHash !== srcHash) {
          fs.copyFileSync(srcPath, dstPath);
          manifest[relKey] = srcHash;
          manifestDirty = true;
          seededFiles.push(relKey);
        }
      }
    }
  }

  if (manifestDirty) {
    try {
      fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    } catch {
      // non-fatal if manifest cannot be written
    }
  }

  return { seededSlugs, seededFiles };
}

export async function syncTemplatesFromDisk(templatesDir, { force = false, minIntervalMs = 3000 } = {}) {
  const now = Date.now();
  if (!force && now - lastSyncAt < minIntervalMs) {
    return { skipped: true, added: [], wired: [], totalOnDisk: 0 };
  }
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    try {
      const slugs = listTemplateSlugsOnDisk(templatesDir);
      const added = [];
      const wired = [];

      if (slugs.length > 0) {
        const existingRes = await pool.query('SELECT slug, template_key FROM invitation_templates');
        const existingSlugs = new Set(existingRes.rows.map((r) => r.slug));
        const existingKeys = new Set(existingRes.rows.map((r) => r.template_key));

        for (const slug of slugs) {
          const templateDir = path.join(templatesDir, slug);
          const meta = readTemplateManifest(templateDir, slug);
          const wireResult = ensureTemplateEditable(templatesDir, slug, meta.name);
          if (wireResult.createdEditor || wireResult.patchedHtml) {
            wired.push(slug);
          }

          if (existingSlugs.has(slug)) continue;

          let finalKey = meta.templateKey;
          if (existingKeys.has(finalKey)) {
            let suffix = 2;
            while (existingKeys.has(`${finalKey}-${suffix}`)) suffix += 1;
            finalKey = `${finalKey}-${suffix}`.slice(0, 80);
          }

          const inserted = await pool.query(`
            INSERT INTO invitation_templates (
              template_key, name, slug, event_type, category, description,
              primary_color, accent_color, font_pair, base_price, status, is_featured
            )
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
            ON CONFLICT (slug) DO NOTHING
            RETURNING id, slug, name, event_type, category
          `, [
            finalKey, meta.name, slug, meta.eventType, meta.category, meta.description,
            meta.primaryColor, meta.accentColor, meta.fontPair, meta.basePrice, meta.status, meta.isFeatured
          ]);

          if (inserted.rows[0]) {
            existingSlugs.add(slug);
            existingKeys.add(finalKey);
            added.push(inserted.rows[0]);
          }
        }
      }

      lastSyncAt = Date.now();
      return { skipped: false, added, wired, totalOnDisk: slugs.length };
    } finally {
      activeSyncPromise = null;
    }
  })();

  return activeSyncPromise;
}

export function startTemplateFolderWatcher(templatesDir) {
  if (watcherInstance || !fs.existsSync(templatesDir)) return;
  try {
    watcherInstance = fs.watch(templatesDir, { persistent: false }, () => {
      clearTimeout(watchDebounceTimer);
      watchDebounceTimer = setTimeout(() => {
        syncTemplatesFromDisk(templatesDir, { force: true }).then((result) => {
          if (result.added.length > 0 || result.wired.length > 0) {
            console.log(
              `[TemplateAutoSync] Registered ${result.added.length} new template(s), wired ${result.wired.length} template(s):`,
              result.added.map((t) => t.slug).join(', ') || '-'
            );
          }
        }).catch((err) => {
          console.error('[TemplateAutoSync] Watcher sync error:', err.message);
        });
      }, 700);
    });
  } catch (err) {
    console.warn('[TemplateAutoSync] Folder watcher unavailable, falling back to on-request sync:', err.message);
  }
}

export function exportTemplateBundle(templatesDir, slug) {
  if (!SLUG_REGEX.test(slug)) {
    throw new Error('Slug template tidak valid.');
  }
  const templateDir = path.resolve(templatesDir, slug);
  if (!fs.existsSync(path.join(templateDir, 'index.html'))) {
    return null;
  }

  const files = [];
  const walk = (dirPath, relPrefix = '') => {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(dirPath, entry.name);
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(fullPath, relPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!ALLOWED_BUNDLE_EXTS.has(ext)) continue;
        const stat = fs.statSync(fullPath);
        if (stat.size > 5 * 1024 * 1024) continue;
        const isText = ['.html', '.css', '.js', '.json', '.svg'].includes(ext);
        files.push({
          path: relPath,
          encoding: isText ? 'utf8' : 'base64',
          content: fs.readFileSync(fullPath).toString(isText ? 'utf8' : 'base64')
        });
      }
    }
  };
  walk(templateDir);

  const manifest = readTemplateManifest(templateDir, slug);
  return {
    format: 'invitation-template-bundle-v1',
    exported_at: new Date().toISOString(),
    slug,
    manifest,
    files
  };
}

export async function importTemplateBundle(templatesDir, payload) {
  const slug = String(payload?.slug || '').trim().toLowerCase();
  if (!SLUG_REGEX.test(slug)) {
    throw Object.assign(new Error('Slug template tidak valid (gunakan huruf kecil, angka, dan tanda hubung).'), { status: 400 });
  }
  const files = Array.isArray(payload?.files) ? payload.files : [];
  if (files.length === 0 || files.length > 50) {
    throw Object.assign(new Error('Bundle harus berisi 1 hingga 50 file template.'), { status: 400 });
  }
  const hasIndex = files.some((f) => String(f?.path || '').replace(/\\/g, '/') === 'index.html');
  if (!hasIndex) {
    throw Object.assign(new Error('Bundle wajib menyertakan file index.html.'), { status: 400 });
  }

  const baseDir = path.resolve(templatesDir, slug);
  const prepared = [];
  for (const file of files) {
    const rel = String(file?.path || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rel || rel.includes('..') || rel.startsWith('/')) {
      throw Object.assign(new Error(`Path file tidak valid: ${rel}`), { status: 400 });
    }
    const ext = path.extname(rel).toLowerCase();
    if (!ALLOWED_BUNDLE_EXTS.has(ext)) {
      throw Object.assign(new Error(`Ekstensi file tidak diizinkan: ${rel}`), { status: 400 });
    }
    const targetPath = path.resolve(baseDir, rel);
    if (!targetPath.startsWith(`${baseDir}${path.sep}`)) {
      throw Object.assign(new Error(`Path file keluar dari folder template: ${rel}`), { status: 400 });
    }
    const encoding = file?.encoding === 'base64' ? 'base64' : 'utf8';
    const buffer = Buffer.from(String(file?.content ?? ''), encoding);
    if (buffer.length > 5 * 1024 * 1024) {
      throw Object.assign(new Error(`Ukuran file ${rel} melebihi batas 5MB.`), { status: 400 });
    }
    prepared.push({ targetPath, buffer });
  }

  fs.mkdirSync(baseDir, { recursive: true });
  for (const item of prepared) {
    fs.mkdirSync(path.dirname(item.targetPath), { recursive: true });
    fs.writeFileSync(item.targetPath, item.buffer);
  }

  if (payload?.manifest && typeof payload.manifest === 'object' && !Array.isArray(payload.manifest)) {
    const manifestFile = path.join(baseDir, 'template.json');
    if (!fs.existsSync(manifestFile)) {
      fs.writeFileSync(manifestFile, JSON.stringify(payload.manifest, null, 2), 'utf8');
    }
  }

  const syncResult = await syncTemplatesFromDisk(templatesDir, { force: true });
  const { rows } = await pool.query('SELECT * FROM invitation_templates WHERE slug = $1', [slug]);
  return {
    template: rows[0] ? { ...rows[0], has_files: true } : null,
    filesWritten: prepared.length,
    sync: syncResult
  };
}

// =============================================================================
// NANO BANANA ASSET AUDIT, PROMPT REFERENCE & CONSISTENT UPLOAD PIPELINE
// =============================================================================
export const TEMPLATE_ASSET_SLOTS = [
  {
    file: 'hero-bg.jpg',
    label: 'Cover / Hero Utama',
    target_width: 1080,
    target_height: 1920,
    aspect_ratio: '9:16',
    orientation: 'Portrait Full-Screen',
    required_unique: true
  },
  {
    file: 'groom.jpg',
    label: 'Foto Mempelai Pria',
    target_width: 900,
    target_height: 1200,
    aspect_ratio: '3:4',
    orientation: 'Portrait',
    required_unique: false
  },
  {
    file: 'bride.jpg',
    label: 'Foto Mempelai Wanita',
    target_width: 900,
    target_height: 1200,
    aspect_ratio: '3:4',
    orientation: 'Portrait',
    required_unique: false
  },
  {
    file: 'gallery-1.jpg',
    label: 'Galeri Prewedding 1',
    target_width: 1200,
    target_height: 900,
    aspect_ratio: '4:3',
    orientation: 'Landscape',
    required_unique: false
  },
  {
    file: 'gallery-2.jpg',
    label: 'Galeri Prewedding 2',
    target_width: 1200,
    target_height: 900,
    aspect_ratio: '4:3',
    orientation: 'Landscape',
    required_unique: false
  },
  {
    file: 'deco-1.webp',
    label: 'Dekorasi Melayang 1 (Sudut · Tersebar Hal. 2–Akhir)',
    target_width: 640,
    target_height: 640,
    aspect_ratio: '1:1',
    orientation: 'Square Transparan · Auto Remove BG',
    required_unique: false,
    is_decoration: true,
    optional_slot: true
  },
  {
    file: 'deco-2.webp',
    label: 'Dekorasi Melayang 2 (Aksen/Centerpiece · Hal. 2–Akhir)',
    target_width: 640,
    target_height: 640,
    aspect_ratio: '1:1',
    orientation: 'Transparan · Auto Remove BG',
    required_unique: false,
    is_decoration: true,
    optional_slot: true
  }
];

const INTERNAL_UPLOAD_SLOTS = [
  {
    file: 'showcase-thumb.jpg',
    label: 'Placeholder Showcase Katalog',
    target_width: 1200,
    target_height: 900,
    aspect_ratio: '4:3',
    orientation: 'Landscape',
    required_unique: false,
    is_internal: true
  }
];

const ALLOWED_ASSET_SLOT_MAP = new Map(
  [...TEMPLATE_ASSET_SLOTS, ...INTERNAL_UPLOAD_SLOTS].map((slot) => [slot.file, slot])
);

function sha256File(filePath) {
  try {
    const buf = fs.readFileSync(filePath);
    return crypto.createHash('sha256').update(buf).digest('hex');
  } catch {
    return null;
  }
}

function collectPackHashes(templatesDir) {
  const packsDir = path.resolve(templatesDir, '..', 'assets', 'template-packs');
  const hashes = new Map();
  if (!fs.existsSync(packsDir)) return hashes;
  try {
    const packs = fs.readdirSync(packsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
    for (const pack of packs) {
      const packPath = path.join(packsDir, pack.name);
      const files = fs.readdirSync(packPath, { withFileTypes: true }).filter((f) => f.isFile() && /\.(jpe?g|png|webp)$/i.test(f.name));
      for (const file of files) {
        const h = sha256File(path.join(packPath, file.name));
        if (h) hashes.set(h, `${pack.name}/${file.name}`);
      }
    }
  } catch {
    // ignore pack read errors
  }
  return hashes;
}

function loadQueueMetaBySlug(automationDir) {
  const map = new Map();
  if (!automationDir) return map;
  const queuePath = path.join(automationDir, 'templates-100-queue.json');
  if (!fs.existsSync(queuePath)) return map;
  try {
    const parsed = JSON.parse(fs.readFileSync(queuePath, 'utf8'));
    for (const item of parsed.items || []) {
      if (item?.slug) map.set(item.slug, item);
    }
  } catch {
    // ignore malformed queue file
  }
  return map;
}

export function buildDefaultNanoBananaPrompt(slot, meta) {
  const name = meta.name || titleFromSlug(meta.slug);
  const motifs = meta.motifs || meta.description || `ornamen khas tema ${name}`;
  const primary = meta.primaryColor || '#2c1e1a';
  const accent = meta.accentColor || '#e2c16b';
  const category = meta.category || 'Tradisional';

  if (slot.file === 'hero-bg.jpg') {
    return `Vertical 9:16 (${slot.target_width}x${slot.target_height}px) luxury wedding invitation cover background for "${name}" (${category} Indonesian heritage theme). Featuring authentic ${motifs}, rich color harmony of ${primary} and warm ${accent} gold accents, refined architectural framing with subtle atmospheric lighting and clean center negative space for elegant typography overlay. High-end editorial photography and fine art painting finish, crisp depth of field, NO text, NO letters, NO numbers, NO people blocking center, NO watermark.`;
  }
  if (slot.file === 'groom.jpg') {
    return `Vertical 3:4 (${slot.target_width}x${slot.target_height}px) luxury editorial wedding portrait of an Indonesian groom wearing authentic traditional attire inspired by "${name}" (${motifs}), refined color palette ${primary} with ${accent} gold details, soft studio and heritage architecture lighting, dignified warm smile, waist-up centered composition, ultra-realistic photography, NO text, NO watermark.`;
  }
  if (slot.file === 'bride.jpg') {
    return `Vertical 3:4 (${slot.target_width}x${slot.target_height}px) luxury editorial wedding portrait of an Indonesian bride wearing authentic traditional bridal attire and headpiece inspired by "${name}" (${motifs}), harmonious palette of ${primary} and ${accent} gold accents, graceful radiant expression, soft cinematic golden hour lighting, waist-up centered composition, ultra-realistic photography, NO text, NO watermark.`;
  }
  if (slot.file === 'deco-1.webp') {
    const slugLower = String(meta.slug || '').toLowerCase();
    const isKhitan = /khitan|sunat/.test(slugLower);
    const isAqiqah = /aqiqah|baby/.test(slugLower);
    const isBirthday = /birthday|sweet17|ulang/.test(slugLower);
    const isIslami = /islami|arabesque|maroko|madinah|andalusia|syari/.test(slugLower);
    const subject = isKhitan
      ? `ornate hanging Islamic golden lantern, crescent moon, and festive floral corner flourish tailored for "${name}"`
      : isAqiqah
        ? `delicate pastel crescent moon, baby floral wreath branch, and twinkling golden stars corner ornament tailored for "${name}"`
        : isBirthday
          ? `festive luxury floating balloon bouquet, silk ribbon curl, and golden confetti sparkle corner ornament tailored for "${name}"`
          : isIslami
            ? `intricate Islamic arabesque filigree corner floral spray with olive leaves, white jasmine blooms, and subtle gold lantern accent tailored for "${name}"`
            : `exquisite floating corner floral & traditional heritage ornament inspired by "${name}" (${motifs})`;
    return `[Gemini Nano Banana 3 · Floating Corner Decoration 1] Single isolated ${subject}. Color harmony matching ${primary} and luminous ${accent} gold accents. Painterly ultra-crisp 2D/3D editorial botanical & cultural illustration with clean sharp outer silhouette. Centered with generous empty margin around all edges on a PURE SOLID FLAT #FFFFFF WHITE BACKGROUND (no gradient background, no drop shadow cast onto background, no rectangular border, no frame box, no text, no watermark) so automatic background removal produces a clean floating transparent decoration.`;
  }
  if (slot.file === 'deco-2.webp') {
    const slugLower = String(meta.slug || '').toLowerCase();
    const isKhitan = /khitan|sunat/.test(slugLower);
    const isAqiqah = /aqiqah|baby/.test(slugLower);
    const isBirthday = /birthday|sweet17|ulang/.test(slugLower);
    const isIslami = /islami|arabesque|maroko|madinah|andalusia|syari/.test(slugLower);
    const subject = isKhitan
      ? `distinct symmetrical Islamic geometric rosette, glowing brass star accent, and palm leaf botanical sprig for "${name}"`
      : isAqiqah
        ? `soft floating cloud, hanging golden stars, and delicate floral blossom spray for "${name}"`
        : isBirthday
          ? `festive floating party confetti swirl, sparkling champagne gold star cluster, and silk bow accent for "${name}"`
          : isIslami
            ? `delicate crescent & arabesque medallion paired with blooming white floral stem and gold leaf filigree for "${name}"`
            : `distinct secondary floating heritage motif & floral accent bouquet inspired by "${name}" (${motifs}), different composition from corner ornament 1`;
    return `[Gemini Nano Banana 3 · Floating Section Decoration 2] Single isolated ${subject}. Harmonious palette of ${primary} and ${accent} metallic highlights. Fine-art crisp silhouette with rich detail, floating gracefully with generous empty padding on all four sides on a PURE SOLID FLAT #FFFFFF WHITE BACKGROUND (no background gradient, no cast shadow on background, no border box, no text, no watermark) ready for instant automatic background removal.`;
  }
  if (slot.file === 'gallery-1.jpg') {
    return `Horizontal 4:3 (${slot.target_width}x${slot.target_height}px) romantic luxury Indonesian prewedding photograph styled for "${name}" (${motifs}), couple standing gracefully in an ornate heritage venue with palette ${primary} and ${accent}, cinematic warm lighting, magazine-grade composition, sharp focus, NO text, NO watermark.`;
  }
  return `Horizontal 4:3 (${slot.target_width}x${slot.target_height}px) intimate luxury editorial wedding celebration scene for "${name}" featuring authentic ${motifs}, floral & cultural decor details in ${primary} and ${accent} tones, soft candlelight bokeh, warm romantic ambiance, ultra-detailed photography, NO text, NO watermark.`;
}

export function readTemplateAssetStatus(templateDir) {
  const statusPath = path.join(templateDir, 'asset-status.json');
  if (!fs.existsSync(statusPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    // ignore malformed asset-status.json
  }
  return null;
}

export function writeTemplateAssetStatus(templateDir, statusDoc) {
  const statusPath = path.join(templateDir, 'asset-status.json');
  const nextDoc = {
    version: 1,
    updated_at: new Date().toISOString(),
    assets: statusDoc?.assets && typeof statusDoc.assets === 'object' ? statusDoc.assets : {}
  };
  fs.writeFileSync(statusPath, `${JSON.stringify(nextDoc, null, 2)}\n`, 'utf8');
  return nextDoc;
}

export function getTemplateAssetSummary(templatesDir, slug) {
  if (!slug || !SLUG_REGEX.test(slug)) {
    return { pending_count: 0, placeholder_files: [], missing_files: [], has_placeholder: false };
  }
  const templateDir = path.join(templatesDir, slug);
  if (!fs.existsSync(templateDir)) {
    return { pending_count: 0, placeholder_files: [], missing_files: [], has_placeholder: false };
  }
  const statusDoc = readTemplateAssetStatus(templateDir);
  const assetsDir = path.join(templateDir, 'assets');
  const hasModernAssets = fs.existsSync(assetsDir) || Boolean(statusDoc);
  if (!hasModernAssets) {
    return { pending_count: 0, placeholder_files: [], missing_files: [], has_placeholder: false };
  }
  const placeholderFiles = [];
  const missingFiles = [];
  for (const slot of TEMPLATE_ASSET_SLOTS) {
    if (slot.optional_slot) continue;
    const filePath = path.join(assetsDir, slot.file);
    const exists = fs.existsSync(filePath);
    const recorded = statusDoc?.assets?.[slot.file];
    if (!exists) {
      if (slot.required_unique || statusDoc) missingFiles.push(slot.file);
    } else if (recorded?.status === 'placeholder') {
      placeholderFiles.push(slot.file);
    }
  }
  const pendingCount = placeholderFiles.length + missingFiles.length;
  return {
    pending_count: pendingCount,
    placeholder_files: placeholderFiles,
    missing_files: missingFiles,
    has_placeholder: pendingCount > 0
  };
}

export function auditAllTemplateAssets(templatesDir, automationDir = null) {
  const slugs = listTemplateSlugsOnDisk(templatesDir);
  const queueMap = loadQueueMetaBySlug(automationDir);
  const packHashes = collectPackHashes(templatesDir);
  const items = [];

  for (const slug of slugs) {
    const templateDir = path.join(templatesDir, slug);
    const manifest = readTemplateManifest(templateDir, slug);
    const queueItem = queueMap.get(slug) || null;
    const statusDoc = readTemplateAssetStatus(templateDir);
    const assetsDir = path.join(templateDir, 'assets');
    const hasHeroBg = fs.existsSync(path.join(assetsDir, 'hero-bg.jpg'));
    const hasModernLayout = hasHeroBg || Boolean(statusDoc) || Boolean(queueItem);

    const mergedMeta = {
      slug,
      name: queueItem?.name || manifest.name,
      category: queueItem?.category || manifest.category,
      primaryColor: queueItem?.primary_color || manifest.primaryColor,
      accentColor: queueItem?.accent_color || manifest.accentColor,
      motifs: queueItem?.motifs || manifest.description
    };

    const targetSlots = hasModernLayout
      ? TEMPLATE_ASSET_SLOTS
      : TEMPLATE_ASSET_SLOTS.filter((s) => s.is_decoration);

    const slots = targetSlots.map((slot) => {
      const filePath = path.join(assetsDir, slot.file);
      const exists = fs.existsSync(filePath);
      const recorded = statusDoc?.assets?.[slot.file] || null;
      let fileSizeKb = 0;
      let mtimeMs = 0;
      let matchedPack = null;

      if (exists) {
        try {
          const stat = fs.statSync(filePath);
          fileSizeKb = Math.max(1, Math.round(stat.size / 1024));
          mtimeMs = Math.floor(stat.mtimeMs);
          const hash = sha256File(filePath);
          if (hash && packHashes.has(hash)) {
            matchedPack = packHashes.get(hash);
          }
        } catch {
          // ignore stat errors
        }
      }

      let status;
      let reason = recorded?.reason || null;
      let sourceFallback = recorded?.source_fallback || matchedPack || null;

      if (!exists) {
        status = slot.optional_slot ? 'optional_empty' : 'missing';
        reason = slot.optional_slot ? 'decoration_not_uploaded' : (reason || 'file_missing');
      } else if (recorded?.status && ['placeholder', 'pack_reused', 'custom_ready'].includes(recorded.status)) {
        status = recorded.status;
      } else if (slot.required_unique && matchedPack) {
        status = 'placeholder';
        reason = reason || 'pack_fallback_detected';
      } else if (!slot.required_unique && matchedPack) {
        status = 'pack_reused';
      } else {
        status = 'custom_ready';
      }

      return {
        file: slot.file,
        label: slot.label,
        status,
        required_unique: Boolean(slot.required_unique),
        is_decoration: Boolean(slot.is_decoration),
        optional_slot: Boolean(slot.optional_slot),
        target_width: Number(recorded?.target_width) || slot.target_width,
        target_height: Number(recorded?.target_height) || slot.target_height,
        aspect_ratio: recorded?.aspect_ratio || slot.aspect_ratio,
        orientation: slot.orientation,
        current_url: exists
          ? `templates/${encodeURIComponent(slug)}/assets/${encodeURIComponent(slot.file)}?v=${mtimeMs}`
          : null,
        file_size_kb: fileSizeKb,
        prompt: recorded?.prompt || buildDefaultNanoBananaPrompt(slot, mergedMeta),
        source_fallback: sourceFallback,
        reason,
        uploaded_at: recorded?.uploaded_at || null
      };
    });

    const pendingCount = slots.filter((s) => !s.optional_slot && (s.status === 'placeholder' || s.status === 'missing')).length;
    const packReusedCount = slots.filter((s) => s.status === 'pack_reused').length;
    const customReadyCount = slots.filter((s) => !s.is_decoration && s.status === 'custom_ready').length;
    const decorationsReadyCount = slots.filter((s) => s.is_decoration && s.status === 'custom_ready').length;
    const overallStatus = !hasModernLayout ? 'legacy_ok' : (pendingCount > 0 ? 'needs_fix' : 'complete');

    const showcasePath = path.join(assetsDir, 'showcase-thumb.jpg');
    const showcaseMtime = fs.existsSync(showcasePath) ? Math.floor(fs.statSync(showcasePath).mtimeMs) : 0;
    const newestAssetMtime = slots.reduce((max, s) => {
      if (!s.current_url) return max;
      const m = Number((s.current_url.match(/\?v=(\d+)/) || [])[1] || 0);
      return Math.max(max, m);
    }, 0);
    const placeholderStale = hasModernLayout && newestAssetMtime > showcaseMtime + 2000;

    items.push({
      slug,
      name: mergedMeta.name,
      category: mergedMeta.category,
      primary_color: mergedMeta.primaryColor,
      accent_color: mergedMeta.accentColor,
      motifs: mergedMeta.motifs,
      queue_index: queueItem?.index || null,
      architecture: hasModernLayout ? 'modern' : 'legacy',
      overall_status: overallStatus,
      pending_count: pendingCount,
      pack_reused_count: packReusedCount,
      custom_ready_count: customReadyCount,
      decorations_ready_count: decorationsReadyCount,
      decorations_total: 2,
      placeholder_stale: placeholderStale,
      thumbnail_url: getTemplateThumbnailUrl(templatesDir, slug),
      updated_at: statusDoc?.updated_at || null,
      slots
    });
  }

  // Sort: needs_fix first (highest pending count first), then modern complete, then legacy
  const rank = { needs_fix: 0, complete: 1, legacy_ok: 2 };
  items.sort((a, b) =>
    (rank[a.overall_status] - rank[b.overall_status])
    || (b.pending_count - a.pending_count)
    || ((a.queue_index ?? 9999) - (b.queue_index ?? 9999))
    || a.name.localeCompare(b.name)
  );

  const summary = {
    total_templates: items.length,
    modern_templates: items.filter((i) => i.architecture === 'modern').length,
    needs_fix_count: items.filter((i) => i.overall_status === 'needs_fix').length,
    ready_count: items.filter((i) => i.overall_status !== 'needs_fix').length,
    pending_slots_count: items.reduce((sum, i) => sum + i.pending_count, 0),
    decorations_ready_templates: items.filter((i) => i.decorations_ready_count > 0).length,
    stale_placeholders_count: items.filter((i) => i.placeholder_stale).length,
    slot_specs: TEMPLATE_ASSET_SLOTS
  };

  return { summary, templates: items };
}

export async function saveTemplateAssetUpload(templatesDir, slug, slotFile, imageDataUrl, automationDir = null) {
  if (!SLUG_REGEX.test(slug)) {
    throw Object.assign(new Error('Slug template tidak valid.'), { status: 400 });
  }
  const slot = ALLOWED_ASSET_SLOT_MAP.get(slotFile);
  if (!slot) {
    throw Object.assign(new Error(`Slot foto tidak diizinkan: ${slotFile}`), { status: 400 });
  }
  const templateDir = path.resolve(templatesDir, slug);
  if (!fs.existsSync(path.join(templateDir, 'index.html'))) {
    throw Object.assign(new Error('Folder template tidak ditemukan.'), { status: 404 });
  }
  const match = String(imageDataUrl || '').match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\r\n]+)$/i);
  if (!match) {
    throw Object.assign(new Error('Format gambar tidak valid. Gunakan JPG, PNG, atau WebP.'), { status: 400 });
  }
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length || buffer.length > 8 * 1024 * 1024) {
    throw Object.assign(new Error('Ukuran gambar harus di bawah 8 MB.'), { status: 400 });
  }

  const assetsDir = path.join(templateDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  const targetPath = path.join(assetsDir, slot.file);
  fs.writeFileSync(targetPath, buffer);
  if (slot.file === 'hero-bg.jpg') {
    const staleThumb = path.join(assetsDir, 'thumb.jpg');
    if (fs.existsSync(staleThumb)) {
      try {
        fs.unlinkSync(staleThumb);
      } catch {
        // ignore unlink error
      }
    }
  }

  const manifest = readTemplateManifest(templateDir, slug);
  const queueItem = loadQueueMetaBySlug(automationDir).get(slug) || null;
  const mergedMeta = {
    slug,
    name: queueItem?.name || manifest.name,
    category: queueItem?.category || manifest.category,
    primaryColor: queueItem?.primary_color || manifest.primaryColor,
    accentColor: queueItem?.accent_color || manifest.accentColor,
    motifs: queueItem?.motifs || manifest.description
  };

  if (!slot.is_internal) {
    const existing = readTemplateAssetStatus(templateDir) || { version: 1, assets: {} };
    const prevSlot = existing.assets?.[slot.file] || {};
    existing.assets = existing.assets || {};
    existing.assets[slot.file] = {
      ...prevSlot,
      status: 'custom_ready',
      target_width: slot.target_width,
      target_height: slot.target_height,
      aspect_ratio: slot.aspect_ratio,
      prompt: prevSlot.prompt || buildDefaultNanoBananaPrompt(slot, mergedMeta),
      source_fallback: null,
      reason: null,
      uploaded_at: new Date().toISOString()
    };
    writeTemplateAssetStatus(templateDir, existing);
  }

  // Keep static fallback templates-catalog.json thumbnail_url fresh immediately
  const freshThumbnailUrl = getTemplateThumbnailUrl(templatesDir, slug);
  if (slot.file === 'showcase-thumb.jpg' || slot.file === 'hero-bg.jpg') {
    const catalogJsonPath = path.resolve(templatesDir, '..', 'templates-catalog.json');
    if (fs.existsSync(catalogJsonPath) && freshThumbnailUrl) {
      try {
        const parsed = JSON.parse(fs.readFileSync(catalogJsonPath, 'utf8'));
        const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.templates) ? parsed.templates : null);
        if (list) {
          const hit = list.find((t) => t?.slug === slug);
          if (hit) {
            hit.thumbnail_url = freshThumbnailUrl;
            fs.writeFileSync(catalogJsonPath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
          }
        }
      } catch {
        // ignore catalog cache sync errors
      }
    }
  }

  await syncTemplatesFromDisk(templatesDir, { force: true });
  const stat = fs.statSync(targetPath);
  return {
    slug,
    slot_file: slot.file,
    status: 'custom_ready',
    file_size_kb: Math.max(1, Math.round(stat.size / 1024)),
    current_url: `templates/${encodeURIComponent(slug)}/assets/${encodeURIComponent(slot.file)}?v=${Math.floor(stat.mtimeMs)}`,
    thumbnail_url: freshThumbnailUrl,
    summary: getTemplateAssetSummary(templatesDir, slug)
  };
}

export function updateTemplateAssetMark(templatesDir, slug, slotFile, { status, prompt, reason } = {}, automationDir = null) {
  if (!SLUG_REGEX.test(slug)) {
    throw Object.assign(new Error('Slug template tidak valid.'), { status: 400 });
  }
  const slot = ALLOWED_ASSET_SLOT_MAP.get(slotFile);
  if (!slot) {
    throw Object.assign(new Error(`Slot foto tidak diizinkan: ${slotFile}`), { status: 400 });
  }
  const templateDir = path.resolve(templatesDir, slug);
  if (!fs.existsSync(path.join(templateDir, 'index.html'))) {
    throw Object.assign(new Error('Folder template tidak ditemukan.'), { status: 404 });
  }
  const allowedStatuses = new Set(['placeholder', 'pack_reused', 'custom_ready']);
  if (status && !allowedStatuses.has(status)) {
    throw Object.assign(new Error('Status aset tidak valid.'), { status: 400 });
  }

  const manifest = readTemplateManifest(templateDir, slug);
  const queueItem = loadQueueMetaBySlug(automationDir).get(slug) || null;
  const mergedMeta = {
    slug,
    name: queueItem?.name || manifest.name,
    category: queueItem?.category || manifest.category,
    primaryColor: queueItem?.primary_color || manifest.primaryColor,
    accentColor: queueItem?.accent_color || manifest.accentColor,
    motifs: queueItem?.motifs || manifest.description
  };

  const existing = readTemplateAssetStatus(templateDir) || { version: 1, assets: {} };
  const prevSlot = existing.assets?.[slot.file] || {};
  existing.assets = existing.assets || {};
  existing.assets[slot.file] = {
    ...prevSlot,
    status: status || prevSlot.status || 'placeholder',
    target_width: slot.target_width,
    target_height: slot.target_height,
    aspect_ratio: slot.aspect_ratio,
    prompt: typeof prompt === 'string' && prompt.trim()
      ? prompt.trim().slice(0, 1500)
      : (prevSlot.prompt || buildDefaultNanoBananaPrompt(slot, mergedMeta)),
    reason: status === 'custom_ready' ? null : (reason ?? prevSlot.reason ?? 'marked_by_admin'),
    updated_at: new Date().toISOString()
  };
  const saved = writeTemplateAssetStatus(templateDir, existing);
  return {
    slug,
    slot_file: slot.file,
    record: saved.assets[slot.file],
    summary: getTemplateAssetSummary(templatesDir, slug)
  };
}

export async function deleteTemplateDecorationAsset(templatesDir, slug, slotFile) {
  if (!SLUG_REGEX.test(slug)) {
    throw Object.assign(new Error('Slug template tidak valid.'), { status: 400 });
  }
  const slot = ALLOWED_ASSET_SLOT_MAP.get(slotFile);
  if (!slot || !slot.is_decoration) {
    throw Object.assign(new Error(`Hanya slot dekorasi melayang yang dapat dihapus: ${slotFile}`), { status: 400 });
  }
  const templateDir = path.resolve(templatesDir, slug);
  if (!fs.existsSync(path.join(templateDir, 'index.html'))) {
    throw Object.assign(new Error('Folder template tidak ditemukan.'), { status: 404 });
  }

  const assetsDir = path.join(templateDir, 'assets');
  const targetPath = path.join(assetsDir, slot.file);
  let existed = false;
  if (fs.existsSync(targetPath)) {
    existed = true;
    fs.unlinkSync(targetPath);
  }

  const existing = readTemplateAssetStatus(templateDir);
  if (existing && existing.assets && Object.prototype.hasOwnProperty.call(existing.assets, slot.file)) {
    delete existing.assets[slot.file];
    writeTemplateAssetStatus(templateDir, existing);
  }

  await syncTemplatesFromDisk(templatesDir, { force: true });
  return {
    slug,
    slot_file: slot.file,
    deleted: existed,
    status: 'optional_empty',
    thumbnail_url: getTemplateThumbnailUrl(templatesDir, slug),
    summary: getTemplateAssetSummary(templatesDir, slug)
  };
}


import fs from 'node:fs';
import path from 'node:path';
import { pool } from './db.js';

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const STUDIO_SCRIPT_VERSION = '20261208-01';
const ALLOWED_CATEGORIES = new Set(['Tradisional', 'Modern', 'Floral', 'Luxury', 'Islami', 'Khitanan', 'Ulang Tahun']);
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

function inferCategory(text) {
  const hay = String(text || '').toLowerCase();
  if (/(khitan|sunat|aqiqah|akikah)/.test(hay)) return 'Khitanan';
  if (/(birthday|ulang tahun|sweet seventeen)/.test(hay)) return 'Ulang Tahun';
  if (/(islami|syar|maroko|arabesque|madinah|andalusia|ramadhan|hijau zamrud)/.test(hay)) return 'Islami';
  if (/(floral|botanical|garden|sakura|melati|peony|lotus|rose|bunga|meadow)/.test(hay)) return 'Floral';
  if (/(luxury|royal|gold|velvet|diamond|champagne|marble|art deco|noir|gatsby)/.test(hay)) return 'Luxury';
  if (/(adat|jawa|bali|minang|sunda|bugis|palembang|toraja|batak|aceh|jogja|solo|imlek|dragon|phoenix|jade|ming|banjar|sasak|cirebon|melayu|betawi|sumba|papua|dayak|minahasa|maluku|lampung|keraton|songket|batik|wayang)/.test(hay)) {
    return 'Tradisional';
  }
  return 'Modern';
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
    .filter((entry) => entry.isDirectory() && SLUG_REGEX.test(entry.name))
    .map((entry) => entry.name)
    .filter((slug) => fs.existsSync(path.join(templatesDir, slug, 'index.html')))
    .sort();
}

export function getTemplateThumbnailUrl(templatesDir, slug) {
  if (!slug || !SLUG_REGEX.test(slug)) return null;
  const templateDir = path.join(templatesDir, slug);
  if (!fs.existsSync(templateDir)) return null;

  const encodeRelPath = (rel) => `templates/${encodeURIComponent(slug)}/${rel.split('/').map(encodeURIComponent).join('/')}`;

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
    if (fs.existsSync(path.join(templateDir, rel))) {
      return encodeRelPath(rel);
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
  return encodeRelPath(candidates[0].rel);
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
              template_key, name, slug, category, description,
              primary_color, accent_color, font_pair, base_price, status, is_featured
            )
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
            ON CONFLICT (slug) DO NOTHING
            RETURNING id, slug, name, category
          `, [
            finalKey, meta.name, slug, meta.category, meta.description,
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

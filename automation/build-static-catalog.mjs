import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, '../frontend');
const TEMPLATES_DIR = path.join(FRONTEND_DIR, 'templates');
const OUTPUT_FILE = path.join(FRONTEND_DIR, 'templates-catalog.json');

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ALLOWED_CATEGORIES = new Set([
  'Adat',
  'Classic',
  'Luxury',
  'Religion',
  'Game 2D',
  'Game 3D'
]);
const ALLOWED_EVENT_TYPES = new Set(['pernikahan', 'aqiqah', 'ulang_tahun']);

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
  if (/(aqiqah|akikah|khitan|sunat|walimatul khitan)/.test(hay)) return 'aqiqah';
  if (/(birthday|ulang tahun|ulang-tahun|sweet17|sweet seventeen)/.test(hay)) return 'ulang_tahun';
  return 'pernikahan';
}

function inferCategory(text) {
  const hay = String(text || '').toLowerCase();
  if (/(game-3d|game 3d|keraton-jawa)/.test(hay)) return 'Game 3D';
  if (/(game-2d|game 2d|pixel-quest|voxel-craft|citampi|8-bit|16-bit)/.test(hay)) return 'Game 2D';
  if (/(islami|syar|maroko|arabesque|madinah|andalusia|ramadhan|hijau zamrud|religion|masjid|gereja|kristen|katolik|hindu|buddha)/.test(hay)) return 'Religion';
  if (/(luxury|royal|gold|velvet|diamond|champagne|marble|art deco|noir|gatsby)/.test(hay)) return 'Luxury';
  if (
    /(adat|jawa|bali|minang|sunda|bugis|palembang|toraja|batak|aceh|jogja|solo|imlek|dragon|phoenix|jade|ming|banjar|sasak|cirebon|melayu|betawi|sumba|papua|dayak|minahasa|maluku|lampung|keraton|songket|batik|wayang)/.test(
      hay
    )
  ) {
    return 'Adat';
  }
  return 'Classic';
}

function extractHtmlMeta(html, slug) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = titleMatch
    ? titleMatch[1]
        .replace(/\s+/g, ' ')
        .replace(/\s*[—|–·-]\s*(undangan|invitation|digital).*$/i, '')
        .trim()
    : '';
  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i);
  const themeColorMatch = html.match(/<meta[^>]+name=["']theme-color["'][^>]+content=["']([^"']+)["']/i);
  const name = (rawTitle && rawTitle.length >= 2 ? rawTitle : titleFromSlug(slug)).slice(0, 160);
  const description = (
    descMatch?.[1]?.trim() || `Template undangan digital ${name} siap diedit penuh di Design Studio.`
  ).slice(0, 500);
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

function getTemplateThumbnailUrl(templateDir, slug) {
  const encodeRelPath = (targetSlug, rel) => {
    const encoded = `templates/${encodeURIComponent(targetSlug)}/${rel.split('/').map(encodeURIComponent).join('/')}`;
    try {
      const fullPath = path.join(TEMPLATES_DIR, targetSlug, rel);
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
          return encodeRelPath(targetSlug, 'assets/thumb.jpg');
        }
      } catch {
        return encodeRelPath(targetSlug, 'assets/thumb.jpg');
      }
    }
    if (fs.existsSync(heroPath)) {
      return encodeRelPath(targetSlug, 'assets/hero-bg.jpg');
    }
    return null;
  };

  // Prioritize rendered multi-screen showcase collage thumbnail when present
  if (fs.existsSync(path.join(templateDir, 'assets/showcase-thumb.jpg'))) {
    return encodeRelPath(slug, 'assets/showcase-thumb.jpg');
  }

  // Deduplicate placeholder thumbnails so catalog & storefront reuse a single cached fallback image
  const statusPath = path.join(templateDir, 'asset-status.json');
  if (fs.existsSync(statusPath)) {
    try {
      const statusDoc = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
      const heroMeta = statusDoc?.assets?.['hero-bg.jpg'];
      if (heroMeta?.status === 'placeholder' && heroMeta?.source_fallback) {
        const m = String(heroMeta.source_fallback).match(/frontend\/templates\/([^/]+)\/assets\/hero-bg\.jpg$/i);
        if (m && m[1] !== slug) {
          const fallbackSlug = m[1];
          const fallbackDir = path.join(TEMPLATES_DIR, fallbackSlug);
          const sharedUrl = resolveBestThumbInDir(fallbackDir, fallbackSlug);
          if (sharedUrl) return sharedUrl;
        }
      }
    } catch {
      // ignore malformed asset-status.json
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
      return encodeRelPath(slug, rel);
    }
  }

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
          const isBadName =
            /(favicon|logo|icon|bank|bca|bri|bni|mandiri|dana|ovo|gopay|qris|qr-|whatsapp|instagram|avatar|^(bl|br|tl|tr|bar|top|bottom)\.)/i.test(
              lower
            );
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
  candidates.sort((a, b) => b.score - a.score || b.size - a.size);
  return encodeRelPath(slug, candidates[0].rel);
}

function readTemplateEntry(slug) {
  const templateDir = path.join(TEMPLATES_DIR, slug);
  const manifestPath = path.join(templateDir, 'template.json');
  let manifest = {};
  if (fs.existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        manifest = parsed;
      }
    } catch {
      // ignore malformed manifest
    }
  }

  let html = '';
  let mtimeMs = 0;
  try {
    const indexPath = path.join(templateDir, 'index.html');
    html = fs.readFileSync(indexPath, 'utf8');
    mtimeMs = fs.statSync(indexPath).mtimeMs;
  } catch {
    html = '';
  }

  const htmlMeta = extractHtmlMeta(html, slug);
  const cssColors = extractCssColors(templateDir);

  const name = String(manifest.name || htmlMeta.name || titleFromSlug(slug)).trim().slice(0, 160);
  const template_key =
    String(manifest.template_key || manifest.templateKey || slug)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 72) || slug.toUpperCase();

  const rawCategory = String(manifest.category || '').trim();
  const category = ALLOWED_CATEGORIES.has(rawCategory)
    ? rawCategory
    : inferCategory(`${slug} ${name} ${manifest.motifs || ''} ${htmlMeta.description}`);

  const rawEventType = String(manifest.event_type || manifest.eventType || '').trim().toLowerCase();
  const event_type = ALLOWED_EVENT_TYPES.has(rawEventType)
    ? rawEventType
    : inferEventType(`${slug} ${name} ${htmlMeta.description}`);

  const description = String(manifest.description || htmlMeta.description).trim().slice(0, 500);
  const primary_color = normalizeHexColor(
    manifest.primary_color || manifest.primaryColor || htmlMeta.themeColor || cssColors.primary,
    '#1c1510'
  );
  const accent_color = normalizeHexColor(
    manifest.accent_color || manifest.accentColor || cssColors.accent,
    '#d4a24c'
  );
  const font_pair = String(manifest.font_pair || manifest.fontPair || 'Cormorant Garamond + Plus Jakarta Sans')
    .trim()
    .slice(0, 120);
  const parsedPrice = Number(manifest.base_price ?? manifest.basePrice ?? 175000);
  const base_price = Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 175000;
  const rawStatus = String(manifest.status || 'published').trim().toLowerCase();
  const status = ['draft', 'published', 'archived'].includes(rawStatus) ? rawStatus : 'published';
  const is_featured = Boolean(manifest.is_featured ?? manifest.isFeatured ?? false);
  const thumbnail_url = getTemplateThumbnailUrl(templateDir, slug);

  return {
    template_key,
    slug,
    name,
    category,
    event_type,
    description,
    primary_color,
    accent_color,
    font_pair,
    base_price,
    status,
    is_featured,
    has_files: true,
    thumbnail_url,
    updated_at: new Date(mtimeMs || Date.now()).toISOString()
  };
}

function buildStaticCatalog() {
  if (!fs.existsSync(TEMPLATES_DIR)) {
    throw new Error(`Templates directory not found: ${TEMPLATES_DIR}`);
  }

  const slugs = fs
    .readdirSync(TEMPLATES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && SLUG_REGEX.test(entry.name))
    .map((entry) => entry.name)
    .filter((slug) => fs.existsSync(path.join(TEMPLATES_DIR, slug, 'index.html')))
    .sort();

  const templates = slugs.map(readTemplateEntry).filter((item) => item.status === 'published');

  const categoryCounts = new Map();
  for (const item of templates) {
    categoryCounts.set(item.category, (categoryCounts.get(item.category) || 0) + 1);
  }

  const categories = Array.from(categoryCounts.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));

  const payload = {
    generated_at: new Date().toISOString(),
    total: templates.length,
    categories,
    templates
  };

  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(`[build-static-catalog] Wrote ${templates.length} templates across ${categories.length} categories to ${OUTPUT_FILE}`);

  const SITE_ORIGIN = 'https://asakisah.id';
  const today = new Date().toISOString().slice(0, 10);
  const xmlEsc = (s) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');

  const urlEntries = [
    { loc: `${SITE_ORIGIN}/`, lastmod: today, changefreq: 'weekly', priority: '1.0' },
    { loc: `${SITE_ORIGIN}/catalog.html`, lastmod: today, changefreq: 'daily', priority: '0.9' },
    { loc: `${SITE_ORIGIN}/karir.html`, lastmod: today, changefreq: 'weekly', priority: '0.8' },
    ...templates.map((t) => ({
      loc: `${SITE_ORIGIN}/templates/${encodeURIComponent(t.slug)}/index.html`,
      lastmod: String(t.updated_at || today).slice(0, 10),
      changefreq: 'monthly',
      priority: t.category === 'Game 3D' || t.category === 'Game 2D' ? '0.8' : '0.6'
    }))
  ];

  const sitemapXml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urlEntries
      .map(
        (u) =>
          `  <url>\n` +
          `    <loc>${xmlEsc(u.loc)}</loc>\n` +
          `    <lastmod>${xmlEsc(u.lastmod)}</lastmod>\n` +
          `    <changefreq>${u.changefreq}</changefreq>\n` +
          `    <priority>${u.priority}</priority>\n` +
          `  </url>`
      )
      .join('\n') +
    '\n</urlset>\n';

  const SITEMAP_FILE = path.join(FRONTEND_DIR, 'sitemap.xml');
  fs.writeFileSync(SITEMAP_FILE, sitemapXml, 'utf8');
  console.log(`[build-static-catalog] Wrote ${urlEntries.length} URLs to ${SITEMAP_FILE}`);
}

buildStaticCatalog();

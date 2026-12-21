#!/usr/bin/env node
/**
 * Non-Blocking Nano Banana Asset Fallback & Status Marker
 *
 * Commands:
 *   node automation/mark-asset-status.mjs fallback <slug> <slotFile> <fallbackRelPath> [reason]
 *   node automation/mark-asset-status.mjs ready <slug> <slotFile> [custom_ready|pack_reused] [sourcePack]
 *   node automation/mark-asset-status.mjs report
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const TEMPLATES_DIR = path.join(ROOT, 'frontend', 'templates');
const QUEUE_PATH = path.join(__dirname, 'templates-100-queue.json');
const OPTIMIZE_SCRIPT = path.join(__dirname, 'optimize-assets.mjs');

function autoOptimizeAsset(slug, slotFile, targetPath, { removeThumb = false, refreshThumb = false } = {}) {
  try {
    if (removeThumb) {
      const thumbPath = path.join(TEMPLATES_DIR, slug, 'assets', 'thumb.jpg');
      if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath);
    }
    if (fs.existsSync(OPTIMIZE_SCRIPT)) {
      if (refreshThumb) {
        execFileSync(process.execPath, [OPTIMIZE_SCRIPT, '--slug', slug], { cwd: ROOT, stdio: 'ignore' });
      } else if (targetPath && fs.existsSync(targetPath)) {
        execFileSync(process.execPath, [OPTIMIZE_SCRIPT, '--file', targetPath], { cwd: ROOT, stdio: 'ignore' });
      }
    }
  } catch {
    // Non-blocking: never fail a batch if image optimizer is unavailable
  }
}

const SLOTS = {
  'hero-bg.jpg': { label: 'Cover / Hero Utama', target_width: 1080, target_height: 1920, aspect_ratio: '9:16' },
  'groom.jpg': { label: 'Foto Mempelai Pria', target_width: 900, target_height: 1200, aspect_ratio: '3:4' },
  'bride.jpg': { label: 'Foto Mempelai Wanita', target_width: 900, target_height: 1200, aspect_ratio: '3:4' },
  'gallery-1.jpg': { label: 'Galeri Prewedding 1', target_width: 1200, target_height: 900, aspect_ratio: '4:3' },
  'gallery-2.jpg': { label: 'Galeri Prewedding 2', target_width: 1200, target_height: 900, aspect_ratio: '4:3' }
};

function loadQueueItem(slug) {
  let queueItem = null;
  try {
    const q = JSON.parse(fs.readFileSync(QUEUE_PATH, 'utf8'));
    queueItem = (q.items || []).find((item) => item.slug === slug) || null;
  } catch {
    queueItem = null;
  }
  let templateMeta = null;
  try {
    const tp = path.join(TEMPLATES_DIR, slug, 'template.json');
    if (fs.existsSync(tp)) templateMeta = JSON.parse(fs.readFileSync(tp, 'utf8'));
  } catch {
    templateMeta = null;
  }
  if (!queueItem && !templateMeta) return null;
  return {
    ...(templateMeta || {}),
    ...(queueItem || {}),
    motifs: queueItem?.motifs || templateMeta?.description || null
  };
}

function resolveHeroStyle(slug, category, name) {
  const hay = `${slug} ${category} ${name}`.toLowerCase();
  if (/aqiqah|akikah/.test(hay)) {
    return {
      occasion: 'Islamic baby Aqiqah & Tasmiyah celebration invitation cover background',
      atmosphere: 'gentle dreamy pastel lighting, refined soft architectural Islamic arch framing, delicate botanicals and crescent accents, serene joyful nursery-inspired fine art aesthetic'
    };
  }
  if (/khitan|sunat/.test(hay)) {
    return {
      occasion: 'Islamic circumcision (Walimatul Khitan) celebration invitation cover background',
      atmosphere: 'warm dignified celebratory lighting, refined mosque dome arch or Nusantara decorative framing, uplifting festive family fine art aesthetic'
    };
  }
  if (/sweet17|sweet seventeen/.test(hay)) {
    return {
      occasion: 'glamorous Sweet Seventeen birthday party invitation cover background',
      atmosphere: 'sparkling soft bokeh fairy lights, satin pastel balloons and ribbon accents framing the edges, chic editorial luxury party aesthetic'
    };
  }
  if (/safari|kids/.test(hay)) {
    return {
      occasion: 'cheerful tropical safari kids birthday party invitation cover background',
      atmosphere: 'lush tropical monstera and palm leaves framing the border, warm sunny golden-hour glow, charming storybook watercolor and editorial illustration finish'
    };
  }
  if (/birthday|ulang tahun/.test(hay)) {
    return {
      occasion: 'elegant milestone birthday celebration gala invitation cover background',
      atmosphere: 'warm celebratory champagne bokeh lights, refined art-deco or festive framing around the borders, upscale editorial evening gala aesthetic'
    };
  }
  if (/lamaran|engagement|sangjit|teapai/.test(hay)) {
    return {
      occasion: 'romantic luxury engagement (Lamaran) invitation cover background',
      atmosphere: 'delicate botanical or floral border framing, soft silk drapery and warm golden studio lighting, intimate refined stationery fine art finish'
    };
  }
  if (/syukuran|gala/.test(hay)) {
    return {
      occasion: 'formal warm family thanksgiving & gala invitation cover background',
      atmosphere: 'refined architectural paneling, warm chandelier ambient glow in the upper corners, timeless ceremonial fine art editorial aesthetic'
    };
  }
  if (category === 'Islami' || /islami|maroko|andalusia|cordoba|madinah|alhambra|ramadhan|quba|nabawi|fez|istanbul|damascus|baitullah|taj/.test(hay)) {
    return {
      occasion: 'luxury Islamic wedding invitation cover background',
      atmosphere: 'ornate Islamic geometric arabesque and Moorish arch framing around the borders, warm lantern glow, serene architectural fine art editorial finish'
    };
  }
  if (category === 'Floral' || /floral|botanical|sakura|garden|peony|rose|wisteria|lavender|meadow|orchid|eucalyptus|camellia|dahlia|magnolia|sunflower|tulip|lotus|wildflower|olive/.test(hay)) {
    return {
      occasion: 'luxury botanical & floral wedding invitation cover background',
      atmosphere: 'lush painterly blooms and foliage gracefully framing the top and bottom borders, soft sunlit silk or textured cotton paper backdrop, romantic fine art stationery aesthetic'
    };
  }
  if (category === 'Luxury' || /luxury|velvet|marble|baroque|gatsby|ballroom|champagne|chateau|palazzo|obsidian|crystal|emerald|sapphire|ruby|pearl|amalfi|riviera/.test(hay)) {
    return {
      occasion: 'ultra-luxury editorial wedding invitation cover background',
      atmosphere: 'opulent architectural molding, metallic foil filigree framing, dramatic soft chiaroscuro chandelier light, haute-couture fine art stationery finish'
    };
  }
  if (category === 'Modern' || category === 'Minimalis' || /modern|minimalis|editorial|kinfolk|scandi|zen|glass|clay|boho|coastal|cinema|film|coquette|monochrome|terracotta/.test(hay)) {
    return {
      occasion: 'contemporary editorial wedding invitation cover background',
      atmosphere: 'clean architectural minimalism, tactile natural plaster or linen texture, sculpted sunlit shadow play, refined modern gallery aesthetic'
    };
  }
  return {
    occasion: `luxury Indonesian traditional heritage wedding invitation cover background (${category} theme)`,
    atmosphere: 'authentic Nusantara architectural and textile-inspired border framing, warm ceremonial lighting, high-end fine art editorial finish'
  };
}

function buildPrompt(slotFile, slug, item) {
  const spec = SLOTS[slotFile];
  const name = item?.name || slug.split('-').map((s) => s[0].toUpperCase() + s.slice(1)).join(' ');
  const category = item?.category || 'Tradisional';
  const motifs = item?.motifs || `ornamen khas tema ${name}`;
  const primary = item?.primary_color || '#2c1e1a';
  const accent = item?.accent_color || '#e2c16b';

  if (slotFile === 'hero-bg.jpg') {
    const style = resolveHeroStyle(slug, category, name);
    return `Vertical 9:16 (${spec.target_width}x${spec.target_height}px) ${style.occasion} for "${name}". Featuring authentic ${motifs}, cohesive color harmony of ${primary} and ${accent} accents, ${style.atmosphere}, with generous clean unobstructed center negative space for elegant typography overlay. STRICTLY NO text, NO letters, NO words, NO calligraphy, NO numbers, NO people, NO faces, NO watermark, NO logos.`;
  }
  if (slotFile === 'groom.jpg') {
    return `Vertical 3:4 (${spec.target_width}x${spec.target_height}px) luxury editorial wedding portrait of an Indonesian groom wearing authentic traditional attire inspired by "${name}" (${motifs}), palette ${primary} with ${accent} gold details, dignified warm smile, waist-up centered composition, ultra-realistic photography, NO text, NO watermark.`;
  }
  if (slotFile === 'bride.jpg') {
    return `Vertical 3:4 (${spec.target_width}x${spec.target_height}px) luxury editorial wedding portrait of an Indonesian bride wearing authentic traditional bridal attire and headpiece inspired by "${name}" (${motifs}), palette ${primary} with ${accent} gold accents, graceful radiant expression, waist-up centered composition, ultra-realistic photography, NO text, NO watermark.`;
  }
  if (slotFile === 'gallery-1.jpg') {
    return `Horizontal 4:3 (${spec.target_width}x${spec.target_height}px) romantic luxury Indonesian prewedding photograph styled for "${name}" (${motifs}), couple standing gracefully in an ornate heritage venue with palette ${primary} and ${accent}, cinematic warm lighting, NO text, NO watermark.`;
  }
  return `Horizontal 4:3 (${spec.target_width}x${spec.target_height}px) intimate luxury editorial wedding celebration scene for "${name}" featuring authentic ${motifs}, decor details in ${primary} and ${accent} tones, warm romantic ambiance, NO text, NO watermark.`;
}

function readStatus(templateDir) {
  const p = path.join(templateDir, 'asset-status.json');
  if (!fs.existsSync(p)) return { version: 1, updated_at: new Date().toISOString(), assets: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    return { version: 1, updated_at: new Date().toISOString(), assets: parsed.assets || {} };
  } catch {
    return { version: 1, updated_at: new Date().toISOString(), assets: {} };
  }
}

function saveStatus(templateDir, doc) {
  doc.updated_at = new Date().toISOString();
  fs.writeFileSync(path.join(templateDir, 'asset-status.json'), `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
}

const [cmd, slug, slotFile, arg4, arg5] = process.argv.slice(2);

if (cmd === 'report') {
  const dirs = fs.readdirSync(TEMPLATES_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  let flagged = 0;
  for (const dir of dirs) {
    const p = path.join(TEMPLATES_DIR, dir, 'asset-status.json');
    if (!fs.existsSync(p)) continue;
    const doc = readStatus(path.join(TEMPLATES_DIR, dir));
    const pending = Object.entries(doc.assets).filter(([, v]) => v?.status === 'placeholder' || v?.status === 'missing');
    if (pending.length) {
      flagged += 1;
      console.log(`${dir}: ${pending.map(([k]) => k).join(', ')}`);
    }
  }
  console.log(`TOTAL_TEMPLATES_NEEDING_NANO_BANANA=${flagged}`);
  process.exit(0);
}

if (!slug || !SLOTS[slotFile]) {
  console.error('Usage: node automation/mark-asset-status.mjs <fallback|ready|report> <slug> <slotFile> ...');
  process.exit(1);
}

const templateDir = path.join(TEMPLATES_DIR, slug);
const assetsDir = path.join(templateDir, 'assets');
fs.mkdirSync(assetsDir, { recursive: true });
const spec = SLOTS[slotFile];
const item = loadQueueItem(slug);
const doc = readStatus(templateDir);

if (cmd === 'fallback') {
  const fallbackRel = arg4 || 'frontend/templates/bali-agung/assets/hero-bg.jpg';
  const reason = arg5 || 'nano_banana_rate_limit';
  const srcPath = path.resolve(ROOT, fallbackRel);
  if (!fs.existsSync(srcPath)) {
    console.error(`Fallback source not found: ${srcPath}`);
    process.exit(1);
  }
  const destPath = path.join(assetsDir, slotFile);
  fs.copyFileSync(srcPath, destPath);
  doc.assets[slotFile] = {
    status: 'placeholder',
    source_fallback: fallbackRel.replace(/\\/g, '/'),
    target_width: spec.target_width,
    target_height: spec.target_height,
    aspect_ratio: spec.aspect_ratio,
    prompt: buildPrompt(slotFile, slug, item),
    reason
  };
  saveStatus(templateDir, doc);
  autoOptimizeAsset(slug, slotFile, destPath, { removeThumb: slotFile === 'hero-bg.jpg' });
  console.log(`MARKED_PLACEHOLDER ${slug}/${slotFile} <- ${fallbackRel} (${reason})`);
  process.exit(0);
}

if (cmd === 'ready') {
  const status = arg4 === 'pack_reused' ? 'pack_reused' : 'custom_ready';
  doc.assets[slotFile] = {
    status,
    source_fallback: status === 'pack_reused' ? (arg5 || null) : null,
    target_width: spec.target_width,
    target_height: spec.target_height,
    aspect_ratio: spec.aspect_ratio,
    prompt: buildPrompt(slotFile, slug, item),
    reason: null
  };
  saveStatus(templateDir, doc);
  const destPath = path.join(assetsDir, slotFile);
  autoOptimizeAsset(slug, slotFile, destPath, { refreshThumb: slotFile === 'hero-bg.jpg' && status === 'custom_ready' });
  console.log(`MARKED_${status.toUpperCase()} ${slug}/${slotFile}`);
  process.exit(0);
}

console.error(`Unknown command: ${cmd}`);
process.exit(1);

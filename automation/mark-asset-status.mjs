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
  try {
    const q = JSON.parse(fs.readFileSync(QUEUE_PATH, 'utf8'));
    return (q.items || []).find((item) => item.slug === slug) || null;
  } catch {
    return null;
  }
}

function buildPrompt(slotFile, slug, item) {
  const spec = SLOTS[slotFile];
  const name = item?.name || slug.split('-').map((s) => s[0].toUpperCase() + s.slice(1)).join(' ');
  const category = item?.category || 'Tradisional';
  const motifs = item?.motifs || `ornamen khas tema ${name}`;
  const primary = item?.primary_color || '#2c1e1a';
  const accent = item?.accent_color || '#e2c16b';

  if (slotFile === 'hero-bg.jpg') {
    return `Vertical 9:16 (${spec.target_width}x${spec.target_height}px) luxury wedding invitation cover background for "${name}" (${category} Indonesian heritage theme). Featuring authentic ${motifs}, rich color harmony of ${primary} and warm ${accent} gold accents, refined architectural framing with subtle atmospheric lighting and clean center negative space for elegant typography overlay. High-end editorial photography and fine art finish, NO text, NO letters, NO watermark.`;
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

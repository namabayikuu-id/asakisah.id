#!/usr/bin/env node
/**
 * Priority Queue, Anti-Loop Preflight & Checkpoint Gate
 * for Upgrading Placeholder hero-bg.jpg Decorations via Nano Banana
 *
 * Commands:
 *   node automation/hero-upgrade-gate.mjs preflight [--limit 6]
 *   node automation/hero-upgrade-gate.mjs next [--limit 6]
 *   node automation/hero-upgrade-gate.mjs prompt <slug>
 *   node automation/hero-upgrade-gate.mjs stats
 *   node automation/hero-upgrade-gate.mjs checkpoint [--push] [--batch <N>] [--note "..."]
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

const DEFAULT_LIMIT = 6;

function runSafe(bin, args) {
  try {
    return execFileSync(bin, args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    }).trim();
  } catch {
    return null;
  }
}

function parseFlags(args) {
  const flags = { _: [] };
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === '--push') {
      flags.push = true;
    } else if (token.startsWith('--') && i + 1 < args.length) {
      flags[token.slice(2)] = args[i + 1];
      i += 1;
    } else {
      flags._.push(token);
    }
  }
  return flags;
}

function loadQueueMap() {
  const map = new Map();
  try {
    const q = JSON.parse(fs.readFileSync(QUEUE_PATH, 'utf8'));
    for (const item of q.items || []) {
      if (item?.slug) map.set(item.slug, item);
    }
  } catch {
    // ignore
  }
  return map;
}

function loadTemplateMeta(slug, queueMap) {
  const qItem = queueMap.get(slug) || null;
  let tMeta = null;
  try {
    const tp = path.join(TEMPLATES_DIR, slug, 'template.json');
    if (fs.existsSync(tp)) tMeta = JSON.parse(fs.readFileSync(tp, 'utf8'));
  } catch {
    tMeta = null;
  }
  const fallbackName = slug
    .split('-')
    .map((s) => (s ? s[0].toUpperCase() + s.slice(1) : ''))
    .join(' ');
  return {
    slug,
    name: qItem?.name || tMeta?.name || fallbackName,
    category: qItem?.category || tMeta?.category || 'Tradisional',
    primary_color: qItem?.primary_color || tMeta?.primary_color || '#2c1e1a',
    accent_color: qItem?.accent_color || tMeta?.accent_color || '#e2c16b',
    motifs: qItem?.motifs || tMeta?.description || `ornamen khas tema ${qItem?.name || tMeta?.name || fallbackName}`
  };
}

/**
 * Priority tier (lower = upgraded earlier) so the most visually mismatched
 * fallback covers (e.g. kids birthday using Sunda wedding cover) get fixed first.
 */
function priorityRank(meta) {
  const hay = `${meta.slug} ${meta.category} ${meta.name}`.toLowerCase();
  if (meta.category === 'Ulang Tahun' || /birthday|sweet17|ulang-tahun/.test(hay)) return 10;
  if (meta.category === 'Khitanan' || /aqiqah|khitan/.test(hay)) return 20;
  if (/lamaran|engagement/.test(hay)) return 30;
  if (meta.category === 'Floral') return 40;
  if (meta.category === 'Modern') return 50;
  if (meta.category === 'Luxury') return 60;
  if (meta.category === 'Islami' || meta.category === 'Minimalis') return 70;
  return 80; // Tradisional
}

function buildHeroPrompt(meta) {
  const hay = `${meta.slug} ${meta.category} ${meta.name}`.toLowerCase();
  let occasion = `luxury Indonesian traditional heritage wedding invitation cover background (${meta.category} theme)`;
  let atmosphere =
    'authentic Nusantara architectural and textile-inspired border framing, warm ceremonial lighting, high-end fine art editorial finish';

  if (/aqiqah|akikah/.test(hay)) {
    occasion = 'Islamic baby Aqiqah & Tasmiyah celebration invitation cover background';
    atmosphere =
      'gentle dreamy pastel lighting, refined soft architectural Islamic arch framing, delicate botanicals and crescent accents, serene joyful fine art stationery aesthetic';
  } else if (/khitan|sunat/.test(hay)) {
    occasion = 'Islamic circumcision (Walimatul Khitan) celebration invitation cover background';
    atmosphere =
      'warm dignified celebratory lighting, refined mosque dome arch or Nusantara decorative framing, uplifting festive family fine art aesthetic';
  } else if (/sweet17|sweet seventeen/.test(hay)) {
    occasion = 'glamorous Sweet Seventeen birthday party invitation cover background';
    atmosphere =
      'sparkling soft bokeh fairy lights, satin pastel balloons and ribbon accents framing the edges, chic editorial luxury party aesthetic';
  } else if (/safari|kids/.test(hay)) {
    occasion = 'cheerful tropical safari kids birthday party invitation cover background';
    atmosphere =
      'lush tropical monstera and palm leaves framing the border, warm sunny golden-hour glow, charming storybook watercolor and editorial illustration finish';
  } else if (/birthday|ulang tahun/.test(hay)) {
    occasion = 'elegant milestone birthday celebration gala invitation cover background';
    atmosphere =
      'warm celebratory champagne bokeh lights, refined art-deco or festive framing around the borders, upscale editorial evening gala aesthetic';
  } else if (/lamaran|engagement|sangjit|teapai/.test(hay)) {
    occasion = 'romantic luxury engagement (Lamaran) invitation cover background';
    atmosphere =
      'delicate botanical or floral border framing, soft silk drapery and warm golden studio lighting, intimate refined stationery fine art finish';
  } else if (/syukuran|gala/.test(hay)) {
    occasion = 'formal warm family thanksgiving & gala invitation cover background';
    atmosphere =
      'refined architectural paneling, warm chandelier ambient glow in the upper corners, timeless ceremonial fine art editorial aesthetic';
  } else if (
    meta.category === 'Islami' ||
    /islami|maroko|andalusia|cordoba|madinah|alhambra|ramadhan|quba|nabawi|fez|istanbul|damascus|baitullah|taj/.test(hay)
  ) {
    occasion = 'luxury Islamic wedding invitation cover background';
    atmosphere =
      'ornate Islamic geometric arabesque and Moorish arch framing around the borders, warm lantern glow, serene architectural fine art editorial finish';
  } else if (
    meta.category === 'Floral' ||
    /floral|botanical|sakura|garden|peony|rose|wisteria|lavender|meadow|orchid|eucalyptus|camellia|dahlia|magnolia|sunflower|tulip|lotus|wildflower|olive/.test(
      hay
    )
  ) {
    occasion = 'luxury botanical & floral wedding invitation cover background';
    atmosphere =
      'lush painterly blooms and foliage gracefully framing the top and bottom borders, soft sunlit silk or textured cotton paper backdrop, romantic fine art stationery aesthetic';
  } else if (
    meta.category === 'Luxury' ||
    /luxury|velvet|marble|baroque|gatsby|ballroom|champagne|chateau|palazzo|obsidian|crystal|emerald|sapphire|ruby|pearl|amalfi|riviera/.test(
      hay
    )
  ) {
    occasion = 'ultra-luxury editorial wedding invitation cover background';
    atmosphere =
      'opulent architectural molding, metallic foil filigree framing, dramatic soft chiaroscuro chandelier light, haute-couture fine art stationery finish';
  } else if (
    meta.category === 'Modern' ||
    meta.category === 'Minimalis' ||
    /modern|minimalis|editorial|kinfolk|scandi|zen|glass|clay|boho|coastal|cinema|film|coquette|monochrome|terracotta/.test(
      hay
    )
  ) {
    occasion = 'contemporary editorial wedding invitation cover background';
    atmosphere =
      'clean architectural minimalism, tactile natural plaster or linen texture, sculpted sunlit shadow play, refined modern gallery aesthetic';
  }

  return `Vertical 9:16 (1080x1920px) ${occasion} for "${meta.name}". Featuring authentic ${meta.motifs}, cohesive color harmony of ${meta.primary_color} and ${meta.accent_color} accents, ${atmosphere}, with generous clean unobstructed center negative space for elegant typography overlay. STRICTLY NO text, NO letters, NO words, NO calligraphy, NO numbers, NO people, NO faces, NO watermark, NO logos.`;
}

function scanTemplates() {
  const queueMap = loadQueueMap();
  const dirs = fs
    .readdirSync(TEMPLATES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const pending = [];
  let readyCount = 0;

  for (const slug of dirs) {
    const sp = path.join(TEMPLATES_DIR, slug, 'asset-status.json');
    if (!fs.existsSync(sp)) {
      readyCount += 1;
      continue;
    }
    let doc;
    try {
      doc = JSON.parse(fs.readFileSync(sp, 'utf8'));
    } catch {
      readyCount += 1;
      continue;
    }
    const hero = doc.assets?.['hero-bg.jpg'];
    if (!hero || hero.status === 'placeholder' || hero.status === 'missing') {
      const meta = loadTemplateMeta(slug, queueMap);
      pending.push({
        ...meta,
        priority: priorityRank(meta),
        current_fallback: hero?.source_fallback || null,
        prompt: buildHeroPrompt(meta)
      });
    } else {
      readyCount += 1;
    }
  }

  pending.sort((a, b) => a.priority - b.priority || a.slug.localeCompare(b.slug));
  return { total: dirs.length, readyCount, pending };
}

function getRepoSlug() {
  const remote = runSafe('git', ['remote', 'get-url', 'origin']) || '';
  const match = remote.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/i);
  return match ? match[1] : null;
}

function computeNextHeroBatch(headSha) {
  const rawTags = runSafe('git', ['tag', '-l', 'checkpoint/pre-hero-batch-*']) || '';
  const nums = rawTags
    .split(/\r?\n/)
    .map((t) => {
      const m = t.trim().match(/^checkpoint\/pre-hero-batch-(\d+)$/);
      return m ? Number(m[1]) : 0;
    })
    .filter((n) => n > 0)
    .sort((a, b) => a - b);

  if (nums.length === 0) {
    return { nextBatch: 1, expectedTag: 'checkpoint/pre-hero-batch-1' };
  }

  const maxBatch = nums[nums.length - 1];
  const latestTag = `checkpoint/pre-hero-batch-${maxBatch}`;
  const tagCommit = runSafe('git', ['rev-list', '-n', '1', latestTag]);

  if (tagCommit && headSha && tagCommit === headSha) {
    return { nextBatch: maxBatch, expectedTag: latestTag };
  }
  const nextBatch = maxBatch + 1;
  return { nextBatch, expectedTag: `checkpoint/pre-hero-batch-${nextBatch}` };
}

function pushTag(tagName, commitSha) {
  const pushed = runSafe('git', ['push', 'origin', `refs/tags/${tagName}`]);
  if (pushed !== null) return { pushed: true, method: 'git-push' };
  const repo = getRepoSlug();
  if (!repo) return { pushed: false, method: 'none' };
  const created = runSafe('gh', [
    'api',
    '-X',
    'POST',
    `repos/${repo}/git/refs`,
    '-f',
    `ref=refs/tags/${tagName}`,
    '-f',
    `sha=${commitSha}`
  ]);
  if (created !== null) return { pushed: true, method: 'gh-api-create' };
  return { pushed: false, method: 'failed' };
}

const flags = parseFlags(process.argv.slice(2));
const cmd = flags._[0] || 'preflight';
const limit = Math.max(1, Math.min(20, Number(flags.limit || DEFAULT_LIMIT)));

if (cmd === 'stats') {
  const { total, readyCount, pending } = scanTemplates();
  const byCategory = {};
  for (const item of pending) {
    byCategory[item.category] = (byCategory[item.category] || 0) + 1;
  }
  console.log(
    JSON.stringify(
      {
        total_templates: total,
        unique_heroes_ready: readyCount,
        placeholder_heroes_remaining: pending.length,
        remaining_by_category: byCategory,
        next_up: pending.slice(0, limit).map((i) => ({
          slug: i.slug,
          category: i.category,
          priority: i.priority
        }))
      },
      null,
      2
    )
  );
  process.exit(0);
}

if (cmd === 'next') {
  const { pending } = scanTemplates();
  const slice = pending.slice(0, limit);
  console.log(JSON.stringify(slice, null, 2));
  process.exit(0);
}

if (cmd === 'prompt') {
  const slug = flags._[1];
  if (!slug) {
    console.error('Usage: node automation/hero-upgrade-gate.mjs prompt <slug>');
    process.exit(1);
  }
  const meta = loadTemplateMeta(slug, loadQueueMap());
  console.log(buildHeroPrompt(meta));
  process.exit(0);
}

if (cmd === 'checkpoint') {
  const headSha = runSafe('git', ['rev-parse', 'HEAD']);
  if (!headSha) {
    console.error('Unable to resolve git HEAD');
    process.exit(1);
  }
  const { total, readyCount, pending } = scanTemplates();
  const computed = computeNextHeroBatch(headSha);
  const batchNum = flags.batch ? Number(flags.batch) : computed.nextBatch;
  const tagName = `checkpoint/pre-hero-batch-${batchNum}`;
  const note =
    flags.note ||
    `Checkpoint pre-hero-batch-${batchNum} (ready=${readyCount}/${total}, remaining=${pending.length})`;

  const existing = runSafe('git', ['rev-parse', '-q', '--verify', `refs/tags/${tagName}`]);
  if (!existing) {
    execFileSync('git', ['tag', '-a', tagName, headSha, '-m', note], { cwd: ROOT, stdio: 'pipe' });
  }
  let pushRes = { pushed: false, method: 'skipped' };
  if (flags.push) {
    pushRes = pushTag(tagName, headSha);
  }
  console.log(
    `HERO_CHECKPOINT tag=${tagName} base=${headSha.slice(0, 7)} pushed=${pushRes.pushed}(${pushRes.method}) ready=${readyCount}/${total} remaining=${pending.length}`
  );
  process.exit(0);
}

if (cmd === 'preflight') {
  const { total, readyCount, pending } = scanTemplates();
  if (pending.length === 0) {
    console.log(`ALL_HEROES_UPGRADED total=${total} ready=${readyCount} remaining=0`);
    process.exit(0);
  }

  const headSha = runSafe('git', ['rev-parse', 'HEAD']) || 'unknown';
  const originMainSha = runSafe('git', ['rev-parse', 'origin/main']) || 'unknown';
  const mainSynced = headSha !== 'unknown' && originMainSha !== 'unknown' && headSha === originMainSha;

  const { nextBatch, expectedTag } = computeNextHeroBatch(headSha);
  const nextSlugs = pending.slice(0, limit).map((i) => i.slug);

  const repoSlug = getRepoSlug();
  let openHeroPrs = [];
  if (repoSlug) {
    const rawPrs = runSafe('gh', [
      'pr',
      'list',
      '-R',
      repoSlug,
      '--state',
      'open',
      '--limit',
      '30',
      '--json',
      'number,title,headRefName,url,mergeable'
    ]);
    if (rawPrs) {
      try {
        const prs = JSON.parse(rawPrs);
        openHeroPrs = prs.filter((pr) => {
          const hay = `${pr.title || ''} ${pr.headRefName || ''}`.toLowerCase();
          return (
            hay.includes('hero-upgrade') ||
            hay.includes('upgrade-hero') ||
            hay.includes('hero batch')
          );
        });
      } catch {
        // ignore
      }
    }
  }

  const remoteTag = runSafe('git', ['ls-remote', '--tags', 'origin', `refs/tags/${expectedTag}`]);
  const checkpointPushed = Boolean(remoteTag && remoteTag.length > 0);

  if (!mainSynced) {
    console.log(
      `MAIN_OUT_OF_SYNC head=${headSha.slice(0, 7)} origin_main=${originMainSha.slice(0, 7)} action="git fetch origin --prune --tags && git checkout main && git pull --ff-only origin main"`
    );
  }

  if (openHeroPrs.length > 0) {
    const summary = openHeroPrs
      .map((p) => `#${p.number}(${p.headRefName},${p.mergeable || 'UNKNOWN'})`)
      .join(', ');
    console.log(
      `OPEN_PR_DETECTED hero_batch=${nextBatch} prs="${summary}" action="DILARANG generate ulang batch hero yang sama! Verifikasi & merge PR yang sudah ada ke main."`
    );
    process.exit(0);
  }

  console.log(
    `HERO_PREFLIGHT_OK ready=${readyCount}/${total} remaining=${pending.length} next_hero_batch=${nextBatch} checkpoint_tag=${expectedTag} checkpoint_pushed=${checkpointPushed} main_synced=${mainSynced} next_slugs=${nextSlugs.join(',')}`
  );
  process.exit(0);
}

console.error(`Unknown command: ${cmd}. Use preflight | next | prompt | stats | checkpoint`);
process.exit(1);

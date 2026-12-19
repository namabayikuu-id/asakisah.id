#!/usr/bin/env node
/**
 * Portable Template Bundle Push / Pull CLI (zero external dependencies)
 *
 * Usage:
 *   # Push one or all local templates to a remote endpoint:
 *   node automation/sync-bundle.mjs push bali-agung --endpoint https://host/api/invitation-templates/import-bundle --key YOUR_SECRET
 *   node automation/sync-bundle.mjs push all --endpoint https://host/api/invitation-templates/import-bundle --key YOUR_SECRET
 *
 *   # Pull missing templates from a remote server straight into frontend/templates/:
 *   node automation/sync-bundle.mjs pull --base https://host --key YOUR_SECRET
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TEMPLATES_DIR = path.resolve(__dirname, '../frontend/templates');
const ALLOWED_EXTS = new Set([
  '.html', '.css', '.js', '.json', '.jpg', '.jpeg', '.png', '.webp', '.svg', '.gif', '.woff', '.woff2', '.mp3', '.ogg'
]);
const TEXT_EXTS = new Set(['.html', '.css', '.js', '.json', '.svg']);
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[key] = next;
        i += 1;
      } else {
        args[key] = true;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function listLocalSlugs() {
  if (!fs.existsSync(TEMPLATES_DIR)) return [];
  return fs.readdirSync(TEMPLATES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && SLUG_REGEX.test(d.name))
    .map((d) => d.name)
    .filter((slug) => fs.existsSync(path.join(TEMPLATES_DIR, slug, 'index.html')))
    .sort();
}

function buildBundle(slug) {
  const templateDir = path.join(TEMPLATES_DIR, slug);
  if (!fs.existsSync(path.join(templateDir, 'index.html'))) {
    throw new Error(`Template "${slug}" tidak ditemukan di ${templateDir}`);
  }
  const files = [];
  const walk = (dir, relPrefix = '') => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(dir, entry.name);
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(fullPath, relPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!ALLOWED_EXTS.has(ext)) continue;
        const isText = TEXT_EXTS.has(ext);
        files.push({
          path: relPath,
          encoding: isText ? 'utf8' : 'base64',
          content: fs.readFileSync(fullPath).toString(isText ? 'utf8' : 'base64')
        });
      }
    }
  };
  walk(templateDir);

  let manifest = null;
  const manifestPath = path.join(templateDir, 'template.json');
  if (fs.existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch {
      manifest = null;
    }
  }

  return {
    format: 'invitation-template-bundle-v1',
    exported_at: new Date().toISOString(),
    slug,
    manifest,
    files
  };
}

function writeBundleToDisk(bundle) {
  const slug = String(bundle?.slug || '').trim().toLowerCase();
  if (!SLUG_REGEX.test(slug)) throw new Error(`Slug tidak valid: ${slug}`);
  const baseDir = path.resolve(TEMPLATES_DIR, slug);
  fs.mkdirSync(baseDir, { recursive: true });

  for (const file of bundle.files || []) {
    const rel = String(file.path || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rel || rel.includes('..')) throw new Error(`Path tidak valid: ${rel}`);
    const targetPath = path.resolve(baseDir, rel);
    if (!targetPath.startsWith(`${baseDir}${path.sep}`)) throw new Error(`Path keluar folder: ${rel}`);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const encoding = file.encoding === 'base64' ? 'base64' : 'utf8';
    fs.writeFileSync(targetPath, Buffer.from(String(file.content ?? ''), encoding));
  }
  return baseDir;
}

async function cmdPush(target, endpoint, syncKey) {
  if (!endpoint) {
    throw new Error('Wajib isi --endpoint <url> atau env TEMPLATE_UPLOAD_ENDPOINT.');
  }
  const slugs = target === 'all' ? listLocalSlugs() : [target];
  const headers = { 'Content-Type': 'application/json' };
  if (syncKey) headers['X-Template-Sync-Key'] = syncKey;

  for (const slug of slugs) {
    const bundle = buildBundle(slug);
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(bundle)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`Gagal push ${slug} (${res.status}): ${data?.message || res.statusText}`);
    }
    console.log(`[OK] Pushed ${slug} (${bundle.files.length} files) -> ${endpoint}`);
  }
}

async function cmdPull(baseUrl, syncKey, overwrite = false) {
  if (!baseUrl) {
    throw new Error('Wajib isi --base <https://server-url> atau env TEMPLATE_REMOTE_BASE.');
  }
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const headers = {};
  if (syncKey) headers['X-Template-Sync-Key'] = syncKey;

  const listRes = await fetch(`${cleanBase}/api/invitation-templates/catalog-sync`, { headers });
  const listData = await listRes.json().catch(() => ({}));
  if (!listRes.ok) {
    throw new Error(`Gagal ambil daftar template (${listRes.status}): ${listData?.message || listRes.statusText}`);
  }

  const localSet = new Set(listLocalSlugs());
  const remoteSlugs = Array.isArray(listData.slugs) ? listData.slugs : [];
  let downloaded = 0;

  for (const slug of remoteSlugs) {
    if (!overwrite && localSet.has(slug)) {
      console.log(`[SKIP] ${slug} sudah ada di folder templates.`);
      continue;
    }
    const res = await fetch(`${cleanBase}/api/invitation-templates/${encodeURIComponent(slug)}/export-bundle`, { headers });
    const bundle = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error(`[FAIL] ${slug}: ${bundle?.message || res.statusText}`);
      continue;
    }
    writeBundleToDisk(bundle);
    downloaded += 1;
    console.log(`[DOWNLOADED] ${slug} -> frontend/templates/${slug}/`);
  }

  console.log(`Selesai. ${downloaded} template baru diunduh ke frontend/templates/.`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0];
  const syncKey = args.key || process.env.TEMPLATE_SYNC_SECRET || '';

  if (command === 'push') {
    const target = args._[1] || 'all';
    const endpoint = args.endpoint || process.env.TEMPLATE_UPLOAD_ENDPOINT || '';
    await cmdPush(target, endpoint, syncKey);
  } else if (command === 'pull') {
    const base = args.base || process.env.TEMPLATE_REMOTE_BASE || '';
    await cmdPull(base, syncKey, Boolean(args.overwrite));
  } else {
    console.log('Usage:\n  node automation/sync-bundle.mjs push <slug|all> --endpoint <url> [--key <secret>]\n  node automation/sync-bundle.mjs pull --base <url> [--key <secret>] [--overwrite]');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});

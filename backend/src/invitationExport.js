import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// =============================================================================
// ZERO-DEPENDENCY PKZIP BUILDER (DEFLATE + IEEE 802.3 CRC32)
// =============================================================================
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime = ((date.getHours() & 0x1f) << 11)
    | ((date.getMinutes() & 0x3f) << 5)
    | ((date.getSeconds() >> 1) & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9)
    | (((date.getMonth() + 1) & 0x0f) << 5)
    | (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

export function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const now = new Date();
  const { dosTime, dosDate } = dosDateTime(now);

  for (const entry of entries) {
    const cleanName = String(entry.name || '').replace(/^\/+/, '').replace(/\\/g, '/');
    if (!cleanName) continue;
    const nameBuf = Buffer.from(cleanName, 'utf8');
    const rawData = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data ?? ''), 'utf8');
    const crc = crc32(rawData);

    // Store already-compressed media as-is; DEFLATE text/code/SVG for smaller ZIPs
    const isPreCompressed = /\.(jpe?g|png|webp|gif|mp3|ogg|mp4|woff2|zip)$/i.test(cleanName);
    let compData = rawData;
    let method = 0; // STORE
    if (!isPreCompressed && rawData.length > 64) {
      const deflated = zlib.deflateRawSync(rawData, { level: 6 });
      if (deflated.length < rawData.length) {
        compData = deflated;
        method = 8; // DEFLATE
      }
    }

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compData.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compData);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compData.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compData.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(centralParts.length / 2, 8);
  eocd.writeUInt16LE(centralParts.length / 2, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

// =============================================================================
// INVITATION EXPORT HELPERS (1-FILE HTML & FULL SELF-HOSTED ZIP)
// =============================================================================
const STUDIO_EXPORT_VERSION = '20270102-03';
const SKIP_TEMPLATE_FILES = new Set([
  'editor.js',
  'editor.css',
  'asset-status.json',
  'template.json',
  'showcase-thumb.jpg',
  'thumb.jpg'
]);

function safeFileSegment(name, fallback = 'file') {
  const cleaned = String(name || '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

function escapeScriptJson(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function rewriteUploadUrlsDeep(value, uploadResolver) {
  if (typeof value === 'string') {
    // Match API upload download or public asset URLs and map to embedded data URI or local zip path
    return value.replace(
      /(?:https?:\/\/[^"'()\s]+)?\/api\/(?:workspace-uploads\/(\d+)\/download|client-portal\/orders\/\d+\/uploads\/(\d+)\/download|public\/invitations\/[a-z0-9-]+\/assets\/(\d+))/gi,
      (full, id1, id2, id3) => {
        const uid = Number(id1 || id2 || id3);
        const mapped = uploadResolver(uid);
        return mapped || full;
      }
    );
  }
  if (Array.isArray(value)) {
    return value.map((item) => rewriteUploadUrlsDeep(item, uploadResolver));
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = rewriteUploadUrlsDeep(v, uploadResolver);
    }
    return out;
  }
  return value;
}

function walkTemplateFiles(rootDir, currentDir = rootDir, list = []) {
  if (!fs.existsSync(currentDir)) return list;
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(currentDir, entry.name);
    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      walkTemplateFiles(rootDir, full, list);
    } else if (entry.isFile()) {
      const base = path.basename(rel);
      if (SKIP_TEMPLATE_FILES.has(base)) continue;
      if (rel === 'index.html') continue;
      list.push({ rel, full });
    }
  }
  return list;
}

function stripEditorAndWorkspaceScripts(html) {
  return html
    .replace(/<script[^>]+src=["'][^"']*editor\.js(?:\?[^"']*)?["'][^>]*>\s*<\/script>/gi, '')
    .replace(/<script[^>]+src=["'][^"']*workspace-assets\.js(?:\?[^"']*)?["'][^>]*>\s*<\/script>/gi, '')
    .replace(/<link[^>]+href=["'][^"']*editor\.css(?:\?[^"']*)?["'][^>]*>/gi, '');
}

function buildSnapshotPayload({
  mode,
  templateSlug,
  templateName,
  studioCssUrl,
  invitationTitle,
  designData,
  assetData,
  shareConfig,
  rsvps,
  backsoundSrc,
  expiresAt
}) {
  return {
    offlineExport: true,
    exportMode: mode,
    studioCssUrl,
    template_slug: templateSlug,
    template_name: templateName,
    title: invitationTitle || templateName || 'Undangan Digital',
    design: designData || {},
    assets: {
      ...(assetData || {}),
      backsound_src: backsoundSrc || null
    },
    share_config: shareConfig || {},
    rsvps: Array.isArray(rsvps) ? rsvps : [],
    exported_at: new Date().toISOString(),
    expires_at: expiresAt || null
  };
}

function injectExportBoot(html, { templateSlug, templateName, snapshot, studioJsUrl, headInsert = '' }) {
  let out = stripEditorAndWorkspaceScripts(html);
  if (snapshot.title) {
    const safeTitle = String(snapshot.title).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    if (/<title>[\s\S]*?<\/title>/i.test(out)) {
      out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
    }
  }

  if (headInsert) {
    if (/<head[^>]*>/i.test(out)) {
      out = out.replace(/<head[^>]*>/i, (m) => `${m}\n  ${headInsert}`);
    } else {
      out = `${headInsert}\n${out}`;
    }
  }

  const bootBlock = `
  <script>
    window.CANVA_STUDIO_CONFIG = ${escapeScriptJson({ slug: templateSlug, name: templateName || templateSlug })};
    window.__ASAKISAH_STATIC_SNAPSHOT__ = ${escapeScriptJson(snapshot)};
  </script>
  <script src="${studioJsUrl}"></script>`;

  if (/<\/body>/i.test(out)) {
    out = out.replace(/<\/body>/i, `${bootBlock}\n</body>`);
  } else {
    out = `${out}\n${bootBlock}`;
  }
  return out;
}

/**
 * Mode A: Single-file lightweight HTML export.
 * All core template assets (CSS, JS, ornaments, illustrations, 3D sprites, preset music)
 * are referenced directly from the main template URL on Asakisah.id via <base href>,
 * while the client's personal uploaded photos/audio are embedded inline so they continue
 * working permanently even after the 30-day server cleanup removes client uploads.
 */
export function buildStandaloneHtmlExport({
  templateDir,
  templateSlug,
  templateName,
  publicBaseUrl,
  invitationTitle,
  designData,
  assetData,
  shareConfig,
  rsvps,
  uploads,
  presetMusicFile,
  expiresAt
}) {
  const indexPath = path.join(templateDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error('File utama template tidak ditemukan di server.');
  }
  const baseOrigin = String(publicBaseUrl || 'https://asakisah.id').replace(/\/+$/, '');
  const templateBaseUrl = `${baseOrigin}/templates/${encodeURIComponent(templateSlug)}/`;

  // Map client uploads -> inline data URIs (or R2 CDN URL when offloaded)
  const uploadMap = new Map();
  for (const u of uploads || []) {
    if (u?.public_url && /^https?:\/\//i.test(u.public_url)) {
      uploadMap.set(Number(u.id), u.public_url);
      continue;
    }
    if (!u?.file_data) continue;
    const buf = Buffer.isBuffer(u.file_data) ? u.file_data : Buffer.from(u.file_data);
    if (buf.length > 0 && buf.length <= 3_800_000) {
      uploadMap.set(Number(u.id), `data:${u.mime_type || 'application/octet-stream'};base64,${buf.toString('base64')}`);
    }
  }
  const resolveUpload = (id) => uploadMap.get(Number(id)) || null;

  const rewrittenDesign = rewriteUploadUrlsDeep(designData || {}, resolveUpload);
  const rewrittenAssets = rewriteUploadUrlsDeep(assetData || {}, resolveUpload);

  const backsoundId = Number(assetData?.backsound_upload_id) || null;
  let backsoundSrc = null;
  if (assetData?.backsound_preset_url && /^https?:\/\//i.test(assetData.backsound_preset_url)) {
    backsoundSrc = assetData.backsound_preset_url;
  } else if (presetMusicFile) {
    backsoundSrc = `${baseOrigin}/${String(presetMusicFile).replace(/^\/+/, '')}`;
  } else if (backsoundId && uploadMap.has(backsoundId)) {
    backsoundSrc = uploadMap.get(backsoundId);
  }

  let rawHtml = fs.readFileSync(indexPath, 'utf8');
  // Rewrite ../../assets/... (e.g. template default music) into absolute URLs on main server
  rawHtml = rawHtml.replace(/(["'])\.\.\/\.\.\/(assets\/[^"']+)\1/gi, `$1${baseOrigin}/$2$1`);

  const snapshot = buildSnapshotPayload({
    mode: 'html',
    templateSlug,
    templateName,
    studioCssUrl: `${baseOrigin}/templates/canva-studio.css?v=${STUDIO_EXPORT_VERSION}`,
    invitationTitle,
    designData: rewrittenDesign,
    assetData: rewrittenAssets,
    shareConfig,
    rsvps,
    backsoundSrc,
    expiresAt
  });

  const finalHtml = injectExportBoot(rawHtml, {
    templateSlug,
    templateName,
    snapshot,
    studioJsUrl: `${baseOrigin}/templates/canva-studio.js?v=${STUDIO_EXPORT_VERSION}`,
    headInsert: `<base href="${templateBaseUrl}" />`
  });

  return Buffer.from(finalHtml, 'utf8');
}

/**
 * Mode B: Complete self-hosted ZIP archive export.
 * Bundles index.html, all template assets (CSS, JS, images, sprites), studio runtime,
 * preset music, client custom uploads (in uploads/), and deployment instructions.
 */
export function buildFullZipExport({
  templatesDir,
  frontendDir,
  templateSlug,
  templateName,
  invitationTitle,
  designData,
  assetData,
  shareConfig,
  rsvps,
  uploads,
  presetMusicFile,
  expiresAt
}) {
  const templateDir = path.join(templatesDir, templateSlug);
  const indexPath = path.join(templateDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error('File utama template tidak ditemukan di server.');
  }

  const zipEntries = [];
  const addedPaths = new Set();
  const pushEntry = (name, data) => {
    const clean = String(name).replace(/^\/+/, '').replace(/\\/g, '/');
    if (addedPaths.has(clean)) return;
    addedPaths.add(clean);
    zipEntries.push({ name: clean, data });
  };

  // 1. Copy all template static files (CSS, JS, assets/*, legacy *_files/*)
  for (const file of walkTemplateFiles(templateDir)) {
    pushEntry(file.rel, fs.readFileSync(file.full));
  }

  // 2. Bundle Design Studio runtime locally in vendor/ so ZIP works 100% offline/self-hosted
  for (const vendorFile of ['canva-studio.js', 'canva-studio.css']) {
    const full = path.join(templatesDir, vendorFile);
    if (fs.existsSync(full)) {
      pushEntry(`vendor/${vendorFile}`, fs.readFileSync(full));
    }
  }

  // 3. Bundle client uploads into uploads/<id>-<filename> (or keep R2 CDN public_url)
  const uploadMap = new Map();
  for (const u of uploads || []) {
    if (u?.file_data && u.file_data.length > 0) {
      const buf = Buffer.isBuffer(u.file_data) ? u.file_data : Buffer.from(u.file_data);
      const localRel = `uploads/${u.id}-${safeFileSegment(u.original_name, 'media')}`;
      pushEntry(localRel, buf);
      uploadMap.set(Number(u.id), localRel);
    } else if (u?.public_url) {
      uploadMap.set(Number(u.id), String(u.public_url));
    }
  }
  const resolveUpload = (id) => uploadMap.get(Number(id)) || null;

  const rewrittenDesign = rewriteUploadUrlsDeep(designData || {}, resolveUpload);
  const rewrittenAssets = rewriteUploadUrlsDeep(assetData || {}, resolveUpload);

  // 4. Bundle selected preset music (if local) or reference R2 CDN URL, plus template default audio
  const backsoundId = Number(assetData?.backsound_upload_id) || null;
  let backsoundSrc = null;
  if (presetMusicFile) {
    const cleanRel = String(presetMusicFile).replace(/^\/+/, '');
    const musicAbs = path.join(frontendDir, cleanRel);
    if (fs.existsSync(musicAbs)) {
      const targetRel = `music/${path.basename(musicAbs)}`;
      pushEntry(targetRel, fs.readFileSync(musicAbs));
      backsoundSrc = targetRel;
    } else if (assetData?.backsound_preset_url) {
      backsoundSrc = String(assetData.backsound_preset_url);
    }
  } else if (assetData?.backsound_preset_url) {
    backsoundSrc = String(assetData.backsound_preset_url);
  } else if (backsoundId && uploadMap.has(backsoundId)) {
    backsoundSrc = uploadMap.get(backsoundId);
  }

  let rawHtml = fs.readFileSync(indexPath, 'utf8');
  rawHtml = rawHtml.replace(/(["'])\.\.\/\.\.\/(assets\/music\/[^"']+)\1/gi, (full, quote, relMusic) => {
    const absMusic = path.join(frontendDir, relMusic);
    if (fs.existsSync(absMusic)) {
      const targetRel = `music/${path.basename(absMusic)}`;
      pushEntry(targetRel, fs.readFileSync(absMusic));
      return `${quote}${targetRel}${quote}`;
    }
    return full;
  });

  const snapshot = buildSnapshotPayload({
    mode: 'zip',
    templateSlug,
    templateName,
    studioCssUrl: 'vendor/canva-studio.css',
    invitationTitle,
    designData: rewrittenDesign,
    assetData: rewrittenAssets,
    shareConfig,
    rsvps,
    backsoundSrc,
    expiresAt
  });

  const finalHtml = injectExportBoot(rawHtml, {
    templateSlug,
    templateName,
    snapshot,
    studioJsUrl: 'vendor/canva-studio.js'
  });

  pushEntry('index.html', Buffer.from(finalHtml, 'utf8'));

  const readme = [
    `PAKET UNDANGAN DIGITAL MANDIRI — ${invitationTitle || templateName}`,
    '====================================================================',
    '',
    'Paket ZIP ini berisi seluruh file undangan digital Anda (HTML, CSS, JS, gambar,',
    'musik latar, dan semua hasil editan Design Studio) agar dapat Anda simpan atau',
    'hosting sendiri selamanya setelah masa aktif 30 hari di server berakhir.',
    '',
    'CARA MEMBUKA / DEPLOY GRATIS:',
    '1. Preview di komputer: Ekstrak ZIP ini lalu buka file index.html di browser.',
    '2. Hosting gratis paling mudah (Netlify Drop):',
    '   - Buka https://app.netlify.com/drop',
    '   - Tarik & lepaskan (drag & drop) folder hasil ekstrak ZIP ini.',
    '   - Undangan langsung online dengan link HTTPS gratis!',
    '3. Alternatif hosting: Upload isi folder ini ke GitHub Pages, Vercel, Cloudflare Pages, atau cPanel.',
    '',
    'PERSONALISED LINK NAMA TAMU:',
    'Tambahkan ?to=Nama+Tamu di akhir URL undangan Anda.',
    'Contoh: https://domain-anda.com/?to=Bapak+Ahmad+%26+Keluarga',
    ''
  ].join('\n');
  pushEntry('README-DEPLOY.txt', Buffer.from(readme, 'utf8'));

  return createZipBuffer(zipEntries);
}

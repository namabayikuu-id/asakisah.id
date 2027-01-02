import crypto from 'node:crypto';

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeR2ObjectKey(key) {
  return String(key || '')
    .replace(/^\/+/, '')
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function normalizePublicBaseUrl(rawUrl) {
  const cleaned = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned) return '';
  try {
    const parsed = new URL(cleaned);
    if (!['http:', 'https:'].includes(parsed.protocol)) return '';
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

export function normalizeR2Config(raw = {}) {
  const accountId = String(raw.accountId || raw.account_id || '').trim();
  const bucketName = String(raw.bucketName || raw.bucket_name || '').trim();
  const accessKeyId = String(raw.accessKeyId || raw.access_key_id || '').trim();
  const secretAccessKey = String(raw.secretAccessKey || raw.secret_access_key || '').trim();
  const publicBaseUrl = normalizePublicBaseUrl(raw.publicBaseUrl || raw.public_base_url || '');
  const enabled = Boolean(raw.enabled ?? true);
  const configured = Boolean(accountId && bucketName && accessKeyId && secretAccessKey && publicBaseUrl);
  return {
    accountId,
    bucketName,
    accessKeyId,
    secretAccessKey,
    publicBaseUrl,
    enabled,
    configured,
    active: Boolean(enabled && configured)
  };
}

export function buildR2PublicUrl(r2Config, objectKey) {
  const base = normalizePublicBaseUrl(r2Config?.publicBaseUrl || r2Config?.public_base_url || '');
  const cleanKey = encodeR2ObjectKey(objectKey);
  if (!base || !cleanKey) return '';
  return `${base}/${cleanKey}`;
}

/**
 * Compute AWS Signature Version 4 headers for Cloudflare R2 S3-compatible endpoint.
 * Zero external dependencies — pure Node.js node:crypto + native fetch.
 */
export function buildR2SignedRequest({ r2Config, method, objectKey, body = Buffer.alloc(0), contentType = '', cacheControl = '' }) {
  const cfg = normalizeR2Config(r2Config);
  if (!cfg.configured) {
    throw Object.assign(new Error('Konfigurasi Cloudflare R2 belum lengkap.'), { status: 400 });
  }
  const cleanAccount = cfg.accountId.replace(/[^a-z0-9]/gi, '');
  const cleanBucket = cfg.bucketName.replace(/[^a-z0-9._-]/gi, '');
  if (!cleanAccount || !cleanBucket) {
    throw Object.assign(new Error('Account ID atau nama Bucket Cloudflare R2 tidak valid.'), { status: 400 });
  }

  const host = `${cleanAccount}.r2.cloudflarestorage.com`;
  const encodedKey = encodeR2ObjectKey(objectKey);
  const canonicalUri = `/${encodeURIComponent(cleanBucket)}/${encodedKey}`;
  const url = `https://${host}${canonicalUri}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = 'auto';
  const service = 's3';

  const payloadBuf = Buffer.isBuffer(body) ? body : Buffer.from(body || '');
  const payloadHash = sha256Hex(payloadBuf);

  const headersToSign = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate
  };
  if (contentType) headersToSign['content-type'] = contentType;
  if (cacheControl) headersToSign['cache-control'] = cacheControl;

  const sortedKeys = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${String(headersToSign[k]).trim()}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest)
  ].join('\n');

  const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const requestHeaders = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: authorization
  };
  if (contentType) requestHeaders['Content-Type'] = contentType;
  if (cacheControl) requestHeaders['Cache-Control'] = cacheControl;

  return { url, headers: requestHeaders, publicUrl: buildR2PublicUrl(cfg, objectKey) };
}

export async function putR2Object(r2Config, { key, body, contentType = 'application/octet-stream', cacheControl = 'public, max-age=31536000, immutable' }) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const { url, headers, publicUrl } = buildR2SignedRequest({
    r2Config,
    method: 'PUT',
    objectKey: key,
    body: payload,
    contentType,
    cacheControl
  });
  const res = await fetch(url, {
    method: 'PUT',
    headers,
    body: payload
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw Object.assign(
      new Error(`Gagal mengunggah objek ke Cloudflare R2 (HTTP ${res.status}): ${errText.slice(0, 180)}`),
      { status: 502 }
    );
  }
  return {
    key: String(key).replace(/^\/+/, ''),
    publicUrl,
    etag: res.headers.get('etag') || null,
    size: payload.length
  };
}

export async function deleteR2Object(r2Config, key) {
  const { url, headers } = buildR2SignedRequest({
    r2Config,
    method: 'DELETE',
    objectKey: key,
    body: Buffer.alloc(0)
  });
  const res = await fetch(url, { method: 'DELETE', headers });
  if (!res.ok && res.status !== 404) {
    const errText = await res.text().catch(() => '');
    throw Object.assign(
      new Error(`Gagal menghapus objek di Cloudflare R2 (HTTP ${res.status}): ${errText.slice(0, 180)}`),
      { status: 502 }
    );
  }
  return { deleted: true, key };
}

export async function testR2Connection(r2Config) {
  const probeKey = `_healthcheck/asakisah-r2-probe-${Date.now()}.txt`;
  const probeBody = Buffer.from(`Asakisah R2 OK ${new Date().toISOString()}`, 'utf8');
  const uploaded = await putR2Object(r2Config, {
    key: probeKey,
    body: probeBody,
    contentType: 'text/plain; charset=utf-8',
    cacheControl: 'no-store'
  });

  // Check if public CDN URL is reachable too
  let publicReachable = false;
  let publicStatus = null;
  try {
    const pubRes = await fetch(uploaded.publicUrl, { method: 'GET' });
    publicStatus = pubRes.status;
    publicReachable = pubRes.ok;
  } catch {
    publicReachable = false;
  }

  await deleteR2Object(r2Config, probeKey).catch(() => {});
  return {
    writeOk: true,
    publicReachable,
    publicStatus,
    publicUrlExample: buildR2PublicUrl(r2Config, 'musics/contoh-lagu.mp3')
  };
}

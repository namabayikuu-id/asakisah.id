import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

export const GOOGLE_JWKS_URI = 'https://www.googleapis.com/oauth2/v3/certs';
export const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
export const DEFAULT_ADMIN_GOOGLE_EMAILS = ['samuelandi1403@gmail.com'];

const EMAIL_RE = /^\S+@\S+\.\S+$/;
const MAX_ID_TOKEN_LENGTH = 8192;
const DEFAULT_CACHE_TTL_MS = 60 * 60 * 1000;
const MIN_CACHE_TTL_MS = 60 * 1000;
const MAX_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_FETCH_TIMEOUT_MS = 8000;
const DEFAULT_MIN_REFRESH_INTERVAL_MS = 10_000;

export class GoogleAuthError extends Error {
  constructor(message, status = 401) {
    super(message);
    this.name = 'GoogleAuthError';
    this.status = status;
  }
}

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function parseAllowedAdminGoogleEmails(raw, fallback = DEFAULT_ADMIN_GOOGLE_EMAILS) {
  const parsed = String(raw || '')
    .split(',')
    .map((item) => normalizeEmail(item))
    .filter((item) => EMAIL_RE.test(item));
  const list = parsed.length ? parsed : fallback.map((item) => normalizeEmail(item)).filter((item) => EMAIL_RE.test(item));
  return Array.from(new Set(list));
}

export function isAllowedAdminGoogleEmail(email, allowedEmails = DEFAULT_ADMIN_GOOGLE_EMAILS) {
  const normalized = normalizeEmail(email);
  if (!EMAIL_RE.test(normalized)) return false;
  return allowedEmails.some((allowed) => normalizeEmail(allowed) === normalized);
}

export function generateAdminPortalKey() {
  return crypto.randomBytes(24).toString('base64url');
}

export function hashPortalKey(plainKey) {
  return crypto.createHash('sha256').update(String(plainKey || '').trim(), 'utf8').digest('hex');
}

function derivePortalCipherKey(jwtSecret) {
  return crypto.createHash('sha256').update(`asakisah:admin-portal-v1:${String(jwtSecret || '')}`, 'utf8').digest();
}

export function encryptPortalKey(plainKey, jwtSecret) {
  const key = derivePortalCipherKey(jwtSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plainKey || ''), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64')
  };
}

export function decryptPortalKey(encryptedObj, jwtSecret) {
  try {
    if (!encryptedObj || typeof encryptedObj !== 'object') return '';
    const key = derivePortalCipherKey(jwtSecret);
    const iv = Buffer.from(String(encryptedObj.iv || ''), 'base64');
    const tag = Buffer.from(String(encryptedObj.tag || ''), 'base64');
    const data = Buffer.from(String(encryptedObj.data || ''), 'base64');
    if (iv.length !== 12 || tag.length !== 16 || !data.length) return '';
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function verifyAdminPortalGate({
  configuredKey = '',
  configuredKeyHash = '',
  providedKey = '',
  providedIntent = ''
} = {}) {
  const expected = String(configuredKey || '').trim();
  const expectedHexHash = String(configuredKeyHash || '').trim().toLowerCase();
  if (expected) {
    const candidate = String(providedKey || '').trim();
    if (!candidate) return false;
    const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
    const candidateDigest = crypto.createHash('sha256').update(candidate, 'utf8').digest();
    return crypto.timingSafeEqual(expectedDigest, candidateDigest);
  }
  if (/^[0-9a-f]{64}$/.test(expectedHexHash)) {
    const candidate = String(providedKey || '').trim();
    if (!candidate) return false;
    const expectedDigest = Buffer.from(expectedHexHash, 'hex');
    const candidateDigest = crypto.createHash('sha256').update(candidate, 'utf8').digest();
    return crypto.timingSafeEqual(expectedDigest, candidateDigest);
  }
  // Transition fallback before a custom portal key is activated in dashboard or .env:
  // still requires explicit hidden portal entry intent (never sent on public login).
  return String(providedIntent || '').trim() === '1';
}

function parseCacheMaxAgeMs(cacheControlHeader) {
  const match = String(cacheControlHeader || '').match(/max-age=(\d+)/i);
  if (!match) return DEFAULT_CACHE_TTL_MS;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_CACHE_TTL_MS;
  return Math.max(MIN_CACHE_TTL_MS, Math.min(MAX_CACHE_TTL_MS, seconds * 1000));
}

export function createGoogleIdTokenVerifier({
  jwksUri = GOOGLE_JWKS_URI,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
  minRefreshIntervalMs = DEFAULT_MIN_REFRESH_INTERVAL_MS
} = {}) {
  let cachedKeys = new Map();
  let cacheExpiresAt = 0;
  let lastFetchedAt = 0;
  let inFlightFetch = null;

  async function loadJwks({ force = false } = {}) {
    const now = Date.now();
    if (!force && cachedKeys.size > 0 && now < cacheExpiresAt) {
      return cachedKeys;
    }
    if (force && cachedKeys.size > 0 && now - lastFetchedAt < minRefreshIntervalMs) {
      return cachedKeys;
    }
    if (inFlightFetch) {
      return inFlightFetch;
    }

    inFlightFetch = (async () => {
      let response;
      try {
        response = await fetchImpl(jwksUri, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined
        });
      } catch {
        if (cachedKeys.size > 0) return cachedKeys;
        throw new GoogleAuthError('Gagal menghubungi layanan verifikasi Google. Coba lagi sesaat lagi.', 503);
      }

      if (!response?.ok) {
        if (cachedKeys.size > 0) return cachedKeys;
        throw new GoogleAuthError('Layanan verifikasi Google sedang tidak tersedia.', 503);
      }

      let body;
      try {
        body = await response.json();
      } catch {
        if (cachedKeys.size > 0) return cachedKeys;
        throw new GoogleAuthError('Respon sertifikat Google tidak valid.', 503);
      }

      const nextKeys = new Map();
      const rawKeys = Array.isArray(body?.keys) ? body.keys : [];
      for (const jwk of rawKeys) {
        if (!jwk || jwk.kty !== 'RSA' || typeof jwk.kid !== 'string' || !jwk.kid) continue;
        try {
          const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
          nextKeys.set(jwk.kid, publicKey);
        } catch {
          // Ignore malformed individual JWK entries
        }
      }

      if (nextKeys.size === 0) {
        if (cachedKeys.size > 0) return cachedKeys;
        throw new GoogleAuthError('Kunci publik verifikasi Google tidak ditemukan.', 503);
      }

      const fetchedAt = Date.now();
      const ttlMs = parseCacheMaxAgeMs(response.headers?.get?.('cache-control'));
      cachedKeys = nextKeys;
      lastFetchedAt = fetchedAt;
      cacheExpiresAt = fetchedAt + ttlMs;
      return cachedKeys;
    })();

    try {
      return await inFlightFetch;
    } finally {
      inFlightFetch = null;
    }
  }

  return async function verifyGoogleIdToken(idToken, { clientId, nowSec } = {}) {
    const normalizedClientId = String(clientId || '').trim();
    if (!normalizedClientId) {
      throw new GoogleAuthError('Login Google Administrator belum dikonfigurasi di server.', 503);
    }

    const token = String(idToken || '').trim();
    if (!token || token.length > MAX_ID_TOKEN_LENGTH || token.split('.').length !== 3) {
      throw new GoogleAuthError('Token autentikasi Google tidak valid.', 400);
    }

    let decoded;
    try {
      decoded = jwt.decode(token, { complete: true });
    } catch {
      throw new GoogleAuthError('Token autentikasi Google tidak valid.', 401);
    }

    const alg = decoded?.header?.alg;
    const kid = decoded?.header?.kid;
    if (alg !== 'RS256' || typeof kid !== 'string' || !kid.trim()) {
      throw new GoogleAuthError('Algoritma atau identitas kunci token Google tidak valid.', 401);
    }

    let keys = await loadJwks({ force: false });
    let publicKey = keys.get(kid);
    if (!publicKey) {
      keys = await loadJwks({ force: true });
      publicKey = keys.get(kid);
    }
    if (!publicKey) {
      throw new GoogleAuthError('Kunci penandatanganan Google tidak dikenali.', 401);
    }

    let payload;
    try {
      const verifyOptions = {
        algorithms: ['RS256'],
        audience: normalizedClientId,
        issuer: GOOGLE_ISSUERS,
        clockTolerance: 10
      };
      if (Number.isFinite(nowSec)) {
        verifyOptions.clockTimestamp = nowSec;
      }
      payload = jwt.verify(token, publicKey, verifyOptions);
    } catch {
      throw new GoogleAuthError('Token Google tidak valid atau sudah kedaluwarsa. Silakan ulangi masuk.', 401);
    }

    if (!payload || typeof payload !== 'object') {
      throw new GoogleAuthError('Payload token Google tidak valid.', 401);
    }

    if (payload.azp !== undefined && String(payload.azp) !== normalizedClientId) {
      throw new GoogleAuthError('Client ID token Google tidak sesuai.', 401);
    }

    const sub = String(payload.sub || '').trim();
    const email = normalizeEmail(payload.email);
    const emailVerified = payload.email_verified === true;

    if (!sub || !EMAIL_RE.test(email)) {
      throw new GoogleAuthError('Identitas email akun Google tidak lengkap.', 401);
    }
    if (!emailVerified) {
      throw new GoogleAuthError('Email akun Google belum terverifikasi.', 401);
    }

    return {
      sub,
      email,
      emailVerified: true,
      name: String(payload.name || '').trim().slice(0, 100),
      picture: String(payload.picture || '').trim().slice(0, 500)
    };
  };
}

export const verifyGoogleIdToken = createGoogleIdTokenVerifier();

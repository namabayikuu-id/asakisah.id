import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import PDFDocument from 'pdfkit';
import { config, validateConfig } from './config.js';
import { getAdminAccess, getAffiliateProfile, initializeDatabase, pool, writeAuditLog } from './db.js';
import { createToken, requireActiveSeller, requireAuth, requirePermission, requireResellerStorefront } from './auth.js';
import {
  GoogleAuthError,
  decryptPortalKey,
  encryptPortalKey,
  generateAdminPortalKey,
  hashPortalKey,
  isAllowedAdminGoogleEmail,
  verifyAdminPortalGate,
  verifyGoogleIdToken
} from './googleAuth.js';
import {
  auditAllTemplateAssets,
  deleteTemplateDecorationAsset,
  exportTemplateBundle,
  getTemplateAssetSummary,
  getTemplateThumbnailUrl,
  importTemplateBundle,
  listTemplateSlugsOnDisk,
  saveTemplateAssetUpload,
  seedMissingTemplatesFromDir,
  startTemplateFolderWatcher,
  syncTemplatesFromDisk,
  updateTemplateAssetMark
} from './templateSync.js';
import {
  buildR2PublicUrl,
  deleteR2Object,
  normalizeR2Config,
  putR2Object,
  testR2Connection
} from './r2Storage.js';
import {
  AFFILIATE_COMMISSION_RATE,
  AFFILIATE_MIN_WITHDRAW_IDR,
  REFERRAL_DISCOUNT_IDR,
  SELLER_SUBSCRIPTION_PLANS,
  checkPartnerQrisStatus,
  checkPlatformQrisStatus,
  constantTimeEqualHex,
  createPartnerQrisCharge,
  createPlatformQrisCharge,
  extractQrisWebhookEvent,
  isConfiguredEndpoint,
  isValidExternalHttpsUrl,
  resolvePartnerQrisConfig,
  sanitizePartnerPaymentConfigForDashboard,
  verifyQrisWebhookSignature
} from './qrisGateway.js';
import {
  buildFullZipExport,
  buildStandaloneHtmlExport
} from './invitationExport.js';
import {
  SellerMediaError,
  buildCheckoutQrisImagePath,
  buildSellerLogoPublicUrl,
  isInternalSellerLogoUrl,
  parseSellerMediaUpload
} from './sellerMedia.js';

validateConfig();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, '../../frontend');
const FRONTEND_TEMPLATES_DIR = path.resolve(__dirname, '../../frontend/templates');
const TEMPLATES_SEED_DIR = path.resolve(__dirname, '../../templates-seed');
const AUTOMATION_DIR = path.resolve(__dirname, '../../automation');

const INVITATION_LIFETIME_DAYS = Math.max(1, Number(process.env.INVITATION_LIFETIME_DAYS || 30));
const INVITATION_CLEANUP_GRACE_DAYS = Math.max(0, Number(process.env.INVITATION_CLEANUP_GRACE_DAYS || 7));

function computeInvitationExpiryMeta(row) {
  const rawExpiry = row?.expires_at
    || (row?.published_at ? new Date(new Date(row.published_at).getTime() + INVITATION_LIFETIME_DAYS * 86400000) : null)
    || (row?.workspace_created_at ? new Date(new Date(row.workspace_created_at).getTime() + INVITATION_LIFETIME_DAYS * 86400000) : null);
  if (!rawExpiry) {
    return {
      expires_at: null,
      is_expired: false,
      days_remaining: INVITATION_LIFETIME_DAYS,
      hours_remaining: INVITATION_LIFETIME_DAYS * 24,
      can_export: Boolean(row?.template_slug)
    };
  }
  const expMs = new Date(rawExpiry).getTime();
  if (!Number.isFinite(expMs)) {
    return {
      expires_at: null,
      is_expired: false,
      days_remaining: INVITATION_LIFETIME_DAYS,
      hours_remaining: INVITATION_LIFETIME_DAYS * 24,
      can_export: Boolean(row?.template_slug)
    };
  }
  const diffMs = expMs - Date.now();
  const isExpired = diffMs <= 0;
  const daysRemaining = isExpired ? 0 : Math.max(0, Math.ceil(diffMs / 86400000));
  const hoursRemaining = isExpired ? 0 : Math.max(0, Math.ceil(diffMs / 3600000));
  return {
    expires_at: new Date(expMs).toISOString(),
    is_expired: isExpired,
    days_remaining: daysRemaining,
    hours_remaining: hoursRemaining,
    can_export: !isExpired && Boolean(row?.template_slug)
  };
}

async function cleanupExpiredInvitations() {
  try {
    // 1. Auto-unpublish any invitation that passed its 30-day expires_at
    const unpub = await pool.query(`
      UPDATE client_template_workspaces
      SET is_published = FALSE, updated_at = NOW()
      WHERE is_published = TRUE AND expires_at IS NOT NULL AND expires_at <= NOW()
      RETURNING client_id
    `);

    // 2. After grace period (default 7 days post-expiry), purge heavy binary uploads & design revisions to keep server lean
    const stale = await pool.query(`
      SELECT client_id FROM client_template_workspaces
      WHERE expires_at IS NOT NULL
        AND expires_at <= NOW() - make_interval(days => $1)
        AND expired_cleaned_at IS NULL
    `, [INVITATION_CLEANUP_GRACE_DAYS]);

    let purgedUploads = 0;
    let purgedRevisions = 0;
    for (const row of stale.rows) {
      const delUp = await pool.query('DELETE FROM workspace_uploads WHERE client_id = $1', [row.client_id]);
      const delRev = await pool.query("DELETE FROM design_revisions WHERE scope = 'workspace' AND client_id = $1", [row.client_id]);
      await pool.query(
        'UPDATE client_template_workspaces SET is_published = FALSE, expired_cleaned_at = NOW(), updated_at = NOW() WHERE client_id = $1',
        [row.client_id]
      );
      purgedUploads += delUp.rowCount || 0;
      purgedRevisions += delRev.rowCount || 0;
    }

    if ((unpub.rowCount || 0) > 0 || stale.rows.length > 0) {
      console.log(
        `[InvitationExpiryCleanup] Unpublished=${unpub.rowCount || 0}, CleanedWorkspaces=${stale.rows.length}, PurgedUploads=${purgedUploads}, PurgedRevisions=${purgedRevisions}`
      );
    }
  } catch (error) {
    console.error('[InvitationExpiryCleanup] Error:', error.message);
  }
}

function templateHasFiles(slug) {
  if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return false;
  try {
    return fs.existsSync(path.join(FRONTEND_TEMPLATES_DIR, slug, 'index.html'));
  } catch {
    return false;
  }
}

function slugifyText(value, fallback = 'undangan') {
  const clean = String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);
  return clean || fallback;
}

const app = express();
app.disable('x-powered-by');
if (config.trustProxy) {
  app.set('trust proxy', config.trustProxy);
}

// Baseline HTTP security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.path.startsWith('/api/')) {
    res.setHeader('X-Frame-Options', 'DENY');
  }
  if (config.isProduction) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Lightweight sliding-window IP rate limiter (zero external dependencies)
function createRateLimiter({ windowMs, max, message }) {
  const buckets = new Map();
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (now > entry.resetAt) buckets.delete(key);
    }
  }, Math.min(windowMs, 60_000));
  cleanupTimer.unref?.();

  return (req, res, next) => {
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const now = Date.now();
    let entry = buckets.get(ip);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(ip, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({ message: message || 'Terlalu banyak permintaan. Coba lagi beberapa saat lagi.' });
    }
    return next();
  };
}

const authRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Terlalu banyak percobaan autentikasi. Mohon tunggu beberapa menit.'
});
const publicWriteRateLimit = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 30,
  message: 'Terlalu banyak pengiriman dari IP Anda. Mohon tunggu sebentar.'
});
const webhookRateLimit = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  message: 'Webhook rate limit exceeded.'
});

function isAllowedOrigin(origin, req) {
  if (!origin) return true;
  const normalizedOrigin = origin.replace(/\/+$/, '');
  if (config.frontendOrigins.includes(normalizedOrigin)) return true;

  // Same-origin requests (including seller custom domains & subdomains proxied by Nginx)
  const reqHost = String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim().toLowerCase();
  if (reqHost) {
    try {
      const originUrl = new URL(normalizedOrigin);
      if (originUrl.host.toLowerCase() === reqHost && (!config.isProduction || originUrl.protocol === 'https:')) {
        return true;
      }
    } catch { /* ignore malformed origin */ }
  }

  // Allow HTTPS subdomains of any configured frontend origin (e.g. *.asakisah.id)
  try {
    const originUrl = new URL(normalizedOrigin);
    if (originUrl.protocol === 'https:') {
      const originHost = originUrl.hostname.toLowerCase();
      for (const allowed of config.frontendOrigins) {
        try {
          const allowedHost = new URL(allowed).hostname.toLowerCase().replace(/^www\./, '');
          if (allowedHost && (originHost === allowedHost || originHost.endsWith(`.${allowedHost}`))) {
            return true;
          }
        } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ }

  // Only allow localhost/null origins outside production
  if (!config.isProduction && (origin === 'null' || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin))) {
    return true;
  }
  return false;
}

app.use(cors((req, callback) => {
  const origin = req.header('Origin');
  if (isAllowedOrigin(origin, req)) {
    return callback(null, { origin: true });
  }
  return callback(new Error('Origin is not allowed by CORS'));
}));

const defaultJsonParser = express.json({
  limit: '12mb',
  verify(req, _res, buf) {
    if (req.originalUrl?.startsWith('/api/payments/webhook/')) {
      req.rawBody = buf;
    }
  }
});
app.use((req, res, next) => {
  if (req.path === '/api/invitation-templates/import-bundle') return next();
  if (/^\/api\/master\/template-assets\/[^/]+\/upload$/i.test(req.path)) return next();
  return defaultJsonParser(req, res, next);
});

app.get('/api/health', async (_req, res, next) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch (error) {
    next(error);
  }
});

// Safe Google Maps short-link resolver (SSRF-restricted to official Google Maps hosts)
const ALLOWED_MAP_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'google.com',
  'www.google.com',
  'maps.google.com',
  'google.co.id',
  'www.google.co.id'
]);

function extractMapInfoFromUrl(rawUrl) {
  const result = { resolvedUrl: rawUrl, query: '', embedSrc: '', openUrl: rawUrl, coords: null };
  try {
    const u = new URL(rawUrl);
    if (u.pathname.includes('/maps/embed')) {
      result.embedSrc = rawUrl;
      const pbQuery = u.searchParams.get('q');
      if (pbQuery) {
        result.query = pbQuery;
        result.openUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pbQuery)}`;
      }
      return result;
    }
    const qParam = u.searchParams.get('q') || u.searchParams.get('query') || u.searchParams.get('destination');
    const bangCoords = rawUrl.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
    const atCoords = rawUrl.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    const placeMatch = u.pathname.match(/\/maps\/place\/([^/]+)/);

    if (bangCoords) {
      result.coords = `${bangCoords[1]},${bangCoords[2]}`;
      result.query = result.coords;
    } else if (qParam) {
      result.query = qParam.trim();
      if (/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(result.query)) result.coords = result.query.replace(/\s+/g, '');
    } else if (atCoords) {
      result.coords = `${atCoords[1]},${atCoords[2]}`;
      result.query = placeMatch ? `${decodeURIComponent(placeMatch[1].replace(/\+/g, ' '))}` : result.coords;
    } else if (placeMatch) {
      result.query = decodeURIComponent(placeMatch[1].replace(/\+/g, ' '));
    }

    if (result.query) {
      result.embedSrc = `https://www.google.com/maps?q=${encodeURIComponent(result.query)}&output=embed`;
    }
  } catch { /* ignore invalid URL */ }
  return result;
}

app.post('/api/utils/resolve-map-link', requireAuth, async (req, res) => {
  const input = String(req.body?.url || '').trim();
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    return res.status(400).json({ message: 'Format URL Google Maps tidak valid.' });
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || !ALLOWED_MAP_HOSTS.has(parsed.hostname.toLowerCase())) {
    return res.status(400).json({ message: 'Gunakan tautan resmi Google Maps (google.com/maps atau maps.app.goo.gl).' });
  }
  try {
    let currentUrl = input;
    for (let hop = 0; hop < 5; hop += 1) {
      const hopParsed = new URL(currentUrl);
      if (!['http:', 'https:'].includes(hopParsed.protocol) || !ALLOWED_MAP_HOSTS.has(hopParsed.hostname.toLowerCase())) {
        return res.status(400).json({ message: 'Tautan redirect keluar dari domain resmi Google Maps.' });
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; InvitationStudio/1.0)' }
      });
      clearTimeout(timer);
      const locationHeader = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && locationHeader) {
        currentUrl = new URL(locationHeader, currentUrl).toString();
        continue;
      }
      break;
    }
    const info = extractMapInfoFromUrl(currentUrl);
    info.openUrl = input;
    return res.json(info);
  } catch {
    const fallback = extractMapInfoFromUrl(input);
    return res.json(fallback);
  }
});

// =============================================================================
// AUTHENTICATION
// =============================================================================
const ADMIN_PORTAL_SETTING_KEY = 'admin_portal_security';
let adminPortalSettingsCache = { data: null, expiresAt: 0 };

async function getAdminPortalSecuritySettings({ force = false } = {}) {
  const now = Date.now();
  if (!force && adminPortalSettingsCache.data && now < adminPortalSettingsCache.expiresAt) {
    return adminPortalSettingsCache.data;
  }
  try {
    const { rows } = await pool.query(
      'SELECT setting_value, updated_at FROM platform_settings WHERE setting_key = $1',
      [ADMIN_PORTAL_SETTING_KEY]
    );
    const val = rows[0]?.setting_value && typeof rows[0].setting_value === 'object'
      ? rows[0].setting_value
      : {};
    const parsed = {
      keyHash: String(val.key_hash || '').trim().toLowerCase(),
      encryptedKey: val.encrypted_key && typeof val.encrypted_key === 'object' ? val.encrypted_key : null,
      googleOnly: Boolean(val.google_only),
      updatedAt: rows[0]?.updated_at || null
    };
    adminPortalSettingsCache = { data: parsed, expiresAt: now + 30_000 };
    return parsed;
  } catch {
    return { keyHash: '', encryptedKey: null, googleOnly: false, updatedAt: null };
  }
}

async function saveAdminPortalSecuritySettings(nextValue, adminId) {
  const { rows } = await pool.query(
    `INSERT INTO platform_settings (setting_key, setting_value, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, NOW())
     ON CONFLICT (setting_key) DO UPDATE
       SET setting_value = EXCLUDED.setting_value,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()
     RETURNING setting_value, updated_at`,
    [ADMIN_PORTAL_SETTING_KEY, JSON.stringify(nextValue), adminId]
  );
  const val = rows[0]?.setting_value || {};
  const parsed = {
    keyHash: String(val.key_hash || '').trim().toLowerCase(),
    encryptedKey: val.encrypted_key && typeof val.encrypted_key === 'object' ? val.encrypted_key : null,
    googleOnly: Boolean(val.google_only),
    updatedAt: rows[0]?.updated_at || null
  };
  adminPortalSettingsCache = { data: parsed, expiresAt: Date.now() + 30_000 };
  return parsed;
}

function buildAdminPortalSecurityResponse(dbSettings) {
  const envKeySet = Boolean(config.adminPortalKey);
  const dbKeySet = Boolean(dbSettings.keyHash);
  const keySource = envKeySet ? 'env' : (dbKeySet ? 'database' : 'none');
  const decryptedKey = (!envKeySet && dbKeySet && dbSettings.encryptedKey)
    ? decryptPortalKey(dbSettings.encryptedKey, config.jwtSecret)
    : '';
  return {
    has_custom_key: envKeySet || dbKeySet,
    key_source: keySource,
    portal_key: keySource === 'database' ? (decryptedKey || null) : null,
    google_only: config.adminGoogleOnly || Boolean(dbSettings.googleOnly),
    google_only_env_forced: Boolean(config.adminGoogleOnly),
    google_login_configured: Boolean(config.googleClientId && config.googleAdminEmails.length > 0),
    allowed_google_emails: config.googleAdminEmails,
    updated_at: dbSettings.updatedAt
  };
}

function requireMasterAdminRole(req, res, next) {
  if (!req.admin?.role_keys?.includes('master_admin')) {
    return res.status(403).json({ message: 'Hanya Master Administrator yang dapat mengakses pengaturan ini.' });
  }
  return next();
}

async function isAdminPortalAuthorized(req) {
  const dbSettings = await getAdminPortalSecuritySettings();
  return verifyAdminPortalGate({
    configuredKey: config.adminPortalKey,
    configuredKeyHash: dbSettings.keyHash,
    providedKey: req.get('x-admin-portal-key') || '',
    providedIntent: req.get('x-admin-portal-intent') || ''
  });
}

app.get('/api/master/security/admin-portal', requireAuth, requireMasterAdminRole, async (_req, res, next) => {
  try {
    const dbSettings = await getAdminPortalSecuritySettings({ force: true });
    return res.json(buildAdminPortalSecurityResponse(dbSettings));
  } catch (error) {
    next(error);
  }
});

app.post('/api/master/security/admin-portal/rotate-key', requireAuth, requireMasterAdminRole, async (req, res, next) => {
  try {
    if (config.adminPortalKey) {
      return res.status(409).json({
        message: 'Kunci portal saat ini dikunci melalui variabel environment server (ADMIN_PORTAL_KEY).'
      });
    }
    const prev = await getAdminPortalSecuritySettings({ force: true });
    const nextKey = generateAdminPortalKey();
    const saved = await saveAdminPortalSecuritySettings({
      key_hash: hashPortalKey(nextKey),
      encrypted_key: encryptPortalKey(nextKey, config.jwtSecret),
      google_only: prev.googleOnly
    }, req.admin.id);
    await writeAuditLog(req.admin.id, 'admin_portal_key_rotated');
    return res.json({
      ...buildAdminPortalSecurityResponse(saved),
      portal_key: nextKey,
      message: 'Kunci rahasia portal Administrator berhasil dibuat. Simpan/bookmark link rahasia Anda sekarang.'
    });
  } catch (error) {
    next(error);
  }
});

app.delete('/api/master/security/admin-portal/key', requireAuth, requireMasterAdminRole, async (req, res, next) => {
  try {
    if (config.adminPortalKey) {
      return res.status(409).json({
        message: 'Kunci portal saat ini dikunci melalui variabel environment server (ADMIN_PORTAL_KEY).'
      });
    }
    const prev = await getAdminPortalSecuritySettings({ force: true });
    const saved = await saveAdminPortalSecuritySettings({
      key_hash: '',
      encrypted_key: null,
      google_only: prev.googleOnly
    }, req.admin.id);
    await writeAuditLog(req.admin.id, 'admin_portal_key_cleared');
    return res.json({
      ...buildAdminPortalSecurityResponse(saved),
      message: 'Kunci kustom dihapus. Akses login admin kembali memakai gerbang tersembunyi #portal.'
    });
  } catch (error) {
    next(error);
  }
});

app.patch('/api/master/security/admin-portal', requireAuth, requireMasterAdminRole, async (req, res, next) => {
  try {
    const googleOnly = Boolean(req.body?.googleOnly);
    if (googleOnly && (!config.googleClientId || !config.googleAdminEmails.length)) {
      return res.status(400).json({
        message: 'Login Google Administrator belum aktif di server sehingga login password tidak dapat dinonaktifkan.'
      });
    }
    const prev = await getAdminPortalSecuritySettings({ force: true });
    const saved = await saveAdminPortalSecuritySettings({
      key_hash: prev.keyHash,
      encrypted_key: prev.encryptedKey,
      google_only: googleOnly
    }, req.admin.id);
    await writeAuditLog(req.admin.id, 'admin_portal_settings_updated', { googleOnly });
    return res.json({
      ...buildAdminPortalSecurityResponse(saved),
      message: googleOnly
        ? 'Mode Google-Only aktif: login password untuk Master Administrator dinonaktifkan.'
        : 'Mode Google-Only dinonaktifkan: Master Administrator dapat masuk via Google atau password di portal tersembunyi.'
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/login', authRateLimit, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!email || !password) return res.status(400).json({ message: 'Email and password are required.' });

    const { rows } = await pool.query(
      'SELECT id, email, display_name, password_hash, is_active FROM admins WHERE email = $1',
      [email]
    );
    const admin = rows[0];
    if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }
    if (!admin.is_active) return res.status(403).json({ message: 'This account has been disabled.' });

    const access = await getAdminAccess(admin.id);
    if (access?.role_keys?.includes('master_admin')) {
      const dbSettings = await getAdminPortalSecuritySettings();
      const enforceGoogleOnly = config.adminGoogleOnly || Boolean(dbSettings.googleOnly);
      if (enforceGoogleOnly) {
        await writeAuditLog(admin.id, 'login_admin_denied', { reason: 'google_only_enforced' }).catch(() => {});
        return res.status(401).json({ message: 'Invalid email or password.' });
      }
      if (!(await isAdminPortalAuthorized(req))) {
        await writeAuditLog(admin.id, 'login_admin_denied', { reason: 'public_login_blocked' }).catch(() => {});
        return res.status(401).json({ message: 'Invalid email or password.' });
      }
    }

    await pool.query('UPDATE admins SET last_login_at = NOW() WHERE id = $1', [admin.id]);
    await writeAuditLog(admin.id, 'login');
    const token = createToken(access);
    return res.json({
      token,
      admin: {
        id: access.id,
        email: access.email,
        name: access.display_name,
        roles: access.roles,
        role_keys: access.role_keys,
        permissions: access.permissions
      }
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/auth/google/config', authRateLimit, async (req, res, next) => {
  try {
    if (!(await isAdminPortalAuthorized(req))) {
      return res.status(404).json({ message: 'Not found.' });
    }
    const dbSettings = await getAdminPortalSecuritySettings();
    const enabled = Boolean(config.googleClientId && config.googleAdminEmails.length > 0);
    return res.json({
      enabled,
      clientId: enabled ? config.googleClientId : null,
      portalUnlocked: true,
      keyRequired: Boolean(config.adminPortalKey || dbSettings.keyHash)
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/google', authRateLimit, async (req, res, next) => {
  try {
    if (!(await isAdminPortalAuthorized(req))) {
      await writeAuditLog(null, 'login_google_denied', { reason: 'missing_portal_key' }).catch(() => {});
      return res.status(404).json({ message: 'Not found.' });
    }
    if (!config.googleClientId) {
      return res.status(503).json({ message: 'Login Google Administrator belum dikonfigurasi di server.' });
    }

    const credential = String(req.body?.credential || '').trim();
    if (!credential) {
      return res.status(400).json({ message: 'Token kredensial Google wajib disertakan.' });
    }

    let googleUser;
    try {
      googleUser = await verifyGoogleIdToken(credential, { clientId: config.googleClientId });
    } catch (error) {
      if (error instanceof GoogleAuthError) {
        return res.status(error.status).json({ message: error.message });
      }
      throw error;
    }

    if (!isAllowedAdminGoogleEmail(googleUser.email, config.googleAdminEmails)) {
      await writeAuditLog(null, 'login_google_denied', {
        reason: 'email_not_allowed',
        email: googleUser.email
      }).catch(() => {});
      return res.status(403).json({
        message: 'Akses ditolak. Login Google hanya diizinkan untuk Administrator resmi.'
      });
    }

    const client = await pool.connect();
    let adminId;
    try {
      await client.query('BEGIN');
      const existingRes = await client.query(
        'SELECT id, email, display_name, is_active, google_sub FROM admins WHERE LOWER(email) = $1 FOR UPDATE',
        [googleUser.email]
      );

      if (existingRes.rowCount > 0) {
        const existing = existingRes.rows[0];
        if (!existing.is_active) {
          await client.query('ROLLBACK');
          await writeAuditLog(existing.id, 'login_google_denied', {
            reason: 'account_disabled',
            email: googleUser.email
          }).catch(() => {});
          return res.status(403).json({ message: 'Akun administrator ini sedang dinonaktifkan.' });
        }

        if (existing.google_sub && existing.google_sub !== googleUser.sub) {
          await client.query('ROLLBACK');
          await writeAuditLog(existing.id, 'login_google_denied', {
            reason: 'google_sub_mismatch',
            email: googleUser.email
          }).catch(() => {});
          return res.status(403).json({
            message: 'Identitas akun Google tidak cocok dengan akun administrator terdaftar.'
          });
        }

        const rolesRes = await client.query(
          `SELECT r.role_key
           FROM admin_roles ar
           JOIN roles r ON r.id = ar.role_id
           WHERE ar.admin_id = $1`,
          [existing.id]
        );
        const roleKeys = rolesRes.rows.map((row) => row.role_key);
        if (!roleKeys.includes('master_admin')) {
          await client.query('ROLLBACK');
          await writeAuditLog(existing.id, 'login_google_denied', {
            reason: 'not_master_admin',
            email: googleUser.email
          }).catch(() => {});
          return res.status(403).json({
            message: 'Akses ditolak. Login Google hanya berlaku untuk akun Master Administrator.'
          });
        }

        await client.query(
          `UPDATE admins
           SET last_login_at = NOW(),
               google_sub = COALESCE(google_sub, $2)
           WHERE id = $1`,
          [existing.id, googleUser.sub]
        );
        adminId = existing.id;
      } else {
        const masterRoleRes = await client.query(
          "SELECT id FROM roles WHERE role_key = 'master_admin' LIMIT 1"
        );
        if (!masterRoleRes.rows[0]) {
          throw new Error('Role master_admin tidak ditemukan di database.');
        }

        const randomPasswordHash = await bcrypt.hash(crypto.randomBytes(36).toString('base64url'), 12);
        const displayName = googleUser.name || 'Master Administrator';
        const insertRes = await client.query(
          `INSERT INTO admins (email, password_hash, display_name, is_active, google_sub, last_login_at)
           VALUES ($1, $2, $3, TRUE, $4, NOW())
           RETURNING id`,
          [googleUser.email, randomPasswordHash, displayName, googleUser.sub]
        );
        adminId = insertRes.rows[0].id;
        await client.query(
          'INSERT INTO admin_roles (admin_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [adminId, masterRoleRes.rows[0].id]
        );
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    await writeAuditLog(adminId, 'login_google', { email: googleUser.email });
    const access = await getAdminAccess(adminId);
    if (!access || !access.is_active || !access.role_keys?.includes('master_admin')) {
      return res.status(403).json({
        message: 'Akses ditolak. Akun tidak memiliki hak Master Administrator.'
      });
    }

    const token = createToken(access);
    return res.json({
      token,
      admin: {
        id: access.id,
        email: access.email,
        name: access.display_name,
        roles: access.roles,
        role_keys: access.role_keys,
        permissions: access.permissions
      }
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/auth/me', requireAuth, async (req, res, next) => {
  try {
    return res.json({
      admin: req.admin,
      sellerWorkspace: req.sellerWorkspace,
      affiliateProfile: req.affiliateProfile
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/logout', requireAuth, async (req, res, next) => {
  try {
    await pool.query('UPDATE admins SET token_version = token_version + 1 WHERE id = $1', [req.admin.id]);
    await writeAuditLog(req.admin.sub, 'logout');
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/change-password', requireAuth, async (req, res, next) => {
  try {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (!currentPassword || newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({ message: 'Isi password saat ini dan password baru minimal 8 karakter.' });
    }
    const { rows } = await pool.query('SELECT id, password_hash FROM admins WHERE id = $1', [req.admin.id]);
    if (!rows[0] || !(await bcrypt.compare(currentPassword, rows[0].password_hash))) {
      return res.status(400).json({ message: 'Password saat ini tidak sesuai.' });
    }
    const nextHash = await bcrypt.hash(newPassword, 12);
    await pool.query('UPDATE admins SET password_hash = $1, token_version = token_version + 1 WHERE id = $2', [nextHash, req.admin.id]);
    await writeAuditLog(req.admin.id, 'password_changed');
    const access = await getAdminAccess(req.admin.id);
    const freshToken = createToken(access);
    res.json({ message: 'Password berhasil diperbarui.', token: freshToken });
  } catch (error) {
    next(error);
  }
});

function normalizePartnerType(raw) {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'mitra_wo' || val === 'wo' || val === 'wedding_organizer') return 'mitra_wo';
  if (val === 'affiliator' || val === 'affiliate') return 'affiliator';
  return 'reseller';
}

function normalizeReferralCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
}

async function generateUniqueAffiliateCode(dbClient, baseName = 'PARTNER') {
  const prefix = String(baseName || 'PARTNER')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 5) || 'MITRA';
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const candidate = `ASA-${prefix}${suffix}`.slice(0, 20);
    const exists = await dbClient.query('SELECT 1 FROM affiliates WHERE UPPER(affiliate_code) = $1', [candidate]);
    if (exists.rowCount === 0) return candidate;
  }
  return `ASA-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

async function findActiveAffiliateByCode(dbClient, rawCode, { excludeEmail = null, excludeAdminId = null } = {}) {
  const code = normalizeReferralCode(rawCode);
  if (!code) return null;
  const { rows } = await dbClient.query(`
    SELECT id, admin_id, affiliate_code, full_name, email, commission_rate::float AS commission_rate,
      referral_discount_amount::float AS referral_discount_amount, status
    FROM affiliates
    WHERE UPPER(affiliate_code) = $1 AND status = 'active'
    LIMIT 1
  `, [code]);
  const aff = rows[0] || null;
  if (!aff) return null;
  if (excludeEmail && aff.email.toLowerCase() === String(excludeEmail).trim().toLowerCase()) return null;
  if (excludeAdminId && Number(aff.admin_id) === Number(excludeAdminId)) return null;
  return aff;
}

async function createLinkedAffiliate(dbClient, adminId, fullName, email, whatsappNumber = null, preferredCode = '') {
  const cleanedPreferred = normalizeReferralCode(preferredCode);
  let code = '';
  if (cleanedPreferred && cleanedPreferred.length >= 4 && cleanedPreferred.length <= 20) {
    const dup = await dbClient.query('SELECT 1 FROM affiliates WHERE UPPER(affiliate_code) = $1', [cleanedPreferred]);
    if (dup.rowCount === 0) code = cleanedPreferred;
  }
  if (!code) code = await generateUniqueAffiliateCode(dbClient, fullName);
  const { rows } = await dbClient.query(`
    INSERT INTO affiliates (
      admin_id, affiliate_code, full_name, email, whatsapp_number,
      commission_rate, referral_discount_amount, status
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, 'active')
    ON CONFLICT (admin_id) DO UPDATE SET
      full_name = EXCLUDED.full_name,
      email = EXCLUDED.email,
      whatsapp_number = COALESCE(EXCLUDED.whatsapp_number, affiliates.whatsapp_number),
      updated_at = NOW()
    RETURNING *
  `, [adminId, code, fullName, email, whatsappNumber, AFFILIATE_COMMISSION_RATE, REFERRAL_DISCOUNT_IDR]);
  return rows[0];
}

app.get('/api/public/referral/validate', async (req, res, next) => {
  try {
    const code = normalizeReferralCode(req.query?.code);
    if (!code) {
      return res.json({ valid: false, message: 'Masukkan kode referal.' });
    }
    const aff = await findActiveAffiliateByCode(pool, code);
    if (!aff) {
      return res.json({ valid: false, message: 'Kode referal tidak ditemukan atau sudah tidak aktif.' });
    }
    return res.json({
      valid: true,
      affiliate_code: aff.affiliate_code,
      affiliate_name: aff.full_name,
      discount_amount: Number(aff.referral_discount_amount || REFERRAL_DISCOUNT_IDR),
      commission_rate: Number(aff.commission_rate || AFFILIATE_COMMISSION_RATE),
      message: `Kode referal ${aff.affiliate_code} (${aff.full_name}) aktif! Potongan Rp ${Number(aff.referral_discount_amount || REFERRAL_DISCOUNT_IDR).toLocaleString('id-ID')} untuk pembayaran langganan pertama.`
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/public/referral/track-click', publicWriteRateLimit, async (req, res, next) => {
  try {
    const code = normalizeReferralCode(req.body?.code);
    if (!code) return res.status(204).end();
    const aff = await findActiveAffiliateByCode(pool, code);
    if (!aff) return res.status(204).end();
    const landingPath = String(req.body?.landingPath || '/landing.html').trim().slice(0, 200);
    const utmSource = String(req.body?.utmSource || '').trim().slice(0, 120) || null;
    const rawVisitor = `${req.ip || ''}|${req.headers['user-agent'] || ''}|${new Date().toISOString().slice(0, 10)}`;
    const visitorHash = crypto.createHash('sha256').update(rawVisitor).digest('hex');
    await pool.query(`
      INSERT INTO affiliate_clicks (affiliate_id, referral_code, landing_path, utm_source, visitor_hash)
      VALUES ($1, $2, $3, $4, $5)
    `, [aff.id, aff.affiliate_code, landingPath, utmSource, visitorHash]);
    return res.status(201).json({ tracked: true, affiliate_code: aff.affiliate_code });
  } catch (error) {
    next(error);
  }
});

async function handleRegisterAffiliate(req, res, next) {
  const client = await pool.connect();
  try {
    const fullName = String(req.body?.fullName || req.body?.sellerName || '').trim().slice(0, 160);
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const whatsappNumber = normalizePhoneDigits(req.body?.whatsappNumber);
    const preferredCode = normalizeReferralCode(req.body?.preferredCode || '');

    if (!fullName || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8) {
      return res.status(400).json({ message: 'Isi nama lengkap, email valid, dan password minimal 8 karakter.' });
    }
    if (isAllowedAdminGoogleEmail(email, config.googleAdminEmails)) {
      return res.status(409).json({ message: 'Email ini sudah terdaftar atau tidak dapat digunakan untuk pendaftaran publik.' });
    }
    if (preferredCode && (preferredCode.length < 4 || preferredCode.length > 20)) {
      return res.status(400).json({ message: 'Kode referal kustom harus 4–20 karakter huruf/angka.' });
    }

    await client.query('BEGIN');
    const roleRes = await client.query("SELECT id FROM roles WHERE role_key = 'affiliator'");
    if (!roleRes.rows[0]) throw new Error('Role affiliator belum tersedia.');

    const passwordHash = await bcrypt.hash(password, 12);
    const adminRes = await client.query(
      'INSERT INTO admins (email, display_name, password_hash) VALUES ($1, $2, $3) RETURNING id',
      [email, fullName, passwordHash]
    );
    const adminId = adminRes.rows[0].id;
    await client.query('INSERT INTO admin_roles (admin_id, role_id) VALUES ($1, $2)', [adminId, roleRes.rows[0].id]);

    const affiliate = await createLinkedAffiliate(client, adminId, fullName, email, whatsappNumber, preferredCode);
    await client.query('COMMIT');
    await writeAuditLog(adminId, 'affiliate_self_registered', { affiliateCode: affiliate.affiliate_code });

    const access = await getAdminAccess(adminId);
    const affiliateProfile = await getAffiliateProfile(adminId);
    const token = createToken(access);
    return res.status(201).json({
      token,
      partnerType: 'affiliator',
      admin: {
        id: access.id,
        email: access.email,
        name: access.display_name,
        roles: access.roles,
        role_keys: access.role_keys,
        permissions: access.permissions
      },
      affiliate: affiliateProfile
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      return res.status(409).json({ message: 'Email atau kode referal sudah terdaftar. Gunakan email/kode lain.' });
    }
    next(error);
  } finally {
    client.release();
  }
}

app.post('/api/auth/register-affiliate', authRateLimit, handleRegisterAffiliate);

app.post('/api/auth/register-seller', authRateLimit, async (req, res, next) => {
  const partnerType = normalizePartnerType(req.body?.partnerType);
  if (partnerType === 'affiliator') {
    return handleRegisterAffiliate(req, res, next);
  }

  const client = await pool.connect();
  try {
    const sellerName = String(req.body?.sellerName || '').trim().slice(0, 160);
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const rawDomain = normalizeDomainHost(req.body?.sellerDomain);
    const strippedSubdomain = rawDomain.replace(/\.asakisah\.id$/i, '');
    const whatsappNumber = normalizePhoneDigits(req.body?.whatsappNumber);
    const rawReferralCode = normalizeReferralCode(req.body?.referralCode);

    if (!sellerName || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8) {
      return res.status(400).json({ message: 'Isi nama usaha/brand, email valid, dan password minimal 8 karakter.' });
    }
    if (isAllowedAdminGoogleEmail(email, config.googleAdminEmails)) {
      return res.status(409).json({ message: 'Email ini sudah terdaftar atau tidak dapat digunakan untuk pendaftaran publik.' });
    }

    let sellerDomain = '';
    if (partnerType === 'reseller') {
      sellerDomain = slugifyText(strippedSubdomain || sellerName, 'seller').slice(0, 80);
      if (!sellerDomain) {
        return res.status(400).json({ message: 'Isi slug/subdomain etalase untuk kategori Reseller.' });
      }
    }

    await client.query('BEGIN');
    let referredAffiliate = null;
    if (rawReferralCode) {
      referredAffiliate = await findActiveAffiliateByCode(client, rawReferralCode, { excludeEmail: email });
      if (!referredAffiliate) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: `Kode referal "${rawReferralCode}" tidak valid atau tidak dapat digunakan.` });
      }
    }

    const roleRes = await client.query("SELECT id FROM roles WHERE role_key = 'seller'");
    if (!roleRes.rows[0]) throw new Error('Role seller belum tersedia.');

    const passwordHash = await bcrypt.hash(password, 12);
    const adminRes = await client.query(
      'INSERT INTO admins (email, display_name, password_hash) VALUES ($1, $2, $3) RETURNING id',
      [email, sellerName, passwordHash]
    );
    const adminId = adminRes.rows[0].id;
    await client.query('INSERT INTO admin_roles (admin_id, role_id) VALUES ($1, $2)', [adminId, roleRes.rows[0].id]);

    const sellerCode = partnerType === 'mitra_wo'
      ? `WO-${String(adminId).padStart(4, '0')}`
      : `SLR-${String(adminId).padStart(4, '0')}`;
    if (partnerType === 'mitra_wo') {
      sellerDomain = `wo-${slugifyText(sellerName, 'partner').slice(0, 48)}-${adminId}`;
    }

    const defaultPlan = partnerType === 'mitra_wo'
      ? SELLER_SUBSCRIPTION_PLANS.wo_yearly
      : SELLER_SUBSCRIPTION_PLANS.monthly;
    const trialExpiry = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const sellerRes = await client.query(`
      INSERT INTO sellers (
        admin_id, seller_id, seller_name, seller_email, seller_domain,
        whatsapp_number, brand_tagline, expiry_date, billing_amount, billing_cycle, status,
        partner_type, referred_by_affiliate_id, referred_code_used
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'active', $11, $12, $13)
      RETURNING id, seller_id, seller_name, seller_domain, partner_type, referred_code_used, expiry_date, billing_amount, billing_cycle
    `, [
      adminId, sellerCode, sellerName, email, sellerDomain, whatsappNumber,
      partnerType === 'mitra_wo'
        ? `Mitra Wedding Organizer resmi — ${sellerName}.`
        : `Katalog undangan digital resmi dari ${sellerName}.`,
      trialExpiry,
      defaultPlan.amount,
      defaultPlan.billingCycle,
      partnerType,
      referredAffiliate?.id || null,
      referredAffiliate?.affiliate_code || null
    ]);

    await client.query('COMMIT');
    await writeAuditLog(adminId, 'seller_self_registered', {
      sellerCode,
      sellerDomain,
      partnerType,
      referralCode: referredAffiliate?.affiliate_code || null
    });
    const access = await getAdminAccess(adminId);
    const token = createToken(access);
    return res.status(201).json({
      token,
      partnerType,
      admin: {
        id: access.id,
        email: access.email,
        name: access.display_name,
        roles: access.roles,
        role_keys: access.role_keys,
        permissions: access.permissions
      },
      seller: sellerRes.rows[0]
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      return res.status(409).json({ message: 'Email atau domain etalase sudah terdaftar. Gunakan email/slug lain.' });
    }
    next(error);
  } finally {
    client.release();
  }
});

// =============================================================================
// CURATED BUILT-IN MUSIC LIBRARY + CLOUDFLARE R2 STORAGE + YOUTUBE/SOUNDCLOUD
// =============================================================================
const MUSIC_LIBRARY = [
  { id: 'gamelan-jawa', title: 'Gamelan Slendro Lembut', theme: 'Adat Jawa / Solo / Jogja', mood: 'Sakral & Hangat', file: 'assets/music/gamelan-jawa.wav', builtin: true },
  { id: 'bali-saron', title: 'Harmoni Pelog Bali', theme: 'Adat Bali & Nusantara', mood: 'Agung & Eksotis', file: 'assets/music/bali-saron.wav', builtin: true },
  { id: 'mandarin-guzheng', title: 'Guzheng Pentatonik Emas', theme: 'Imlek & Tionghoa', mood: 'Elegan & Klasik', file: 'assets/music/mandarin-guzheng.wav', builtin: true },
  { id: 'islami-oud', title: 'Alunan Hijaz Damai', theme: 'Islami & Syar\'i', mood: 'Khidmat & Tenang', file: 'assets/music/islami-oud.wav', builtin: true },
  { id: 'romantis-piano', title: 'Piano Romantis Lembut', theme: 'Modern & Floral', mood: 'Romantis & Intim', file: 'assets/music/romantis-piano.wav', builtin: true },
  { id: 'minang-seruling', title: 'Seruling & Talempong Nusantara', theme: 'Minang / Melayu / Adat', mood: 'Meriah & Tradisional', file: 'assets/music/minang-seruling.wav', builtin: true }
];
const MUSIC_LIBRARY_MAP = new Map(MUSIC_LIBRARY.map((t) => [t.id, t]));
const R2_STORAGE_SETTING_KEY = 'cloudflare_r2_storage';
const CUSTOM_MUSIC_SETTING_KEY = 'custom_music_library';

let r2SettingsCache = { data: null, expiresAt: 0 };
let customMusicCache = { data: null, expiresAt: 0 };

function parseExternalBacksound(input) {
  if (!input || typeof input !== 'object') return null;
  const rawUrl = String(input.url || '').trim();
  if (!rawUrl) return null;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw Object.assign(new Error('URL backsound tidak valid. Masukkan tautan YouTube atau SoundCloud yang benar.'), { status: 400 });
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw Object.assign(new Error('URL backsound harus menggunakan protokol https://.'), { status: 400 });
  }
  const host = parsed.hostname.toLowerCase();
  const startRaw = Number(input.startSeconds ?? input.start_seconds ?? 0);
  const startSeconds = Number.isFinite(startRaw) ? Math.max(0, Math.min(3600, Math.floor(startRaw))) : 0;
  const customTitle = String(input.title || '').trim().slice(0, 120);

  // YouTube (youtube.com, m.youtube.com, music.youtube.com, youtu.be)
  if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/i.test(host)) {
    let videoId = '';
    if (host.includes('youtu.be')) {
      videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
    } else if (parsed.pathname.startsWith('/shorts/')) {
      videoId = parsed.pathname.split('/')[2] || '';
    } else if (parsed.pathname.startsWith('/embed/')) {
      videoId = parsed.pathname.split('/')[2] || '';
    } else {
      videoId = parsed.searchParams.get('v') || '';
    }
    videoId = String(videoId).trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      throw Object.assign(new Error('ID video YouTube tidak dikenali. Gunakan link seperti https://youtu.be/xxxx atau https://www.youtube.com/watch?v=xxxx'), { status: 400 });
    }
    let resolvedStart = startSeconds;
    if (resolvedStart === 0) {
      const tParam = String(parsed.searchParams.get('t') || parsed.searchParams.get('start') || '').trim();
      if (/^\d+s?$/i.test(tParam)) {
        resolvedStart = Math.min(7200, Number.parseInt(tParam, 10) || 0);
      } else {
        const tm = tParam.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
        if (tm && (tm[1] || tm[2] || tm[3])) {
          resolvedStart = Math.min(7200, (Number(tm[1] || 0) * 3600) + (Number(tm[2] || 0) * 60) + Number(tm[3] || 0));
        }
      }
    }
    return {
      provider: 'youtube',
      video_id: videoId,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      start_seconds: resolvedStart,
      title: customTitle || `YouTube Audio (${videoId})`
    };
  }

  // SoundCloud (soundcloud.com, m.soundcloud.com)
  if (/(^|\.)soundcloud\.com$/i.test(host)) {
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (!cleanPath || cleanPath.split('/').filter(Boolean).length < 2) {
      throw Object.assign(new Error('Tautan SoundCloud harus mengarah langsung ke lagu (contoh: https://soundcloud.com/artis/judul-lagu).'), { status: 400 });
    }
    const cleanUrl = `https://soundcloud.com${cleanPath}`;
    return {
      provider: 'soundcloud',
      video_id: null,
      url: cleanUrl,
      start_seconds: startSeconds,
      title: customTitle || decodeURIComponent(cleanPath.split('/').pop() || 'SoundCloud Audio').replace(/[-_]+/g, ' ').slice(0, 90)
    };
  }

  throw Object.assign(new Error('Hanya tautan YouTube atau SoundCloud yang didukung untuk backsound eksternal.'), { status: 400 });
}

async function getCloudflareR2Config({ force = false } = {}) {
  const now = Date.now();
  if (!force && r2SettingsCache.data && now < r2SettingsCache.expiresAt) {
    return r2SettingsCache.data;
  }
  const envCfg = normalizeR2Config(config.r2);
  let dbVal = null;
  let updatedAt = null;
  try {
    const { rows } = await pool.query(
      'SELECT setting_value, updated_at FROM platform_settings WHERE setting_key = $1',
      [R2_STORAGE_SETTING_KEY]
    );
    if (rows[0]?.setting_value && typeof rows[0].setting_value === 'object') {
      dbVal = rows[0].setting_value;
      updatedAt = rows[0].updated_at || null;
    }
  } catch {
    // fallback to env config
  }

  let effective;
  let source = 'none';
  if (dbVal && (dbVal.account_id || dbVal.bucket_name || dbVal.public_base_url)) {
    const decryptedSecret = dbVal.encrypted_secret
      ? decryptPortalKey(dbVal.encrypted_secret, config.jwtSecret)
      : '';
    effective = normalizeR2Config({
      accountId: dbVal.account_id || envCfg.accountId,
      bucketName: dbVal.bucket_name || envCfg.bucketName,
      accessKeyId: dbVal.access_key_id || envCfg.accessKeyId,
      secretAccessKey: decryptedSecret || envCfg.secretAccessKey,
      publicBaseUrl: dbVal.public_base_url || envCfg.publicBaseUrl,
      enabled: dbVal.enabled !== undefined ? Boolean(dbVal.enabled) : envCfg.enabled
    });
    source = 'database';
  } else if (envCfg.configured) {
    effective = envCfg;
    source = 'env';
  } else {
    effective = normalizeR2Config({ enabled: false });
    source = 'none';
  }

  const wrapped = { ...effective, source, updatedAt };
  r2SettingsCache = { data: wrapped, expiresAt: now + 30_000 };
  return wrapped;
}

async function saveCloudflareR2Config(input, adminId) {
  const existing = await getCloudflareR2Config({ force: true });
  const nextSecret = String(input.secretAccessKey || '').trim() || existing.secretAccessKey || '';
  const encryptedSecret = nextSecret ? encryptPortalKey(nextSecret, config.jwtSecret) : null;
  const payload = {
    account_id: String(input.accountId ?? existing.accountId ?? '').trim().slice(0, 120),
    bucket_name: String(input.bucketName ?? existing.bucketName ?? '').trim().slice(0, 120),
    access_key_id: String(input.accessKeyId ?? existing.accessKeyId ?? '').trim().slice(0, 160),
    encrypted_secret: encryptedSecret,
    public_base_url: String(input.publicBaseUrl ?? existing.publicBaseUrl ?? '').trim().replace(/\/+$/, '').slice(0, 260),
    enabled: Boolean(input.enabled)
  };
  await pool.query(
    `INSERT INTO platform_settings (setting_key, setting_value, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, NOW())
     ON CONFLICT (setting_key) DO UPDATE
       SET setting_value = EXCLUDED.setting_value,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()`,
    [R2_STORAGE_SETTING_KEY, JSON.stringify(payload), adminId]
  );
  return getCloudflareR2Config({ force: true });
}

function sanitizeR2ConfigForResponse(cfg) {
  return {
    account_id: cfg.accountId || '',
    bucket_name: cfg.bucketName || '',
    access_key_id: cfg.accessKeyId || '',
    has_secret_key: Boolean(cfg.secretAccessKey),
    public_base_url: cfg.publicBaseUrl || '',
    enabled: Boolean(cfg.enabled),
    configured: Boolean(cfg.configured),
    active: Boolean(cfg.active),
    source: cfg.source || 'none',
    updated_at: cfg.updatedAt || null
  };
}

async function getCustomMusicLibraryState({ force = false } = {}) {
  const now = Date.now();
  if (!force && customMusicCache.data && now < customMusicCache.expiresAt) {
    return customMusicCache.data;
  }
  try {
    const { rows } = await pool.query(
      'SELECT setting_value FROM platform_settings WHERE setting_key = $1',
      [CUSTOM_MUSIC_SETTING_KEY]
    );
    const val = rows[0]?.setting_value && typeof rows[0].setting_value === 'object' ? rows[0].setting_value : {};
    const stateObj = {
      tracks: Array.isArray(val.tracks) ? val.tracks : [],
      builtinR2Urls: val.builtin_r2_urls && typeof val.builtin_r2_urls === 'object' ? val.builtin_r2_urls : {}
    };
    customMusicCache = { data: stateObj, expiresAt: now + 30_000 };
    return stateObj;
  } catch {
    return { tracks: [], builtinR2Urls: {} };
  }
}

async function saveCustomMusicLibraryState(nextState, adminId) {
  const payload = {
    tracks: Array.isArray(nextState.tracks) ? nextState.tracks : [],
    builtin_r2_urls: nextState.builtinR2Urls && typeof nextState.builtinR2Urls === 'object' ? nextState.builtinR2Urls : {}
  };
  await pool.query(
    `INSERT INTO platform_settings (setting_key, setting_value, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, NOW())
     ON CONFLICT (setting_key) DO UPDATE
       SET setting_value = EXCLUDED.setting_value,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()`,
    [CUSTOM_MUSIC_SETTING_KEY, JSON.stringify(payload), adminId]
  );
  customMusicCache = { data: { tracks: payload.tracks, builtinR2Urls: payload.builtin_r2_urls }, expiresAt: Date.now() + 30_000 };
  return customMusicCache.data;
}

async function getEffectiveMusicLibrary({ force = false } = {}) {
  const [customState, r2Cfg] = await Promise.all([
    getCustomMusicLibraryState({ force }),
    getCloudflareR2Config({ force })
  ]);
  const builtinTracks = MUSIC_LIBRARY.map((t) => {
    const r2Url = customState.builtinR2Urls?.[t.id] || null;
    return {
      ...t,
      url: r2Url || null,
      storage: r2Url ? 'r2' : 'local'
    };
  });
  const customTracks = (customState.tracks || []).map((t) => ({
    ...t,
    builtin: false,
    storage: t.url && /^https?:\/\//i.test(t.url) ? 'r2' : 'local'
  }));
  return {
    tracks: [...customTracks, ...builtinTracks],
    r2_active: Boolean(r2Cfg.active)
  };
}

async function findMusicTrackById(trackId) {
  if (!trackId) return null;
  const { tracks } = await getEffectiveMusicLibrary();
  return tracks.find((t) => t.id === trackId) || null;
}

app.get('/api/music-library', async (_req, res, next) => {
  try {
    const lib = await getEffectiveMusicLibrary();
    res.json(lib);
  } catch (error) { next(error); }
});

app.get('/api/master/storage/r2', requireAuth, requirePermission('templates.manage'), async (_req, res, next) => {
  try {
    const [r2Cfg, lib] = await Promise.all([
      getCloudflareR2Config({ force: true }),
      getEffectiveMusicLibrary({ force: true })
    ]);
    res.json({
      r2: sanitizeR2ConfigForResponse(r2Cfg),
      music_stats: {
        total: lib.tracks.length,
        on_r2: lib.tracks.filter((t) => t.storage === 'r2').length,
        custom: lib.tracks.filter((t) => !t.builtin).length
      },
      tracks: lib.tracks
    });
  } catch (error) { next(error); }
});

app.put('/api/master/storage/r2', requireAuth, requirePermission('templates.manage'), async (req, res, next) => {
  try {
    const saved = await saveCloudflareR2Config(req.body || {}, req.admin.id);
    await writeAuditLog(req.admin.id, 'r2_storage_settings_updated', {
      enabled: saved.enabled,
      configured: saved.configured,
      bucket: saved.bucketName
    });
    res.json({
      r2: sanitizeR2ConfigForResponse(saved),
      message: saved.active
        ? 'Konfigurasi Cloudflare R2 tersimpan & AKTIF (egress gratis CDN).'
        : 'Konfigurasi Cloudflare R2 tersimpan.'
    });
  } catch (error) { next(error); }
});

app.post('/api/master/storage/r2/test', requireAuth, requirePermission('templates.manage'), async (req, res, next) => {
  try {
    const stored = await getCloudflareR2Config({ force: true });
    const candidate = normalizeR2Config({
      accountId: req.body?.accountId || stored.accountId,
      bucketName: req.body?.bucketName || stored.bucketName,
      accessKeyId: req.body?.accessKeyId || stored.accessKeyId,
      secretAccessKey: req.body?.secretAccessKey || stored.secretAccessKey,
      publicBaseUrl: req.body?.publicBaseUrl || stored.publicBaseUrl,
      enabled: true
    });
    const result = await testR2Connection(candidate);
    res.json({
      ok: true,
      ...result,
      message: result.publicReachable
        ? 'Koneksi tulis & domain publik Cloudflare R2 berhasil terverifikasi!'
        : 'Upload ke bucket R2 berhasil, namun URL publik belum dapat diakses (pastikan Public Access / Custom Domain aktif di dashboard R2).'
    });
  } catch (error) { next(error); }
});

app.post('/api/master/storage/r2/migrate-music', requireAuth, requirePermission('templates.manage'), async (req, res, next) => {
  try {
    const r2Cfg = await getCloudflareR2Config({ force: true });
    if (!r2Cfg.active) {
      return res.status(400).json({ message: 'Aktifkan dan lengkapi konfigurasi Cloudflare R2 terlebih dahulu sebelum migrasi musik.' });
    }
    const customState = await getCustomMusicLibraryState({ force: true });
    const nextBuiltinUrls = { ...(customState.builtinR2Urls || {}) };
    let migrated = 0;

    for (const track of MUSIC_LIBRARY) {
      const localPath = path.join(FRONTEND_DIR, track.file);
      if (!fs.existsSync(localPath)) continue;
      const buf = fs.readFileSync(localPath);
      const ext = path.extname(localPath).toLowerCase();
      const mime = ext === '.mp3' ? 'audio/mpeg' : ext === '.ogg' ? 'audio/ogg' : 'audio/wav';
      const uploaded = await putR2Object(r2Cfg, {
        key: `musics/builtin/${path.basename(localPath)}`,
        body: buf,
        contentType: mime
      });
      nextBuiltinUrls[track.id] = uploaded.publicUrl;
      migrated += 1;
    }

    const nextCustomTracks = [];
    for (const track of customState.tracks || []) {
      if (track.storage !== 'r2' && track.file) {
        const localPath = path.join(FRONTEND_DIR, track.file);
        if (fs.existsSync(localPath)) {
          const buf = fs.readFileSync(localPath);
          const ext = path.extname(localPath).toLowerCase();
          const mime = ext === '.mp3' ? 'audio/mpeg' : ext === '.ogg' ? 'audio/ogg' : 'audio/wav';
          const uploaded = await putR2Object(r2Cfg, {
            key: `musics/custom/${path.basename(localPath)}`,
            body: buf,
            contentType: mime
          });
          nextCustomTracks.push({ ...track, url: uploaded.publicUrl, storage_key: uploaded.key, storage: 'r2' });
          migrated += 1;
          continue;
        }
      }
      nextCustomTracks.push(track);
    }

    await saveCustomMusicLibraryState({ tracks: nextCustomTracks, builtinR2Urls: nextBuiltinUrls }, req.admin.id);
    const lib = await getEffectiveMusicLibrary({ force: true });
    await writeAuditLog(req.admin.id, 'r2_music_library_migrated', { migrated });
    res.json({
      migrated,
      tracks: lib.tracks,
      message: `${migrated} file musik berhasil dipindahkan ke Cloudflare R2 CDN!`
    });
  } catch (error) { next(error); }
});

app.post('/api/master/music-library', requireAuth, requirePermission('templates.manage'), async (req, res, next) => {
  try {
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const theme = String(req.body?.theme || 'Custom Koleksi').trim().slice(0, 80);
    const mood = String(req.body?.mood || 'Elegan & Romantis').trim().slice(0, 80);
    const originalName = String(req.body?.originalName || 'track.mp3').trim();
    const contentBase64 = String(req.body?.contentBase64 || '').replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
    if (!title || !contentBase64) {
      return res.status(400).json({ message: 'Judul lagu dan file audio wajib diisi.' });
    }
    const buf = Buffer.from(contentBase64, 'base64');
    if (!buf.length || buf.length > 10 * 1024 * 1024) {
      return res.status(400).json({ message: 'Ukuran file musik maksimal 10 MB.' });
    }
    const rawExt = path.extname(originalName).toLowerCase();
    const ext = ['.mp3', '.ogg', '.wav', '.m4a'].includes(rawExt) ? rawExt : '.mp3';
    const mime = ext === '.mp3' ? 'audio/mpeg' : ext === '.ogg' ? 'audio/ogg' : ext === '.m4a' ? 'audio/mp4' : 'audio/wav';
    const slugId = `custom-${slugifyText(title, 'track')}-${Date.now().toString(36)}`.slice(0, 64);
    const fileName = `${slugId}${ext}`;

    const r2Cfg = await getCloudflareR2Config({ force: true });
    let publicUrl = null;
    let storageKey = null;
    let localRelFile = null;

    if (r2Cfg.active) {
      const uploaded = await putR2Object(r2Cfg, {
        key: `musics/custom/${fileName}`,
        body: buf,
        contentType: mime
      });
      publicUrl = uploaded.publicUrl;
      storageKey = uploaded.key;
    } else {
      const musicDir = path.join(FRONTEND_DIR, 'assets', 'music');
      fs.mkdirSync(musicDir, { recursive: true });
      fs.writeFileSync(path.join(musicDir, fileName), buf);
      localRelFile = `assets/music/${fileName}`;
    }

    const customState = await getCustomMusicLibraryState({ force: true });
    const newTrack = {
      id: slugId,
      title,
      theme,
      mood,
      file: localRelFile,
      url: publicUrl,
      storage_key: storageKey,
      storage: publicUrl ? 'r2' : 'local',
      byte_size: buf.length,
      uploaded_at: new Date().toISOString()
    };
    const nextTracks = [newTrack, ...(customState.tracks || [])];
    await saveCustomMusicLibraryState({ ...customState, tracks: nextTracks }, req.admin.id);
    await writeAuditLog(req.admin.id, 'music_library_track_uploaded', { id: slugId, storage: newTrack.storage, bytes: buf.length });
    const lib = await getEffectiveMusicLibrary({ force: true });
    res.status(201).json({
      track: newTrack,
      tracks: lib.tracks,
      message: publicUrl
        ? `Lagu "${title}" berhasil diunggah ke Cloudflare R2 CDN (${Math.ceil(buf.length / 1024)} KB)!`
        : `Lagu "${title}" tersimpan di katalog musik lokal (${Math.ceil(buf.length / 1024)} KB). Aktifkan R2 kapan saja untuk migrasi otomatis.`
    });
  } catch (error) { next(error); }
});

app.delete('/api/master/music-library/:trackId', requireAuth, requirePermission('templates.manage'), async (req, res, next) => {
  try {
    const trackId = String(req.params.trackId || '').trim();
    const customState = await getCustomMusicLibraryState({ force: true });
    const target = (customState.tracks || []).find((t) => t.id === trackId);
    if (!target) {
      return res.status(404).json({ message: 'Lagu kustom tidak ditemukan (lagu bawaan tidak dapat dihapus).' });
    }
    if (target.storage_key) {
      const r2Cfg = await getCloudflareR2Config({ force: true });
      if (r2Cfg.configured) {
        await deleteR2Object(r2Cfg, target.storage_key).catch(() => {});
      }
    }
    if (target.file) {
      const localPath = path.join(FRONTEND_DIR, target.file);
      if (fs.existsSync(localPath)) {
        try { fs.unlinkSync(localPath); } catch { /* ignore */ }
      }
    }
    const nextTracks = (customState.tracks || []).filter((t) => t.id !== trackId);
    await saveCustomMusicLibraryState({ ...customState, tracks: nextTracks }, req.admin.id);
    const lib = await getEffectiveMusicLibrary({ force: true });
    res.json({ tracks: lib.tracks, message: `Lagu "${target.title}" dihapus dari katalog.` });
  } catch (error) { next(error); }
});

// =============================================================================
// PUBLIC ENDPOINTS (NO LOGIN REQUIRED: GUEST INVITATIONS, OG SHARE, RSVPs, STOREFRONT)
// =============================================================================
function escapeHtmlAttr(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  })[ch]);
}

function resolveFrontendBaseUrl(req) {
  const queryOrigin = String(req.query?.app || '').trim().replace(/\/+$/, '');
  if (queryOrigin && /^https?:\/\/[^/\s]+$/i.test(queryOrigin)) {
    const isAllowed = config.frontendOrigins.includes(queryOrigin)
      || (!config.isProduction && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(queryOrigin));
    if (isAllowed) return queryOrigin;
  }
  const configured = config.frontendOrigins[0];
  if (configured) return configured.replace(/\/+$/, '');
  return config.isProduction ? `${req.protocol}://${req.get('host')}` : `${req.protocol}://${req.hostname}:5500`;
}

async function handlePublicInvitationSharePage(req, res, next) {
  try {
    const publicSlug = String(req.params.publicSlug || '').trim().toLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(publicSlug)) {
      return res.status(400).send('Tautan undangan tidak valid.');
    }
    const { rows } = await pool.query(`
      SELECT w.client_id, w.public_slug, w.invitation_title, w.share_config,
        w.is_published, w.published_at, w.expires_at, w.created_at AS workspace_created_at,
        c.company_name, t.name AS template_name, t.slug AS template_slug,
        s.seller_name,
        (
          SELECT u.id FROM workspace_uploads u
          WHERE u.client_id = w.client_id AND u.file_type = 'image'
          ORDER BY u.created_at DESC LIMIT 1
        ) AS cover_upload_id
      FROM client_template_workspaces w
      JOIN clients c ON c.id = w.client_id
      JOIN invitation_templates t ON t.id = w.template_id
      LEFT JOIN sellers s ON s.admin_id = w.seller_id
      WHERE w.public_slug = $1
    `, [publicSlug]);

    const item = rows[0];
    if (!item) {
      return res.status(404).send('<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Undangan Tidak Ditemukan</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#1c1510;color:#fef8ea;text-align:center;padding:2rem"><div><h2 style="margin:0 0 .5rem">Undangan tidak ditemukan</h2><p style="opacity:.8;max-width:420px;line-height:1.6">Tautan undangan ini tidak ditemukan atau belum dipublikasikan.</p></div></body></html>');
    }
    const expiryMeta = computeInvitationExpiryMeta(item);
    if (expiryMeta.is_expired) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(410).send(`<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Masa Aktif Undangan Berakhir · ${escapeHtmlAttr(item.invitation_title || item.company_name || 'Undangan Digital')}</title>
</head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,-apple-system,sans-serif;background:linear-gradient(155deg,#16100c,#2c2016);color:#fef8ea;text-align:center;padding:1.75rem">
  <div style="max-width:460px;padding:2rem 1.6rem;border-radius:20px;background:rgba(255,255,255,.06);border:1px solid rgba(212,162,76,.35);box-shadow:0 24px 60px rgba(0,0,0,.4)">
    <div style="font-size:2rem;margin-bottom:.65rem">⏳</div>
    <p style="margin:0 0 .35rem;font-size:.75rem;letter-spacing:.14em;text-transform:uppercase;color:#f4d898;font-weight:700">Masa Aktif 30 Hari Selesai</p>
    <h1 style="margin:0 0 .75rem;font-size:1.45rem;line-height:1.3">${escapeHtmlAttr(item.invitation_title || item.company_name || 'Undangan Digital')}</h1>
    <p style="margin:0;color:#dfd4c2;font-size:.92rem;line-height:1.65">Masa tayang undangan digital ini (${INVITATION_LIFETIME_DAYS} hari) di server telah berakhir. Apabila Anda adalah pemilik undangan, hubungi ${escapeHtmlAttr(item.seller_name || 'penyedia undangan Anda')} untuk perpanjangan atau gunakan file arsip HTML/ZIP yang telah Anda unduh.</p>
  </div>
</body>
</html>`);
    }
    if (!item.is_published) {
      return res.status(404).send('<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Undangan Belum Dipublikasikan</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#1c1510;color:#fef8ea;text-align:center;padding:2rem"><div><h2 style="margin:0 0 .5rem">Undangan belum dipublikasikan</h2><p style="opacity:.8;max-width:420px;line-height:1.6">Silakan hubungi pemilik undangan untuk tautan terbaru.</p></div></body></html>');
    }

    const cfg = item.share_config || {};
    const guestTo = String(req.query?.to || '').trim().slice(0, 140);
    const coupleNames = String(cfg.couple_names || item.invitation_title || item.company_name || 'Undangan Digital').trim();
    const eventTitle = String(cfg.event_title || 'Pernikahan').trim();
    const ogTitle = guestTo
      ? `Undangan ${eventTitle} ${coupleNames} — Kepada Yth. ${guestTo}`
      : `Undangan ${eventTitle} ${coupleNames}`;

    const descParts = [];
    if (guestTo) descParts.push(`Kepada Yth. ${guestTo}, kami mengundang Anda hadir pada acara ${eventTitle} ${coupleNames}.`);
    else descParts.push(`Kami mengundang Anda hadir pada acara ${eventTitle} ${coupleNames}.`);
    if (cfg.event_date) descParts.push(cfg.event_date);
    if (cfg.event_time) descParts.push(cfg.event_time);
    if (cfg.venue_name) descParts.push(cfg.venue_name);
    const ogDescription = descParts.join(' · ').slice(0, 280);

    const apiOrigin = `${req.protocol}://${req.get('host')}`;
    const frontendBase = resolveFrontendBaseUrl(req);
    const thumbRel = getTemplateThumbnailUrl(FRONTEND_TEMPLATES_DIR, item.template_slug);
    const ogImage = item.cover_upload_id
      ? `${apiOrigin}/api/public/invitations/${encodeURIComponent(publicSlug)}/assets/${item.cover_upload_id}`
      : (thumbRel ? `${frontendBase}/${thumbRel}` : '');

    const targetUrl = new URL(`${frontendBase}/templates/${encodeURIComponent(item.template_slug)}/index.html`);
    targetUrl.searchParams.set('invitation', publicSlug);
    if (guestTo) targetUrl.searchParams.set('to', guestTo);
    const redirectHref = targetUrl.toString();

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=120');
    return res.send(`<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlAttr(ogTitle)}</title>
  <meta name="description" content="${escapeHtmlAttr(ogDescription)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${escapeHtmlAttr(item.seller_name || 'Undangan Digital')}" />
  <meta property="og:title" content="${escapeHtmlAttr(ogTitle)}" />
  <meta property="og:description" content="${escapeHtmlAttr(ogDescription)}" />
  ${ogImage ? `<meta property="og:image" content="${escapeHtmlAttr(ogImage)}" />` : ''}
  <meta property="og:url" content="${escapeHtmlAttr(`${apiOrigin}${req.originalUrl}`)}" />
  <meta name="twitter:card" content="${ogImage ? 'summary_large_image' : 'summary'}" />
  <meta name="twitter:title" content="${escapeHtmlAttr(ogTitle)}" />
  <meta name="twitter:description" content="${escapeHtmlAttr(ogDescription)}" />
  ${ogImage ? `<meta name="twitter:image" content="${escapeHtmlAttr(ogImage)}" />` : ''}
  <noscript><meta http-equiv="refresh" content="0;url=${escapeHtmlAttr(redirectHref)}" /></noscript>
</head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#1c1510;color:#fef8ea;text-align:center;padding:1.5rem">
  <div>
    <h1 style="font-size:1.35rem;margin:0 0 .5rem">${escapeHtmlAttr(coupleNames)}</h1>
    <p style="opacity:.82;margin:0 0 1.2rem">Membuka undangan digital Anda…</p>
    <a href="${escapeHtmlAttr(redirectHref)}" style="display:inline-block;padding:.75rem 1.25rem;border-radius:999px;background:linear-gradient(135deg,#f6dca0,#d4a24c);color:#1c1510;font-weight:700;text-decoration:none">Buka Undangan</a>
  </div>
  <script>window.location.replace(${JSON.stringify(redirectHref).replace(/</g, '\\u003c')});</script>
</body>
</html>`);
  } catch (error) {
    next(error);
  }
}

app.get('/u/:publicSlug', handlePublicInvitationSharePage);
app.get('/invite/:publicSlug', handlePublicInvitationSharePage);

app.get('/api/public/invitations/:publicSlug', async (req, res, next) => {
  try {
    const publicSlug = String(req.params.publicSlug || '').trim().toLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(publicSlug)) {
      return res.status(400).json({ message: 'Slug undangan tidak valid.' });
    }
    const { rows } = await pool.query(`
      SELECT w.client_id, w.public_slug, w.invitation_title, w.design_data, w.asset_data, w.share_config,
        w.is_published, w.published_at, w.expires_at, w.created_at AS workspace_created_at, w.view_count,
        c.company_name, c.deadline,
        t.name AS template_name, t.slug AS template_slug,
        s.seller_name, s.seller_domain, s.whatsapp_number AS seller_whatsapp, s.status AS seller_status
      FROM client_template_workspaces w
      JOIN clients c ON c.id = w.client_id
      JOIN invitation_templates t ON t.id = w.template_id
      LEFT JOIN sellers s ON s.admin_id = w.seller_id
      WHERE w.public_slug = $1
    `, [publicSlug]);

    const item = rows[0];
    if (!item) {
      return res.status(404).json({ message: 'Undangan belum dipublikasikan atau tidak ditemukan.' });
    }
    const expiryMeta = computeInvitationExpiryMeta(item);
    if (expiryMeta.is_expired) {
      return res.status(410).json({
        code: 'INVITATION_EXPIRED',
        expires_at: expiryMeta.expires_at,
        message: `Masa aktif undangan digital (${INVITATION_LIFETIME_DAYS} hari) di server telah berakhir.`
      });
    }
    if (!item.is_published) {
      return res.status(404).json({ message: 'Undangan belum dipublikasikan atau tidak ditemukan.' });
    }
    if (item.seller_status && item.seller_status !== 'active') {
      return res.status(423).json({ message: 'Undangan sementara tidak aktif.' });
    }

    await pool.query(
      'UPDATE client_template_workspaces SET view_count = view_count + 1 WHERE client_id = $1',
      [item.client_id]
    );

    const guestTo = String(req.query?.to || '').trim();
    const [rsvpStats, guestPassRes] = await Promise.all([
      pool.query(`
        SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE attendance = 'hadir')::int AS attending,
          COALESCE(SUM(guest_count) FILTER (WHERE attendance = 'hadir'), 0)::int AS total_pax
        FROM invitation_rsvps
        WHERE client_id = $1
      `, [item.client_id]),
      guestTo
        ? pool.query(`
            SELECT checkin_code, salutation, guest_name, guest_group, max_pax, checked_in_at
            FROM invitation_guests
            WHERE client_id = $1
              AND (LOWER(guest_name) = LOWER($2) OR LOWER(TRIM(salutation || ' ' || guest_name)) = LOWER($2))
            LIMIT 1
          `, [item.client_id, guestTo])
        : Promise.resolve({ rows: [] })
    ]);

    const presetId = item.asset_data?.backsound_preset;
    const presetTrack = presetId ? await findMusicTrackById(presetId) : null;

    res.json({
      invitation: {
        public_slug: item.public_slug,
        title: item.invitation_title || item.company_name,
        template_slug: item.template_slug,
        template_name: item.template_name,
        seller_name: item.seller_name,
        seller_domain: item.seller_domain,
        seller_whatsapp: item.seller_whatsapp,
        design: item.design_data || {},
        assets: {
          ...(item.asset_data || {}),
          backsound_preset_file: presetTrack ? (presetTrack.file || null) : null,
          backsound_preset_url: presetTrack ? (presetTrack.url || null) : null,
          backsound_preset_title: presetTrack ? presetTrack.title : null
        },
        share_config: item.share_config || {},
        guest_pass: guestPassRes.rows[0] || null,
        published_at: item.published_at,
        expires_at: expiryMeta.expires_at,
        days_remaining: expiryMeta.days_remaining,
        view_count: Number(item.view_count || 0) + 1,
        rsvp_summary: rsvpStats.rows[0]
      }
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/public/invitations/:publicSlug/assets/:uploadId', async (req, res, next) => {
  try {
    const publicSlug = String(req.params.publicSlug || '').trim().toLowerCase();
    const uploadId = Number(req.params.uploadId);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(publicSlug) || !Number.isInteger(uploadId)) {
      return res.status(400).json({ message: 'Permintaan aset tidak valid.' });
    }
    const { rows } = await pool.query(`
      SELECT u.original_name, u.mime_type, u.file_data, u.public_url, w.expires_at, w.published_at, w.created_at AS workspace_created_at
      FROM workspace_uploads u
      JOIN client_template_workspaces w ON w.client_id = u.client_id AND w.seller_id = u.seller_id
      WHERE w.public_slug = $1 AND w.is_published = TRUE AND u.id = $2
    `, [publicSlug, uploadId]);
    const upload = rows[0];
    if (!upload) return res.status(404).json({ message: 'Aset tidak ditemukan.' });
    if (computeInvitationExpiryMeta(upload).is_expired) {
      return res.status(410).json({ code: 'INVITATION_EXPIRED', message: 'Masa aktif undangan telah berakhir.' });
    }
    if (upload.public_url && /^https?:\/\//i.test(upload.public_url)) {
      return res.redirect(302, upload.public_url);
    }
    res.setHeader('Content-Type', upload.mime_type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(upload.file_data);
  } catch (error) {
    next(error);
  }
});

app.get('/api/public/invitations/:publicSlug/rsvps', async (req, res, next) => {
  try {
    const publicSlug = String(req.params.publicSlug || '').trim().toLowerCase();
    const workspace = await pool.query(
      'SELECT client_id, expires_at, published_at, created_at AS workspace_created_at FROM client_template_workspaces WHERE public_slug = $1 AND is_published = TRUE',
      [publicSlug]
    );
    if (!workspace.rows[0]) return res.status(404).json({ message: 'Undangan tidak ditemukan.' });
    if (computeInvitationExpiryMeta(workspace.rows[0]).is_expired) {
      return res.status(410).json({ code: 'INVITATION_EXPIRED', message: 'Masa aktif undangan telah berakhir.' });
    }
    const clientId = workspace.rows[0].client_id;
    const [list, summary] = await Promise.all([
      pool.query(
        'SELECT id, guest_name, attendance, guest_count, message, created_at FROM invitation_rsvps WHERE client_id = $1 ORDER BY created_at DESC LIMIT 60',
        [clientId]
      ),
      pool.query(`
        SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE attendance = 'hadir')::int AS attending,
          COUNT(*) FILTER (WHERE attendance = 'tidak_hadir')::int AS declined,
          COUNT(*) FILTER (WHERE attendance = 'ragu')::int AS maybe,
          COALESCE(SUM(guest_count) FILTER (WHERE attendance = 'hadir'), 0)::int AS total_pax
        FROM invitation_rsvps WHERE client_id = $1
      `, [clientId])
    ]);
    res.json({ rsvps: list.rows, summary: summary.rows[0] });
  } catch (error) {
    next(error);
  }
});

app.post('/api/public/invitations/:publicSlug/rsvps', publicWriteRateLimit, async (req, res, next) => {
  try {
    const publicSlug = String(req.params.publicSlug || '').trim().toLowerCase();
    const guestName = String(req.body?.guestName || '').trim();
    const attendance = String(req.body?.attendance || 'hadir').trim();
    const guestCount = Number(req.body?.guestCount ?? 1);
    const message = String(req.body?.message || '').trim();

    if (!guestName || guestName.length > 160 || !['hadir', 'tidak_hadir', 'ragu'].includes(attendance)
      || !Number.isInteger(guestCount) || guestCount < 0 || guestCount > 20 || message.length > 1000) {
      return res.status(400).json({ message: 'Isi nama tamu, status kehadiran, jumlah tamu (0-20), dan ucapan dengan benar.' });
    }

    const workspace = await pool.query(
      'SELECT client_id, expires_at, published_at, created_at AS workspace_created_at FROM client_template_workspaces WHERE public_slug = $1 AND is_published = TRUE',
      [publicSlug]
    );
    if (!workspace.rows[0]) return res.status(404).json({ message: 'Undangan tidak ditemukan.' });
    if (computeInvitationExpiryMeta(workspace.rows[0]).is_expired) {
      return res.status(410).json({ code: 'INVITATION_EXPIRED', message: 'Masa aktif undangan 30 hari telah berakhir sehingga RSVP ditutup.' });
    }

    const { rows } = await pool.query(`
      INSERT INTO invitation_rsvps (client_id, guest_name, attendance, guest_count, message)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, guest_name, attendance, guest_count, message, created_at
    `, [workspace.rows[0].client_id, guestName, attendance, attendance === 'tidak_hadir' ? 0 : Math.max(1, guestCount), message]);

    res.status(201).json({ rsvp: rows[0] });
  } catch (error) {
    next(error);
  }
});

function normalizeDomainHost(rawHost) {
  return String(rawHost || '')
    .split(',')[0]
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .split(':')[0]
    .replace(/^www\./, '');
}

function getPlatformBaseDomains() {
  const domains = new Set(['asakisah.id']);
  for (const origin of config.frontendOrigins || []) {
    try {
      const host = new URL(origin).hostname.toLowerCase().replace(/^www\./, '');
      if (host && !['localhost', '127.0.0.1'].includes(host) && !/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
        domains.add(host);
      }
    } catch { /* ignore */ }
  }
  return [...domains];
}

function getPrimaryPlatformDomain() {
  return getPlatformBaseDomains()[0] || 'asakisah.id';
}

function isPlatformRootHost(host) {
  const clean = normalizeDomainHost(host);
  if (!clean) return true;
  if (['localhost', '127.0.0.1', 'asakisah-web'].includes(clean)) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(clean)) return true;
  return getPlatformBaseDomains().includes(clean);
}

function getCanonicalSellerHost(sellerDomain) {
  const clean = normalizeDomainHost(sellerDomain);
  if (!clean) return '';
  if (clean.includes('.')) return clean;
  return `${clean}.${getPrimaryPlatformDomain()}`;
}

function expandSellerDomainCandidates(rawValue, { allowPlatformRoot = false } = {}) {
  const clean = normalizeDomainHost(rawValue);
  if (!clean) return [];
  if (!allowPlatformRoot && isPlatformRootHost(clean)) return [];

  const out = new Set([clean]);
  for (const baseDomain of getPlatformBaseDomains()) {
    const suffix = `.${baseDomain}`;
    if (clean.endsWith(suffix)) {
      const sub = clean.slice(0, -suffix.length);
      if (sub && !sub.includes('.')) out.add(sub);
    } else if (!clean.includes('.')) {
      out.add(`${clean}${suffix}`);
    }
  }
  return [...out];
}

function isPrivateIpAddress(ip) {
  const s = String(ip || '').trim().toLowerCase();
  if (!s) return true;
  if (s === '::1' || s.startsWith('fc') || s.startsWith('fd') || s.startsWith('fe80:')) return true;
  const parts = s.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
  if (parts[0] === 169 && parts[1] === 254) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

const subdomainProbeCache = new Map();

async function checkSellerSubdomainStatus(seller, { forceRefresh = false } = {}) {
  const primaryDomain = getPrimaryPlatformDomain();
  const targetHost = getCanonicalSellerHost(seller.seller_domain);
  const subdomainUrl = targetHost ? `https://${targetHost}` : '';
  const queryUrl = `https://${primaryDomain}/storefront.html?seller=${encodeURIComponent(seller.seller_domain)}`;

  if (!targetHost || isPlatformRootHost(targetHost) || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(targetHost)) {
    return {
      seller_id: seller.seller_id,
      seller_domain: seller.seller_domain,
      target_host: targetHost,
      subdomain_ready: false,
      dns_resolved: false,
      reason: 'invalid_host',
      subdomain_url: subdomainUrl,
      query_url: queryUrl,
      recommended_url: queryUrl
    };
  }

  const cacheKey = `${seller.seller_id}:${targetHost}`;
  const cached = subdomainProbeCache.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  let dnsResolved = false;
  let result;
  try {
    const records = await dns.lookup(targetHost, { all: true });
    if (!records.length || records.some((r) => isPrivateIpAddress(r.address))) {
      result = {
        seller_id: seller.seller_id,
        seller_domain: seller.seller_domain,
        target_host: targetHost,
        subdomain_ready: false,
        dns_resolved: false,
        reason: 'dns_not_public',
        subdomain_url: subdomainUrl,
        query_url: queryUrl,
        recommended_url: queryUrl
      };
    } else {
      dnsResolved = true;
      const probeUrl = `https://${targetHost}/api/public/storefront/resolve?host=${encodeURIComponent(targetHost)}`;
      const res = await fetch(probeUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(3000)
      });
      const data = res.ok ? await res.json().catch(() => null) : null;
      const matched = Boolean(res.ok && data?.seller?.seller_id === seller.seller_id);
      result = {
        seller_id: seller.seller_id,
        seller_domain: seller.seller_domain,
        target_host: targetHost,
        subdomain_ready: matched,
        dns_resolved: true,
        reason: matched ? 'ok' : `http_${res.status}`,
        subdomain_url: subdomainUrl,
        query_url: queryUrl,
        recommended_url: matched ? subdomainUrl : queryUrl
      };
    }
  } catch (error) {
    const code = error?.code || error?.cause?.code || '';
    const isDnsMiss = ['ENOTFOUND', 'EAI_AGAIN', 'ENODATA', 'ESERVFAIL'].includes(code);
    result = {
      seller_id: seller.seller_id,
      seller_domain: seller.seller_domain,
      target_host: targetHost,
      subdomain_ready: false,
      dns_resolved: dnsResolved && !isDnsMiss,
      reason: isDnsMiss ? 'dns_not_found' : 'https_unreachable',
      subdomain_url: subdomainUrl,
      query_url: queryUrl,
      recommended_url: queryUrl
    };
  }

  const ttlMs = result.subdomain_ready ? 60_000 : 15_000;
  subdomainProbeCache.set(cacheKey, { result, expiresAt: Date.now() + ttlMs });
  if (subdomainProbeCache.size > 500) {
    const oldestKey = subdomainProbeCache.keys().next().value;
    if (oldestKey) subdomainProbeCache.delete(oldestKey);
  }
  return result;
}

const INVITATION_EVENT_TYPES = ['pernikahan', 'aqiqah', 'ulang_tahun'];
const INVITATION_EVENT_TYPE_LABELS = {
  pernikahan: 'Undangan Pernikahan',
  aqiqah: 'Undangan Aqiqah',
  ulang_tahun: 'Undangan Ulang Tahun'
};
const INVITATION_STYLE_CATEGORIES = ['Adat', 'Classic', 'Luxury', 'Game 2D', 'Game 3D', 'Religion'];

function normalizeEventType(value, fallback = 'pernikahan') {
  const raw = String(value || '').trim().toLowerCase();
  if (INVITATION_EVENT_TYPES.includes(raw)) return raw;
  if (raw === 'wedding' || raw === 'undangan pernikahan') return 'pernikahan';
  if (raw === 'khitanan' || raw === 'akikah' || raw === 'undangan aqiqah') return 'aqiqah';
  if (raw === 'birthday' || raw === 'ulang-tahun' || raw === 'ulang tahun' || raw === 'undangan ulang tahun') return 'ulang_tahun';
  return fallback;
}

function normalizeStyleCategory(value, fallback = 'Classic') {
  const raw = String(value || '').trim();
  const exact = INVITATION_STYLE_CATEGORIES.find((c) => c.toLowerCase() === raw.toLowerCase());
  if (exact) return exact;
  const low = raw.toLowerCase();
  if (low === 'tradisional') return 'Adat';
  if (low === 'islami' || low === 'religi') return 'Religion';
  if (low === 'floral' || low === 'modern' || low === 'minimalis') return 'Classic';
  return fallback;
}

function normalizeSellerCatalogConfig(rawConfig) {
  const cfg = rawConfig && typeof rawConfig === 'object' && !Array.isArray(rawConfig) ? rawConfig : {};
  const enabledEventTypes = Array.isArray(cfg.enabled_event_types)
    ? INVITATION_EVENT_TYPES.filter((t) => cfg.enabled_event_types.includes(t))
    : [...INVITATION_EVENT_TYPES];
  const enabledCategories = Array.isArray(cfg.enabled_categories)
    ? INVITATION_STYLE_CATEGORIES.filter((c) => cfg.enabled_categories.includes(c))
    : [...INVITATION_STYLE_CATEGORIES];
  return {
    enabled_event_types: enabledEventTypes.length ? enabledEventTypes : [...INVITATION_EVENT_TYPES],
    enabled_categories: enabledCategories.length ? enabledCategories : [...INVITATION_STYLE_CATEGORIES]
  };
}

async function resolveActiveSeller(req, explicitIdentifier = '') {
  const cleanId = String(explicitIdentifier || '').trim().toLowerCase();
  const candidates = [];
  const pushCandidate = (value) => {
    if (value && !candidates.includes(value)) candidates.push(value);
  };

  if (cleanId && cleanId !== 'auto') {
    pushCandidate(cleanId);
    for (const item of expandSellerDomainCandidates(cleanId, { allowPlatformRoot: true })) {
      pushCandidate(item);
    }
  }

  const hostSources = [
    req.query?.host,
    req.headers['x-forwarded-host'],
    req.headers.host,
    req.headers.origin
  ];
  for (const source of hostSources) {
    for (const item of expandSellerDomainCandidates(source, { allowPlatformRoot: false })) {
      pushCandidate(item);
    }
  }

  for (const candidate of candidates) {
    const res = await pool.query(`
      SELECT id, admin_id, seller_id, seller_name, seller_domain, seller_email, whatsapp_number,
        brand_tagline, brand_color, accent_color, hero_title, about_text, instagram_handle,
        office_address, logo_url, self_edit_price_delta::float AS self_edit_price_delta,
        COALESCE(payment_config, '{}'::jsonb) AS payment_config,
        COALESCE(catalog_config, '{}'::jsonb) AS catalog_config, status
      FROM sellers
      WHERE (LOWER(seller_domain) = $1 OR LOWER(seller_id) = $1)
        AND status = 'active'
        AND COALESCE(partner_type, 'reseller') = 'reseller'
      LIMIT 1
    `, [candidate]);
    if (res.rows[0]?.admin_id) return res.rows[0];
  }
  return null;
}

async function buildStorefrontPayload(seller) {
  await syncTemplatesFromDisk(FRONTEND_TEMPLATES_DIR);
  const catalogConfig = normalizeSellerCatalogConfig(seller.catalog_config);
  const [templatesRes, statsRes, reviewsRes] = await Promise.all([
    pool.query(`
      SELECT t.id, t.template_key, t.slug, t.primary_color, t.accent_color, t.font_pair, t.is_featured,
        COALESCE(NULLIF(cat.custom_event_type, ''), t.event_type, 'pernikahan') AS event_type,
        COALESCE(NULLIF(cat.custom_category, ''), t.category, 'Classic') AS category,
        COALESCE(NULLIF(cat.custom_name, ''), t.name) AS name,
        COALESCE(NULLIF(cat.custom_description, ''), t.description) AS description,
        COALESCE(cat.selling_price, t.base_price)::float AS selling_price,
        cat.self_edit_price::float AS custom_self_edit_price,
        COALESCE(cat.is_enabled, TRUE) AS is_enabled
      FROM invitation_templates t
      LEFT JOIN seller_template_catalog cat ON cat.template_id = t.id AND cat.seller_id = $1
      WHERE t.status = 'published' AND COALESCE(cat.is_enabled, TRUE) = TRUE
      ORDER BY COALESCE(cat.display_order, 0) ASC, t.is_featured DESC, t.name ASC
    `, [seller.admin_id]),
    pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM clients WHERE seller_id = $1) AS total_clients,
        (SELECT COUNT(*)::int FROM client_template_workspaces WHERE seller_id = $1 AND is_published = TRUE) AS published_invitations
    `, [seller.admin_id]),
    pool.query(`
      SELECT id, author_name, author_role, rating, comment, created_at
      FROM platform_reviews
      WHERE scope = 'seller' AND seller_id = $1 AND is_published = TRUE
      ORDER BY updated_at DESC, created_at DESC
      LIMIT 24
    `, [seller.admin_id])
  ]);

  const enabledEventSet = new Set(catalogConfig.enabled_event_types);
  const enabledCatSet = new Set(catalogConfig.enabled_categories);
  const visibleTemplates = templatesRes.rows
    .map((t) => ({
      ...t,
      event_type: normalizeEventType(t.event_type, 'pernikahan'),
      category: normalizeStyleCategory(t.category, 'Classic')
    }))
    .filter((t) => enabledEventSet.has(t.event_type) && enabledCatSet.has(t.category));

  const sellerReviews = reviewsRes.rows;
  const sellerAvgRating = sellerReviews.length
    ? Number((sellerReviews.reduce((s, r) => s + Number(r.rating || 5), 0) / sellerReviews.length).toFixed(1))
    : 5.0;

  const delta = Number(seller.self_edit_price_delta ?? 50000);
  const partnerPay = resolvePartnerQrisConfig(seller);
  const isMidtrans = config.paymentGateway === 'midtrans' && Boolean(config.midtransServerKey);
  const partnerQrisReady = partnerPay.qris_mode === 'partner_gateway'
    ? isConfiguredEndpoint(partnerPay.createEndpoint)
    : partnerPay.qris_mode === 'partner_qris_static' && Boolean(partnerPay.staticPayload || partnerPay.hasUploadedQrisImage || partnerPay.qrisImageUrl);

  return {
    seller: {
      seller_id: seller.seller_id,
      seller_name: seller.seller_name,
      seller_domain: seller.seller_domain,
      public_host: getCanonicalSellerHost(seller.seller_domain),
      whatsapp_number: seller.whatsapp_number,
      brand_tagline: seller.brand_tagline || 'Koleksi undangan digital elegan & siap custom untuk hari spesial Anda.',
      brand_color: seller.brand_color || '#1c1917',
      accent_color: seller.accent_color || '#d4a84f',
      hero_title: seller.hero_title || `Wujudkan Undangan Digital Impian Bersama ${seller.seller_name}`,
      about_text: seller.about_text || `${seller.seller_name} menghadirkan undangan digital eksklusif bernuansa adat Nusantara hingga modern minimalis. Dilengkapi nama tamu personal, buku tamu QR, peta interaktif, dan musik latar pilihan.`,
      instagram_handle: seller.instagram_handle || '',
      office_address: seller.office_address || '',
      logo_url: seller.logo_url || '',
      self_edit_price_delta: delta,
      catalog_config: catalogConfig,
      // SECURITY: QRIS & rekening pembayaran TIDAK PERNAH dikirim ke endpoint etalase publik.
      // Instruksi pembayaran & QRIS hanya tersedia pada halaman pembayaran privat setelah checkout.
      payment_capabilities: {
        qris_available: true,
        partner_qris_ready: partnerQrisReady,
        partner_qris_mode: partnerPay.qris_mode,
        bank_transfer_available: Boolean(partnerPay.bankAccountNo)
      },
      stats: {
        template_count: visibleTemplates.length,
        total_clients: Math.max(25, Number(statsRes.rows[0]?.total_clients || 0)),
        published_invitations: Number(statsRes.rows[0]?.published_invitations || 0)
      }
    },
    payment_gateway: {
      mode: isMidtrans ? 'midtrans' : 'qris',
      sandbox_instant_enabled: config.enablePaymentSimulation,
      dedicated_payment_page: 'payment.html'
    },
    templates: visibleTemplates.map((t) => {
      const managedPrice = Number(t.selling_price || 0);
      const selfEditPrice = t.custom_self_edit_price !== null && t.custom_self_edit_price !== undefined
        ? Number(t.custom_self_edit_price)
        : Math.max(0, managedPrice + delta);
      return {
        ...t,
        managed_price: managedPrice,
        self_edit_price: selfEditPrice,
        has_files: templateHasFiles(t.slug),
        thumbnail_url: getTemplateThumbnailUrl(FRONTEND_TEMPLATES_DIR, t.slug)
      };
    }),
    reviews: sellerReviews,
    review_summary: {
      total: sellerReviews.length,
      avg_rating: sellerAvgRating
    }
  };
}

app.get('/api/public/sellers/:sellerId/logo', async (req, res, next) => {
  try {
    const rawId = String(req.params.sellerId || '').trim().slice(0, 120);
    if (!rawId) return res.status(404).end();
    const { rows } = await pool.query(`
      SELECT a.mime_type, a.file_data, a.updated_at
      FROM seller_media_assets a
      JOIN sellers s ON s.id = a.seller_row_id
      WHERE a.asset_kind = 'logo'
        AND (UPPER(s.seller_id) = UPPER($1) OR LOWER(s.seller_domain) = LOWER($1))
      LIMIT 1
    `, [rawId]);
    const asset = rows[0];
    if (!asset) return res.status(404).end();
    res.setHeader('Content-Type', asset.mime_type);
    res.setHeader('Cache-Control', req.query.v ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    return res.send(asset.file_data);
  } catch (error) {
    next(error);
  }
});

app.get('/api/public/storefront/resolve', async (req, res, next) => {
  try {
    const seller = await resolveActiveSeller(req, req.query?.seller || '');
    if (!seller) {
      return res.status(404).json({ message: 'Etalase seller tidak ditemukan untuk domain ini.' });
    }
    res.json(await buildStorefrontPayload(seller));
  } catch (error) {
    next(error);
  }
});

app.get('/api/public/storefront/domain-status', async (req, res, next) => {
  try {
    const seller = await resolveActiveSeller(req, req.query?.seller || '');
    if (!seller) {
      return res.status(404).json({ message: 'Etalase seller tidak ditemukan.' });
    }
    const status = await checkSellerSubdomainStatus(seller, {
      forceRefresh: req.query?.refresh === '1'
    });
    res.json(status);
  } catch (error) {
    next(error);
  }
});

app.get('/api/public/tls-ask', async (req, res, next) => {
  try {
    const domain = normalizeDomainHost(req.query?.domain);
    if (!domain) return res.status(400).send('missing domain');
    if (getPlatformBaseDomains().includes(domain)) return res.status(200).send('ok');
    const candidates = expandSellerDomainCandidates(domain, { allowPlatformRoot: false });
    if (!candidates.length) return res.status(403).send('forbidden');
    const check = await pool.query(
      "SELECT 1 FROM sellers WHERE LOWER(seller_domain) = ANY($1::text[]) AND status = 'active' AND COALESCE(partner_type, 'reseller') = 'reseller' LIMIT 1",
      [candidates]
    );
    if (check.rowCount > 0) return res.status(200).send('ok');
    return res.status(403).send('forbidden');
  } catch (error) {
    next(error);
  }
});

app.get('/api/public/storefront/:identifier', async (req, res, next) => {
  try {
    const seller = await resolveActiveSeller(req, req.params.identifier);
    if (!seller) {
      return res.status(404).json({ message: 'Etalase seller tidak ditemukan atau sedang nonaktif.' });
    }
    res.json(await buildStorefrontPayload(seller));
  } catch (error) {
    next(error);
  }
});

// Client Registration & Login Directly on Seller's Storefront
app.post('/api/public/storefront/:identifier/auth/register', authRateLimit, async (req, res, next) => {
  const connection = await pool.connect();
  try {
    const seller = await resolveActiveSeller(req, req.params.identifier);
    if (!seller) return res.status(404).json({ message: 'Etalase seller tidak ditemukan.' });
    const fullName = String(req.body?.fullName || '').trim().slice(0, 100);
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!fullName || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8) {
      return res.status(400).json({ message: 'Isi nama lengkap, email valid, dan password minimal 8 karakter.' });
    }
    if (isAllowedAdminGoogleEmail(email, config.googleAdminEmails)) {
      return res.status(409).json({ message: 'Email ini sudah terdaftar atau tidak dapat digunakan untuk pendaftaran publik.' });
    }

    await connection.query('BEGIN');
    const roleRes = await connection.query("SELECT id FROM roles WHERE role_key = 'client'");
    if (!roleRes.rows[0]) throw new Error('Role client belum tersedia.');
    const passwordHash = await bcrypt.hash(password, 12);
    const adminRes = await connection.query(
      'INSERT INTO admins (email, display_name, password_hash) VALUES ($1, $2, $3) RETURNING id',
      [email, fullName, passwordHash]
    );
    const adminId = adminRes.rows[0].id;
    await connection.query('INSERT INTO admin_roles (admin_id, role_id) VALUES ($1, $2)', [adminId, roleRes.rows[0].id]);
    await connection.query('COMMIT');

    await writeAuditLog(adminId, 'storefront_client_registered', { sellerId: seller.seller_id });
    const access = await getAdminAccess(adminId);
    const token = createToken(access);
    res.status(201).json({
      token,
      user: { id: access.id, email: access.email, name: access.display_name, role_keys: access.role_keys }
    });
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') return res.status(409).json({ message: 'Email ini sudah terdaftar. Silakan masuk menggunakan akun Anda.' });
    next(error);
  } finally {
    connection.release();
  }
});

app.post('/api/public/storefront/:identifier/auth/login', authRateLimit, async (req, res, next) => {
  try {
    const seller = await resolveActiveSeller(req, req.params.identifier);
    if (!seller) return res.status(404).json({ message: 'Etalase seller tidak ditemukan.' });
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) return res.status(400).json({ message: 'Email dan password wajib diisi.' });
    const { rows } = await pool.query('SELECT id, email, display_name, password_hash, is_active FROM admins WHERE email = $1', [email]);
    const user = rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ message: 'Email atau password salah.' });
    }
    if (!user.is_active) return res.status(403).json({ message: 'Akun ini sedang nonaktif.' });
    await pool.query('UPDATE admins SET last_login_at = NOW() WHERE id = $1', [user.id]);
    const access = await getAdminAccess(user.id);
    const token = createToken(access);
    res.json({
      token,
      user: { id: access.id, email: access.email, name: access.display_name, role_keys: access.role_keys }
    });
  } catch (error) { next(error); }
});

app.get('/api/public/storefront/:identifier/my-orders', requireAuth, async (req, res, next) => {
  try {
    const seller = await resolveActiveSeller(req, req.params.identifier);
    if (!seller) return res.status(404).json({ message: 'Etalase seller tidak ditemukan.' });
    const { rows } = await pool.query(`
      SELECT pt.id, pt.order_ref, pt.package_tier, pt.couple_names, pt.total_amount::float AS total_amount,
        pt.unique_code, pt.payment_method, pt.status, pt.expires_at, pt.paid_at, pt.created_at,
        pt.created_client_id, t.name AS template_name, t.slug AS template_slug,
        w.public_slug, COALESCE(w.allow_client_edit, FALSE) AS allow_client_edit
      FROM payment_transactions pt
      JOIN invitation_templates t ON t.id = pt.template_id
      LEFT JOIN client_template_workspaces w ON w.client_id = pt.created_client_id
      WHERE pt.seller_id = $1 AND pt.client_admin_id = $2
      ORDER BY pt.created_at DESC
      LIMIT 30
    `, [seller.admin_id, req.admin.id]);
    res.json({ orders: rows });
  } catch (error) { next(error); }
});

// Hybrid Checkout & Payment Gateway Fulfillment
async function fulfillPaidTransaction(connection, txRow) {
  if (txRow.status === 'paid' && txRow.created_client_id) {
    const existingWs = await connection.query(`
      SELECT w.client_id, w.public_slug, w.allow_client_edit, t.slug AS template_slug
      FROM client_template_workspaces w
      JOIN invitation_templates t ON t.id = w.template_id
      WHERE w.client_id = $1
    `, [txRow.created_client_id]);
    return existingWs.rows[0] || { client_id: txRow.created_client_id };
  }

  const [sellerRes, tplRes, userRes] = await Promise.all([
    connection.query('SELECT id FROM sellers WHERE admin_id = $1', [txRow.seller_id]),
    connection.query('SELECT id, name, slug, design_data FROM invitation_templates WHERE id = $1', [txRow.template_id]),
    connection.query('SELECT email FROM admins WHERE id = $1', [txRow.client_admin_id])
  ]);
  const tpl = tplRes.rows[0];
  const sellerProfileId = sellerRes.rows[0]?.id || null;
  const clientEmail = userRes.rows[0]?.email || null;
  const clientCode = `CHK-${String(txRow.id).padStart(4, '0')}`;
  const deadline = txRow.event_date || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
  const netRevenue = Math.max(0, Number(txRow.base_amount || 0) + Number(txRow.tier_adjustment || 0));
  const allowClientEdit = txRow.package_tier === 'self_edit';

  const clientInsert = await connection.query(`
    INSERT INTO clients (
      seller_id, seller_profile_id, client_admin_id, client_code, company_name, contact_name,
      email, phone, project_name, revenue, currency, deadline, status, payment_method, template_id
    )
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'IDR',$11,'active','cash',$12)
    RETURNING id
  `, [
    txRow.seller_id, sellerProfileId, txRow.client_admin_id, clientCode, txRow.couple_names,
    txRow.buyer_name, clientEmail, txRow.buyer_phone,
    `Undangan (${allowClientEdit ? 'Self-Edit' : 'Terima Beres'}) — ${tpl?.name || 'Custom'}`,
    netRevenue, deadline, txRow.template_id
  ]);
  const clientId = clientInsert.rows[0].id;

  await connection.query('INSERT INTO client_wallets (client_id) VALUES ($1)', [clientId]);
  await connection.query(`
    INSERT INTO invoices (client_id, invoice_number, amount, currency, due_date, status, sent_at, paid_at, notes)
    VALUES ($1, $2, $3, 'IDR', CURRENT_DATE, 'paid', NOW(), NOW(), $4)
  `, [clientId, `INV-${txRow.order_ref}`, txRow.total_amount, `Pembayaran checkout ${txRow.payment_method.toUpperCase()} · Paket ${allowClientEdit ? 'Bebas Edit Sendiri' : 'Terima Beres'}`]);

  const publicSlug = `${slugifyText(txRow.couple_names, 'undangan')}-${clientId}`;
  const hidePhotos = Boolean(txRow.gateway_raw_response?.order_options?.hide_photos)
    || /mode syar['’]?i.*sembunyikan foto/i.test(String(txRow.notes || ''));
  const shareConfig = {
    couple_names: txRow.couple_names,
    event_title: 'Pernikahan',
    event_date: txRow.event_date ? String(txRow.event_date) : '',
    event_time: '',
    venue_name: '',
    venue_address: '',
    guest_font_family: "'Cormorant Garamond', Georgia, serif",
    guest_font_style: 'classic_serif',
    message_preset: 'formal_islami',
    message_template: '',
    hide_photos: hidePhotos
  };
  const initialDesign = { ...(tpl?.design_data || {}), ...(hidePhotos ? { hidePhotos: true } : {}) };

  await connection.query(`
    INSERT INTO client_template_workspaces (
      client_id, seller_id, template_id, public_slug, invitation_title,
      is_published, allow_client_edit, design_data, share_config, status, expires_at
    )
    VALUES ($1,$2,$3,$4,$5,FALSE,$6,$7::jsonb,$8::jsonb,'in_progress', NOW() + make_interval(days => $9))
  `, [clientId, txRow.seller_id, txRow.template_id, publicSlug, txRow.couple_names, allowClientEdit, JSON.stringify(initialDesign), JSON.stringify(shareConfig), INVITATION_LIFETIME_DAYS]);

  await connection.query(
    "UPDATE payment_transactions SET status = 'paid', paid_at = NOW(), created_client_id = $1, updated_at = NOW() WHERE id = $2",
    [clientId, txRow.id]
  );

  return {
    client_id: clientId,
    public_slug: publicSlug,
    allow_client_edit: allowClientEdit,
    template_slug: tpl?.slug || ''
  };
}

function detectImageMagicMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) return 'image/gif';
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

function detectAudioMagicMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  const head4 = buffer.subarray(0, 4).toString('ascii');
  if (head4 === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WAVE') return 'audio/wav';
  if (head4 === 'OggS') return 'audio/ogg';
  if (buffer.subarray(0, 3).toString('ascii') === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') return 'audio/mp4';
  return null;
}

function buildPrivateClientPaymentInstructions(tx, sellerRow) {
  const partnerCfg = resolvePartnerQrisConfig(sellerRow);
  const uploadedQrisFallback = partnerCfg.qris_mode === 'partner_qris_static'
    && partnerCfg.hasUploadedQrisImage
    && tx?.order_ref
    ? buildCheckoutQrisImagePath(tx.order_ref)
    : null;
  const effectiveQrisImageUrl = tx.qris_image_url || uploadedQrisFallback || null;
  return {
    qris_mode: partnerCfg.qris_mode,
    qris_payload: tx.qris_payload || null,
    qris_image_url: effectiveQrisImageUrl,
    gateway_checkout_url: tx.gateway_redirect_url || null,
    partner_pending_setup: partnerCfg.qris_mode === 'pending_setup' && !tx.qris_payload && !effectiveQrisImageUrl,
    bank_name: partnerCfg.bankName || null,
    bank_account_no: partnerCfg.bankAccountNo || null,
    bank_account_name: partnerCfg.bankAccountName || sellerRow?.seller_name || null,
    payment_note: partnerCfg.paymentNote || 'Selesaikan pembayaran QRIS sesuai nominal sebelum batas waktu berakhir.',
    seller_name: sellerRow?.seller_name || 'Mitra Asakisah.id',
    seller_domain: sellerRow?.seller_domain || '',
    seller_whatsapp: sellerRow?.whatsapp_number || '',
    seller_logo_url: sellerRow?.logo_url || ''
  };
}

app.post('/api/public/storefront/:identifier/checkout', requireAuth, async (req, res, next) => {
  try {
    const seller = await resolveActiveSeller(req, req.params.identifier);
    if (!seller) return res.status(404).json({ message: 'Etalase seller tidak ditemukan.' });

    const templateId = Number(req.body?.templateId);
    const packageTier = req.body?.packageTier === 'self_edit' ? 'self_edit' : 'managed';
    const coupleNames = String(req.body?.coupleNames || '').trim().slice(0, 180);
    const buyerName = String(req.body?.buyerName || req.admin.display_name || '').trim().slice(0, 160);
    const buyerPhone = normalizePhoneDigits(req.body?.buyerPhone);
    const rawDate = String(req.body?.eventDate || '').trim();
    const eventDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
    const hidePhotos = Boolean(req.body?.hidePhotos);
    const rawNotes = String(req.body?.notes || '').trim().slice(0, 920);
    const notes = hidePhotos
      ? [rawNotes, "Mode Syar'i: Sembunyikan Foto Mempelai & Galeri"].filter(Boolean).join(' · ').slice(0, 1000)
      : rawNotes;
    const allowedMethods = new Set(['qris', 'va_bca', 'va_mandiri', 'va_bri', 'va_bni', 'ewallet']);
    const paymentMethod = allowedMethods.has(req.body?.paymentMethod) ? req.body.paymentMethod : 'qris';

    if (!Number.isInteger(templateId) || !coupleNames || !buyerName || !buyerPhone) {
      return res.status(400).json({ message: 'Lengkapi nama pemesan, nama mempelai/acara, nomor WhatsApp, dan template.' });
    }

    const tplRes = await pool.query(`
      SELECT t.id, t.slug, COALESCE(NULLIF(cat.custom_name, ''), t.name) AS name,
        COALESCE(cat.selling_price, t.base_price)::float AS selling_price,
        cat.self_edit_price::float AS custom_self_edit_price
      FROM invitation_templates t
      LEFT JOIN seller_template_catalog cat ON cat.template_id = t.id AND cat.seller_id = $1
      WHERE t.id = $2 AND t.status = 'published' AND COALESCE(cat.is_enabled, TRUE) = TRUE
    `, [seller.admin_id, templateId]);
    const tpl = tplRes.rows[0];
    if (!tpl) return res.status(404).json({ message: 'Template tidak tersedia di etalase ini.' });

    const baseAmount = Number(tpl.selling_price || 0);
    const computedSelfEdit = tpl.custom_self_edit_price !== null && tpl.custom_self_edit_price !== undefined
      ? Number(tpl.custom_self_edit_price)
      : Math.max(0, baseAmount + Number(seller.self_edit_price_delta ?? 50000));
    const tierAdjustment = packageTier === 'self_edit' ? (computedSelfEdit - baseAmount) : 0;
    const subtotal = Math.max(0, baseAmount + tierAdjustment);
    const partnerCfg = resolvePartnerQrisConfig(seller);
    const isPartnerLiveGateway = partnerCfg.qris_mode === 'partner_gateway' && isConfiguredEndpoint(partnerCfg.createEndpoint);
    const uniqueCode = isPartnerLiveGateway ? 0 : (111 + crypto.randomInt(788));
    const totalAmount = subtotal + uniqueCode;
    const orderRef = `PAY-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const qrisCharge = await createPartnerQrisCharge(seller, {
      orderRef,
      amount: totalAmount,
      currency: 'IDR',
      description: `${tpl.name} (${packageTier === 'self_edit' ? 'Self-Edit' : 'Terima Beres'}) — ${coupleNames}`,
      customerName: buyerName,
      customerEmail: req.admin.email,
      customerPhone: buyerPhone
    });

    const { rows } = await pool.query(`
      INSERT INTO payment_transactions (
        order_ref, seller_id, client_admin_id, template_id, package_tier, couple_names,
        buyer_name, buyer_phone, event_date, notes, base_amount, tier_adjustment,
        unique_code, total_amount, payment_method, gateway_provider,
        gateway_reference, gateway_redirect_url, qris_payload, qris_image_url,
        gateway_raw_response, expires_at
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21::jsonb,$22)
      RETURNING *
    `, [
      orderRef, seller.admin_id, req.admin.id, tpl.id, packageTier, coupleNames,
      buyerName, buyerPhone, eventDate, notes, baseAmount, tierAdjustment,
      uniqueCode, totalAmount, paymentMethod, qrisCharge.provider,
      qrisCharge.gatewayReference, qrisCharge.checkoutUrl, qrisCharge.qrisPayload, qrisCharge.qrisImageUrl,
      JSON.stringify({ ...(qrisCharge.rawResponse || {}), order_options: { hide_photos: hidePhotos } }), qrisCharge.expiresAt
    ]);

    await writeAuditLog(req.admin.id, 'checkout_transaction_created', { orderRef, sellerId: seller.seller_id, packageTier, totalAmount });
    const txOut = {
      ...rows[0],
      gateway_raw_response: undefined,
      template_name: tpl.name,
      template_slug: tpl.slug,
      payment_instructions: buildPrivateClientPaymentInstructions(rows[0], seller)
    };
    res.status(201).json({
      transaction: txOut,
      paymentPageUrl: `payment.html?type=client_order&ref=${encodeURIComponent(orderRef)}`
    });
  } catch (error) { next(error); }
});

app.get('/api/public/checkout/:orderRef', requireAuth, async (req, res, next) => {
  try {
    const orderRef = String(req.params.orderRef || '').trim().toUpperCase();
    const { rows } = await pool.query(`
      SELECT pt.*, t.name AS template_name, t.slug AS template_slug,
        w.public_slug, COALESCE(w.allow_client_edit, FALSE) AS allow_client_edit,
        s.seller_id AS seller_code, s.seller_name, s.seller_domain, s.whatsapp_number, s.logo_url,
        COALESCE(s.payment_config, '{}'::jsonb) AS seller_payment_config
      FROM payment_transactions pt
      JOIN invitation_templates t ON t.id = pt.template_id
      LEFT JOIN sellers s ON s.admin_id = pt.seller_id
      LEFT JOIN client_template_workspaces w ON w.client_id = pt.created_client_id
      WHERE pt.order_ref = $1 AND pt.client_admin_id = $2
    `, [orderRef, req.admin.id]);
    const row = rows[0];
    if (!row) return res.status(404).json({ message: 'Transaksi tidak ditemukan.' });

    const sellerForGateway = {
      seller_id: row.seller_code,
      seller_name: row.seller_name,
      seller_domain: row.seller_domain,
      whatsapp_number: row.whatsapp_number,
      logo_url: row.logo_url,
      payment_config: row.seller_payment_config
    };

    // Optional live gateway status poll for partner QRIS when pending
    if (row.status === 'pending' && row.gateway_reference) {
      const liveStatus = await checkPartnerQrisStatus(sellerForGateway, row.gateway_reference);
      if (liveStatus?.status === 'paid' && (!liveStatus.paidAmount || liveStatus.paidAmount + 1 >= Number(row.total_amount))) {
        const connection = await pool.connect();
        try {
          await connection.query('BEGIN');
          const locked = await connection.query('SELECT * FROM payment_transactions WHERE id = $1 FOR UPDATE', [row.id]);
          if (locked.rows[0] && locked.rows[0].status !== 'paid') {
            const fulfilled = await fulfillPaidTransaction(connection, locked.rows[0]);
            row.status = 'paid';
            row.paid_at = new Date().toISOString();
            row.created_client_id = fulfilled.client_id;
            row.public_slug = fulfilled.public_slug;
            row.allow_client_edit = fulfilled.allow_client_edit;
          }
          await connection.query('COMMIT');
        } catch {
          await connection.query('ROLLBACK').catch(() => {});
        } finally {
          connection.release();
        }
      }
    }

    const { seller_payment_config: _hiddenCfg, gateway_raw_response: _hiddenRaw, ...safeRow } = row;
    res.json({
      transaction: {
        ...safeRow,
        payment_instructions: buildPrivateClientPaymentInstructions(row, sellerForGateway)
      }
    });
  } catch (error) { next(error); }
});

app.get('/api/public/checkout/:orderRef/qris-image', requireAuth, async (req, res, next) => {
  try {
    const orderRef = String(req.params.orderRef || '').trim().toUpperCase();
    const { rows } = await pool.query(`
      SELECT pt.client_admin_id, pt.seller_id, a.mime_type, a.file_data
      FROM payment_transactions pt
      JOIN sellers s ON s.admin_id = pt.seller_id
      JOIN seller_media_assets a ON a.seller_row_id = s.id AND a.asset_kind = 'qris_manual'
      WHERE pt.order_ref = $1
      LIMIT 1
    `, [orderRef]);
    const row = rows[0];
    if (!row) return res.status(404).json({ message: 'Gambar QRIS manual tidak ditemukan.' });
    const allowed = row.client_admin_id === req.admin.id
      || row.seller_id === req.admin.id
      || req.admin.permissions?.includes('sellers.view');
    if (!allowed) return res.status(403).json({ message: 'Anda tidak memiliki akses ke QRIS transaksi ini.' });
    res.setHeader('Content-Type', row.mime_type);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    return res.send(row.file_data);
  } catch (error) { next(error); }
});

app.post('/api/public/checkout/:orderRef/proof', requireAuth, async (req, res, next) => {
  try {
    const orderRef = String(req.params.orderRef || '').trim().toUpperCase();
    const fileName = String(req.body?.fileName || 'bukti-transfer.jpg').trim().replace(/[\r\n\\/]/g, '_').slice(0, 255);
    const proofBase64 = String(req.body?.proofBase64 || '').trim();
    const match = proofBase64.match(/^data:image\/(jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match || proofBase64.length > 3_200_000) {
      return res.status(400).json({ message: 'Format bukti transfer harus gambar JPG, PNG, WebP, atau GIF maksimal 2 MB.' });
    }
    const decoded = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    const detectedMime = detectImageMagicMime(decoded);
    if (!detectedMime || decoded.length > 2 * 1024 * 1024) {
      return res.status(400).json({ message: 'File bukti transfer tidak valid atau bukan gambar asli (maks. 2 MB).' });
    }
    const normalizedProof = `data:${detectedMime};base64,${decoded.toString('base64')}`;

    const { rows } = await pool.query(`
      UPDATE payment_transactions
      SET payment_proof_base64 = $1, payment_proof_name = $2,
          status = CASE WHEN status = 'pending' THEN 'awaiting_verification' ELSE status END,
          updated_at = NOW()
      WHERE order_ref = $3 AND client_admin_id = $4 AND status IN ('pending', 'awaiting_verification')
      RETURNING id, order_ref, status, payment_proof_name
    `, [normalizedProof, fileName, orderRef, req.admin.id]);
    if (!rows[0]) return res.status(404).json({ message: 'Transaksi tidak ditemukan atau sudah diproses.' });
    res.json({ transaction: rows[0], message: 'Bukti transfer diterima! Seller akan segera memverifikasi pembayaran Anda.' });
  } catch (error) { next(error); }
});

app.post('/api/public/checkout/:orderRef/simulate-paid', requireAuth, async (req, res, next) => {
  // SECURITY: Strictly disabled by default & NEVER allowed in production.
  if (!config.enablePaymentSimulation) {
    return res.status(403).json({ message: 'Simulasi pembayaran dinonaktifkan demi keamanan. Selesaikan pembayaran QRIS yang sah.' });
  }
  const connection = await pool.connect();
  try {
    const orderRef = String(req.params.orderRef || '').trim().toUpperCase();
    await connection.query('BEGIN');
    const txRes = await connection.query(
      'SELECT * FROM payment_transactions WHERE order_ref = $1 AND client_admin_id = $2 FOR UPDATE',
      [orderRef, req.admin.id]
    );
    const tx = txRes.rows[0];
    if (!tx) { await connection.query('ROLLBACK'); return res.status(404).json({ message: 'Transaksi tidak ditemukan.' }); }
    if (['cancelled', 'expired'].includes(tx.status)) {
      await connection.query('ROLLBACK');
      return res.status(400).json({ message: 'Transaksi sudah dibatalkan atau kedaluwarsa.' });
    }
    const fulfilled = await fulfillPaidTransaction(connection, tx);
    await connection.query('COMMIT');
    await writeAuditLog(req.admin.id, 'checkout_payment_simulated_paid', { orderRef, clientId: fulfilled.client_id });
    res.json({ message: 'Pembayaran berhasil dikonfirmasi! Undangan Anda langsung aktif.', fulfillment: fulfilled });
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    connection.release();
  }
});

// =============================================================================
// SELLER SUBSCRIPTION PAYMENT BY QRIS (SELLER -> ASAKISAH.ID)
// =============================================================================
async function fulfillSellerSubscriptionPayment(connection, subPaymentRow, gatewayRef = null) {
  if (subPaymentRow.status === 'paid') {
    const existingSeller = await connection.query(
      'SELECT id, seller_id, seller_name, partner_type, expiry_date, status, billing_cycle FROM sellers WHERE id = $1',
      [subPaymentRow.seller_row_id]
    );
    return { payment: subPaymentRow, seller: existingSeller.rows[0] || null, commission: null };
  }

  const sellerLockRes = await connection.query(
    'SELECT * FROM sellers WHERE id = $1 FOR UPDATE',
    [subPaymentRow.seller_row_id]
  );
  const sellerBefore = sellerLockRes.rows[0];
  if (!sellerBefore) throw new Error('Seller tidak ditemukan saat aktivasi langganan.');

  const plan = SELLER_SUBSCRIPTION_PLANS[subPaymentRow.plan_code] || SELLER_SUBSCRIPTION_PLANS.monthly;
  const isYearly = plan.billingCycle === 'yearly' || subPaymentRow.plan_code === 'yearly' || subPaymentRow.plan_code === 'wo_yearly';
  const intervalSql = isYearly ? "INTERVAL '1 year'" : "INTERVAL '1 month'";
  const renewalCycle = isYearly ? 'yearly' : 'monthly';
  // Restore normal (non-discounted) plan price as the recurring renewal billing_amount
  const renewalAmount = Number(subPaymentRow.original_amount || plan.amount || subPaymentRow.amount);

  const sellerUpdate = await connection.query(`
    UPDATE sellers
    SET expiry_date = (GREATEST(COALESCE(expiry_date, CURRENT_DATE), CURRENT_DATE) + ${intervalSql})::date,
        billing_cycle = $1,
        billing_amount = $2,
        status = 'active',
        access_override = FALSE,
        access_reactivated_at = NOW(),
        referral_reward_settled = TRUE,
        referral_settled_at = COALESCE(referral_settled_at, NOW()),
        updated_at = NOW()
    WHERE id = $3
    RETURNING id, seller_id, seller_name, seller_domain, partner_type, expiry_date, status, billing_cycle, billing_amount, referral_reward_settled
  `, [renewalCycle, renewalAmount, subPaymentRow.seller_row_id]);

  if (subPaymentRow.seller_invoice_id) {
    await connection.query(
      "UPDATE seller_invoices SET status = 'paid', paid_at = NOW() WHERE id = $1 AND status <> 'paid'",
      [subPaymentRow.seller_invoice_id]
    );
  }

  const paidPayment = await connection.query(`
    UPDATE seller_subscription_payments
    SET status = 'paid',
        paid_at = NOW(),
        gateway_reference = COALESCE($1, gateway_reference),
        updated_at = NOW()
    WHERE id = $2
    RETURNING *
  `, [gatewayRef || null, subPaymentRow.id]);

  // ONE-TIME affiliate commission (30% of net paid after Rp 100,000 discount) ONLY for brand-new leads!
  // Protected by both sellerBefore.referral_reward_settled === false AND UNIQUE(referred_seller_row_id).
  let creditedCommission = null;
  const affiliateId = subPaymentRow.referral_affiliate_id || sellerBefore.referred_by_affiliate_id;
  if (!sellerBefore.referral_reward_settled && affiliateId) {
    const affRes = await connection.query(
      'SELECT * FROM affiliates WHERE id = $1 FOR UPDATE',
      [affiliateId]
    );
    const aff = affRes.rows[0];
    if (aff && aff.status === 'active' && Number(aff.admin_id) !== Number(sellerBefore.admin_id)) {
      const netPaidAmount = Number(subPaymentRow.amount || 0);
      const originalAmount = Number(subPaymentRow.original_amount || netPaidAmount);
      const discountAmount = Number(subPaymentRow.discount_amount || 0);
      const rate = Number(aff.commission_rate || AFFILIATE_COMMISSION_RATE);
      const commissionAmount = Math.round(netPaidAmount * rate);
      if (commissionAmount > 0) {
        const commInsert = await connection.query(`
          INSERT INTO affiliate_commissions (
            affiliate_id, referred_seller_row_id, subscription_payment_id,
            referral_code_used, partner_type, plan_code,
            original_amount, discount_amount, net_paid_amount,
            commission_rate, commission_amount, status
          )
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'credited')
          ON CONFLICT (referred_seller_row_id) DO NOTHING
          RETURNING *
        `, [
          aff.id,
          sellerBefore.id,
          subPaymentRow.id,
          subPaymentRow.referral_code_used || sellerBefore.referred_code_used || aff.affiliate_code,
          sellerBefore.partner_type || 'reseller',
          subPaymentRow.plan_code,
          originalAmount,
          discountAmount,
          netPaidAmount,
          rate,
          commissionAmount
        ]);
        if (commInsert.rows[0]) {
          creditedCommission = commInsert.rows[0];
          await connection.query(`
            UPDATE affiliates
            SET available_balance = available_balance + $1,
                total_earned = total_earned + $1,
                updated_at = NOW()
            WHERE id = $2
          `, [commissionAmount, aff.id]);
        }
      }
    }
  }

  return { payment: paidPayment.rows[0], seller: sellerUpdate.rows[0] || null, commission: creditedCommission };
}

function getPlansForPartnerType(partnerType) {
  const type = partnerType === 'mitra_wo' ? 'mitra_wo' : 'reseller';
  return Object.values(SELLER_SUBSCRIPTION_PLANS).filter((p) => p.partnerType === type);
}

// Accessible even when seller is expired/locked so sellers can always pay QRIS renewal!
app.get('/api/seller/subscription', requireAuth, async (req, res, next) => {
  try {
    const sellerRes = await pool.query(`
      SELECT s.id, s.admin_id, s.seller_id, s.seller_name, s.seller_email, s.seller_domain,
        COALESCE(s.partner_type, 'reseller') AS partner_type,
        s.referred_by_affiliate_id, s.referred_code_used, s.referral_reward_settled,
        a.full_name AS referred_affiliate_name,
        COALESCE(a.referral_discount_amount, $2)::float AS affiliate_discount_amount,
        s.expiry_date, s.billing_amount::float AS billing_amount, s.billing_cycle, s.billing_currency, s.status,
        (s.expiry_date - CURRENT_DATE)::int AS days_remaining,
        EXISTS(
          SELECT 1 FROM seller_subscription_payments p
          WHERE p.seller_row_id = s.id AND p.status = 'paid'
        ) AS has_paid_subscription
      FROM sellers s
      LEFT JOIN affiliates a ON a.id = s.referred_by_affiliate_id
      WHERE s.admin_id = $1
    `, [req.admin.id, REFERRAL_DISCOUNT_IDR]);
    const seller = sellerRes.rows[0];
    if (!seller) return res.status(404).json({ message: 'Profil langganan seller tidak ditemukan.' });

    const [paymentsRes, openInvoicesRes] = await Promise.all([
      pool.query(`
        SELECT id, payment_ref, plan_code,
          COALESCE(original_amount, amount)::float AS original_amount,
          COALESCE(discount_amount, 0)::float AS discount_amount,
          amount::float AS amount, currency, payment_method,
          gateway_provider, referral_code_used, status, expires_at, paid_at, created_at
        FROM seller_subscription_payments
        WHERE seller_row_id = $1
        ORDER BY created_at DESC
        LIMIT 20
      `, [seller.id]),
      pool.query(`
        SELECT id, invoice_number, amount::float AS amount, currency, billing_cycle, due_date, status
        FROM seller_invoices
        WHERE seller_row_id = $1 AND status IN ('draft', 'sent', 'overdue')
        ORDER BY issued_at DESC
        LIMIT 5
      `, [seller.id])
    ]);

    const hasPaidBefore = Boolean(seller.referral_reward_settled || seller.has_paid_subscription);
    const eligibleForFirstPaymentDiscount = !hasPaidBefore;
    const activeDiscountAmount = eligibleForFirstPaymentDiscount && seller.referred_by_affiliate_id
      ? Number(seller.affiliate_discount_amount || REFERRAL_DISCOUNT_IDR)
      : 0;

    res.json({
      seller,
      plans: getPlansForPartnerType(seller.partner_type),
      referral_eligibility: {
        eligible_for_first_payment_discount: eligibleForFirstPaymentDiscount,
        has_paid_before: hasPaidBefore,
        referred_code_used: seller.referred_code_used || null,
        affiliate_name: seller.referred_affiliate_name || null,
        discount_amount: activeDiscountAmount,
        potential_discount_amount: eligibleForFirstPaymentDiscount ? REFERRAL_DISCOUNT_IDR : 0
      },
      qris_gateway_configured: isConfiguredEndpoint(config.qris.createEndpoint) || Boolean(config.qris.staticPayload),
      open_invoices: openInvoicesRes.rows,
      payments: paymentsRes.rows
    });
  } catch (error) { next(error); }
});

app.post('/api/seller/subscription/checkout-qris', requireAuth, async (req, res, next) => {
  try {
    const sellerRes = await pool.query(`
      SELECT s.*,
        EXISTS(
          SELECT 1 FROM seller_subscription_payments p
          WHERE p.seller_row_id = s.id AND p.status = 'paid'
        ) AS has_paid_subscription
      FROM sellers s
      WHERE s.admin_id = $1
    `, [req.admin.id]);
    const seller = sellerRes.rows[0];
    if (!seller) return res.status(404).json({ message: 'Akun seller tidak ditemukan.' });
    if (seller.status === 'suspended') {
      return res.status(403).json({ message: 'Akun seller sedang ditangguhkan oleh administrator. Hubungi tim Asakisah.id.' });
    }

    const partnerType = seller.partner_type === 'mitra_wo' ? 'mitra_wo' : 'reseller';
    const allowedPlans = getPlansForPartnerType(partnerType);
    const rawPlan = String(req.body?.planCode || (partnerType === 'mitra_wo' ? 'wo_yearly' : (seller.billing_cycle || 'monthly'))).trim().toLowerCase();
    const matchedPlan = allowedPlans.find((p) => p.code === rawPlan) || allowedPlans[0];
    const invoiceId = req.body?.sellerInvoiceId ? Number(req.body.sellerInvoiceId) : null;

    let linkedInvoice = null;
    if (invoiceId !== null) {
      if (!Number.isInteger(invoiceId)) return res.status(400).json({ message: 'ID invoice tidak valid.' });
      const invRes = await pool.query(
        "SELECT * FROM seller_invoices WHERE id = $1 AND seller_row_id = $2 AND status IN ('draft', 'sent', 'overdue')",
        [invoiceId, seller.id]
      );
      linkedInvoice = invRes.rows[0] || null;
      if (!linkedInvoice) return res.status(404).json({ message: 'Invoice langganan tidak ditemukan atau sudah lunas.' });
    }

    const planCode = linkedInvoice
      ? (partnerType === 'mitra_wo' ? 'wo_yearly' : (linkedInvoice.billing_cycle === 'yearly' ? 'yearly' : 'monthly'))
      : matchedPlan.code;
    const planObj = SELLER_SUBSCRIPTION_PLANS[planCode] || matchedPlan;
    const originalAmount = linkedInvoice ? Number(linkedInvoice.amount) : Number(planObj.amount);

    // One-time referral discount Rp 100.000 ONLY on the seller's FIRST paid subscription (new lead)
    const hasPaidBefore = Boolean(seller.referral_reward_settled || seller.has_paid_subscription);
    const inputReferralCode = normalizeReferralCode(req.body?.referralCode);
    let activeAffiliate = null;

    if (!hasPaidBefore) {
      if (seller.referred_by_affiliate_id) {
        const affRes = await pool.query(
          "SELECT id, admin_id, affiliate_code, full_name, commission_rate::float AS commission_rate, referral_discount_amount::float AS referral_discount_amount FROM affiliates WHERE id = $1 AND status = 'active'",
          [seller.referred_by_affiliate_id]
        );
        if (affRes.rows[0] && Number(affRes.rows[0].admin_id) !== Number(seller.admin_id)) {
          activeAffiliate = affRes.rows[0];
        }
      } else if (inputReferralCode) {
        activeAffiliate = await findActiveAffiliateByCode(pool, inputReferralCode, {
          excludeEmail: seller.seller_email,
          excludeAdminId: seller.admin_id
        });
        if (!activeAffiliate) {
          return res.status(400).json({ message: `Kode referal "${inputReferralCode}" tidak ditemukan atau tidak aktif.` });
        }
        // Save referral attribution onto this brand-new seller account
        await pool.query(
          'UPDATE sellers SET referred_by_affiliate_id = $1, referred_code_used = $2, updated_at = NOW() WHERE id = $3 AND referred_by_affiliate_id IS NULL',
          [activeAffiliate.id, activeAffiliate.affiliate_code, seller.id]
        );
      }
    } else if (inputReferralCode) {
      return res.status(400).json({
        message: 'Kode referal hanya berlaku satu kali untuk pembayaran langganan pertama (leads baru).'
      });
    }

    const rawDiscount = activeAffiliate ? Number(activeAffiliate.referral_discount_amount || REFERRAL_DISCOUNT_IDR) : 0;
    const discountAmount = activeAffiliate && originalAmount > 1000
      ? Math.min(rawDiscount, Math.max(0, originalAmount - 1000))
      : 0;
    const amount = Math.max(1000, originalAmount - discountAmount);
    const paymentRef = `SUB-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const charge = await createPlatformQrisCharge({
      orderRef: paymentRef,
      amount,
      currency: 'IDR',
      description: linkedInvoice
        ? `Pembayaran Invoice ${linkedInvoice.invoice_number} (${seller.seller_name})`
        : `${planObj.description} — ${seller.seller_name}${discountAmount > 0 ? ` (Diskon Referal ${activeAffiliate.affiliate_code})` : ''}`,
      customerName: seller.seller_name,
      customerEmail: seller.seller_email,
      customerPhone: seller.whatsapp_number
    });

    const { rows } = await pool.query(`
      INSERT INTO seller_subscription_payments (
        payment_ref, seller_row_id, seller_admin_id, seller_invoice_id,
        plan_code, original_amount, discount_amount, amount, currency, payment_method, gateway_provider,
        gateway_reference, qris_payload, qris_image_url, gateway_checkout_url,
        gateway_raw_response, referral_affiliate_id, referral_code_used, status, expires_at
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'IDR','qris',$9,$10,$11,$12,$13,$14::jsonb,$15,$16,'pending',$17)
      RETURNING *
    `, [
      paymentRef, seller.id, req.admin.id, linkedInvoice?.id || null,
      planCode, originalAmount, discountAmount, amount, charge.provider, charge.gatewayReference,
      charge.qrisPayload, charge.qrisImageUrl, charge.checkoutUrl,
      JSON.stringify(charge.rawResponse || {}),
      activeAffiliate?.id || null,
      activeAffiliate?.affiliate_code || null,
      charge.expiresAt
    ]);

    await writeAuditLog(req.admin.id, 'seller_subscription_qris_created', {
      paymentRef,
      sellerId: seller.seller_id,
      partnerType,
      planCode,
      originalAmount,
      discountAmount,
      amount,
      referralCode: activeAffiliate?.affiliate_code || null,
      mode: charge.mode
    });

    const { gateway_raw_response: _hidden, ...safePayment } = rows[0];
    res.status(201).json({
      payment: {
        ...safePayment,
        plan_name: planObj.name,
        partner_type: partnerType,
        seller_name: seller.seller_name,
        seller_domain: seller.seller_domain,
        gateway_mode: charge.mode
      },
      paymentPageUrl: `payment.html?type=seller_subscription&ref=${encodeURIComponent(paymentRef)}`
    });
  } catch (error) { next(error); }
});

app.get('/api/seller/subscription/payments/:paymentRef', requireAuth, async (req, res, next) => {
  try {
    const paymentRef = String(req.params.paymentRef || '').trim().toUpperCase();
    const isMaster = req.admin.permissions?.includes('sellers.view');
    const { rows } = await pool.query(`
      SELECT p.*,
        COALESCE(p.original_amount, p.amount)::float AS original_amount,
        COALESCE(p.discount_amount, 0)::float AS discount_amount,
        p.amount::float AS amount,
        s.seller_id AS seller_code, s.seller_name, s.seller_domain,
        COALESCE(s.partner_type, 'reseller') AS partner_type,
        s.expiry_date AS current_expiry_date
      FROM seller_subscription_payments p
      JOIN sellers s ON s.id = p.seller_row_id
      WHERE p.payment_ref = $1 AND ($2::boolean OR p.seller_admin_id = $3)
    `, [paymentRef, Boolean(isMaster), req.admin.id]);
    const row = rows[0];
    if (!row) return res.status(404).json({ message: 'Transaksi langganan QRIS tidak ditemukan.' });

    // Auto-expire if past expires_at
    if (row.status === 'pending' && new Date(row.expires_at).getTime() < Date.now()) {
      await pool.query("UPDATE seller_subscription_payments SET status = 'expired', updated_at = NOW() WHERE id = $1 AND status = 'pending'", [row.id]);
      row.status = 'expired';
    }

    // Optional live gateway status poll while pending
    if (row.status === 'pending' && row.gateway_reference) {
      const liveStatus = await checkPlatformQrisStatus(row.gateway_reference);
      if (liveStatus?.status === 'paid' && (!liveStatus.paidAmount || liveStatus.paidAmount + 1 >= Number(row.amount))) {
        const connection = await pool.connect();
        try {
          await connection.query('BEGIN');
          const locked = await connection.query('SELECT * FROM seller_subscription_payments WHERE id = $1 FOR UPDATE', [row.id]);
          if (locked.rows[0] && locked.rows[0].status !== 'paid') {
            const done = await fulfillSellerSubscriptionPayment(connection, locked.rows[0], row.gateway_reference);
            row.status = 'paid';
            row.paid_at = done.payment.paid_at;
            if (done.seller?.expiry_date) row.current_expiry_date = done.seller.expiry_date;
          }
          await connection.query('COMMIT');
        } catch {
          await connection.query('ROLLBACK').catch(() => {});
        } finally {
          connection.release();
        }
      }
    }

    const { gateway_raw_response: _hidden, ...safeRow } = row;
    res.json({
      payment: {
        ...safeRow,
        plan_name: SELLER_SUBSCRIPTION_PLANS[row.plan_code]?.name || row.plan_code,
        qris_gateway_configured: isConfiguredEndpoint(config.qris.createEndpoint) || Boolean(config.qris.staticPayload)
      }
    });
  } catch (error) { next(error); }
});

app.get('/api/master/subscription-payments', requireAuth, requirePermission('sellers.view'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT p.id, p.payment_ref, p.plan_code,
        COALESCE(p.original_amount, p.amount)::float AS original_amount,
        COALESCE(p.discount_amount, 0)::float AS discount_amount,
        p.amount::float AS amount, p.currency,
        p.payment_method, p.gateway_provider, p.gateway_reference,
        p.referral_code_used, p.status,
        p.expires_at, p.paid_at, p.created_at,
        s.seller_id AS seller_code, s.seller_name, s.seller_domain,
        COALESCE(s.partner_type, 'reseller') AS partner_type,
        s.expiry_date
      FROM seller_subscription_payments p
      JOIN sellers s ON s.id = p.seller_row_id
      ORDER BY (p.status = 'pending') DESC, p.created_at DESC
      LIMIT 60
    `);
    res.json({
      payments: rows,
      qris_config_status: {
        provider: config.qris.provider,
        create_endpoint_configured: isConfiguredEndpoint(config.qris.createEndpoint),
        status_endpoint_configured: isConfiguredEndpoint(config.qris.statusEndpoint),
        webhook_secret_configured: Boolean(config.qris.webhookSecret),
        static_fallback_configured: Boolean(config.qris.staticPayload)
      }
    });
  } catch (error) { next(error); }
});

app.post('/api/master/subscription-payments/:id/confirm', requireAuth, requirePermission('seller_invoices.manage'), async (req, res, next) => {
  const connection = await pool.connect();
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'ID pembayaran tidak valid.' });
    await connection.query('BEGIN');
    const payRes = await connection.query('SELECT * FROM seller_subscription_payments WHERE id = $1 FOR UPDATE', [id]);
    const payment = payRes.rows[0];
    if (!payment) { await connection.query('ROLLBACK'); return res.status(404).json({ message: 'Transaksi langganan tidak ditemukan.' }); }
    if (payment.status === 'paid') { await connection.query('ROLLBACK'); return res.status(409).json({ message: 'Transaksi ini sudah berstatus lunas.' }); }
    const result = await fulfillSellerSubscriptionPayment(connection, payment, `MANUAL-${req.admin.id}`);
    await connection.query('COMMIT');
    await writeAuditLog(req.admin.id, 'master_confirmed_seller_qris_subscription', {
      paymentRef: payment.payment_ref,
      sellerRowId: payment.seller_row_id,
      planCode: payment.plan_code,
      amount: payment.amount,
      commissionCredited: result.commission ? Number(result.commission.commission_amount) : 0
    });
    const commNote = result.commission
      ? ` Komisi affiliator Rp ${Number(result.commission.commission_amount).toLocaleString('id-ID')} otomatis dikreditkan!`
      : '';
    res.json({
      message: `Pembayaran QRIS ${payment.payment_ref} dikonfirmasi lunas! Masa aktif partner diperpanjang.${commNote}`,
      payment: result.payment,
      seller: result.seller,
      commission: result.commission
    });
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    connection.release();
  }
});

// =============================================================================
// AFFILIATOR PORTAL & MASTER AFFILIATE / PAYOUT MANAGEMENT
// =============================================================================
app.get('/api/affiliate/overview', requireAuth, requirePermission('affiliate.portal.view'), async (req, res, next) => {
  try {
    let profile = await getAffiliateProfile(req.admin.id);
    if (!profile) {
      await createLinkedAffiliate(pool, req.admin.id, req.admin.display_name || req.admin.email, req.admin.email);
      profile = await getAffiliateProfile(req.admin.id);
    }

    const [clicksRes, leadsRes, commissionsRes, payoutsRes] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*)::int AS total_clicks,
          COUNT(DISTINCT visitor_hash)::int AS unique_clicks,
          COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS clicks_30d
        FROM affiliate_clicks
        WHERE affiliate_id = $1
      `, [profile.id]),
      pool.query(`
        SELECT s.id, s.seller_id, s.seller_name, COALESCE(s.partner_type, 'reseller') AS partner_type,
          s.status, s.registered_on, s.expiry_date, s.referral_reward_settled, s.created_at,
          ac.commission_amount::float AS commission_amount,
          ac.net_paid_amount::float AS net_paid_amount,
          ac.plan_code AS paid_plan_code,
          ac.created_at AS converted_at
        FROM sellers s
        LEFT JOIN affiliate_commissions ac ON ac.referred_seller_row_id = s.id
        WHERE s.referred_by_affiliate_id = $1
        ORDER BY s.created_at DESC
        LIMIT 100
      `, [profile.id]),
      pool.query(`
        SELECT ac.id, ac.referral_code_used, ac.partner_type, ac.plan_code,
          ac.original_amount::float AS original_amount,
          ac.discount_amount::float AS discount_amount,
          ac.net_paid_amount::float AS net_paid_amount,
          ac.commission_rate::float AS commission_rate,
          ac.commission_amount::float AS commission_amount,
          ac.status, ac.created_at,
          s.seller_name, s.seller_id AS seller_code
        FROM affiliate_commissions ac
        JOIN sellers s ON s.id = ac.referred_seller_row_id
        WHERE ac.affiliate_id = $1
        ORDER BY ac.created_at DESC
        LIMIT 100
      `, [profile.id]),
      pool.query(`
        SELECT id, payout_ref, amount::float AS amount, bank_name, bank_account_number, bank_account_name,
          status, affiliate_note, admin_note, transfer_reference, processed_at, created_at
        FROM affiliate_payouts
        WHERE affiliate_id = $1
        ORDER BY created_at DESC
        LIMIT 60
      `, [profile.id])
    ]);

    const clicks = clicksRes.rows[0] || { total_clicks: 0, unique_clicks: 0, clicks_30d: 0 };
    const leads = leadsRes.rows;
    const commissions = commissionsRes.rows;
    const payouts = payoutsRes.rows;
    const convertedLeads = leads.filter((l) => Boolean(l.commission_amount)).length;
    const pendingLeads = leads.length - convertedLeads;
    const pendingPayoutAmount = payouts
      .filter((p) => p.status === 'pending')
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const conversionRate = leads.length > 0 ? Number(((convertedLeads / leads.length) * 100).toFixed(1)) : 0;

    res.json({
      profile,
      rules: {
        discount_amount: Number(profile.referral_discount_amount || REFERRAL_DISCOUNT_IDR),
        commission_rate: Number(profile.commission_rate || AFFILIATE_COMMISSION_RATE),
        min_withdraw_amount: AFFILIATE_MIN_WITHDRAW_IDR,
        sample_commissions: [
          {
            label: 'Reseller Partner Tahunan',
            original_price: 1200000,
            discount: 100000,
            net_paid: 1100000,
            commission: Math.round(1100000 * Number(profile.commission_rate || AFFILIATE_COMMISSION_RATE))
          },
          {
            label: 'Mitra Wedding Organizer (Tahunan)',
            original_price: 1000000,
            discount: 100000,
            net_paid: 900000,
            commission: Math.round(900000 * Number(profile.commission_rate || AFFILIATE_COMMISSION_RATE))
          },
          {
            label: 'Reseller Starter Bulanan',
            original_price: 150000,
            discount: 100000,
            net_paid: 50000,
            commission: Math.round(50000 * Number(profile.commission_rate || AFFILIATE_COMMISSION_RATE))
          }
        ]
      },
      summary: {
        available_balance: Number(profile.available_balance || 0),
        total_earned: Number(profile.total_earned || 0),
        total_withdrawn: Number(profile.total_withdrawn || 0),
        pending_payout_amount: pendingPayoutAmount,
        total_clicks: Number(clicks.total_clicks || 0),
        unique_clicks: Number(clicks.unique_clicks || 0),
        clicks_30d: Number(clicks.clicks_30d || 0),
        total_leads: leads.length,
        pending_leads: pendingLeads,
        converted_leads: convertedLeads,
        conversion_rate: conversionRate
      },
      leads,
      commissions,
      payouts
    });
  } catch (error) { next(error); }
});

app.patch('/api/affiliate/profile', requireAuth, requirePermission('affiliate.portal.view'), async (req, res, next) => {
  try {
    const profile = await getAffiliateProfile(req.admin.id);
    if (!profile) return res.status(404).json({ message: 'Profil affiliator tidak ditemukan.' });

    const fullName = req.body?.fullName !== undefined ? String(req.body.fullName).trim().slice(0, 160) : profile.full_name;
    const whatsappNumber = req.body?.whatsappNumber !== undefined ? normalizePhoneDigits(req.body.whatsappNumber) : profile.whatsapp_number;
    const bankName = req.body?.bankName !== undefined ? String(req.body.bankName).trim().slice(0, 80) : profile.bank_name;
    const bankAccountNumber = req.body?.bankAccountNumber !== undefined ? String(req.body.bankAccountNumber).replace(/[^0-9A-Za-z-]/g, '').slice(0, 60) : profile.bank_account_number;
    const bankAccountName = req.body?.bankAccountName !== undefined ? String(req.body.bankAccountName).trim().slice(0, 160) : profile.bank_account_name;
    const requestedCode = req.body?.affiliateCode !== undefined ? normalizeReferralCode(req.body.affiliateCode) : profile.affiliate_code;

    if (!fullName) return res.status(400).json({ message: 'Nama lengkap tidak boleh kosong.' });
    if (!requestedCode || requestedCode.length < 4 || requestedCode.length > 20) {
      return res.status(400).json({ message: 'Kode referal harus 4–20 karakter huruf/angka/tanda hubung.' });
    }

    const { rows } = await pool.query(`
      UPDATE affiliates
      SET full_name = $1,
          whatsapp_number = $2,
          bank_name = $3,
          bank_account_number = $4,
          bank_account_name = $5,
          affiliate_code = $6,
          updated_at = NOW()
      WHERE id = $7
      RETURNING *
    `, [fullName, whatsappNumber || null, bankName || null, bankAccountNumber || null, bankAccountName || null, requestedCode, profile.id]);

    await pool.query('UPDATE admins SET display_name = $1 WHERE id = $2', [fullName, req.admin.id]);
    await writeAuditLog(req.admin.id, 'affiliate_profile_updated', { affiliateCode: requestedCode, bankName });
    res.json({
      message: 'Profil & rekening pencairan Affiliator berhasil disimpan.',
      profile: await getAffiliateProfile(req.admin.id) || rows[0]
    });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ message: 'Kode referal tersebut sudah dipakai affiliator lain. Pilih kode unik lainnya.' });
    }
    next(error);
  }
});

app.post('/api/affiliate/payouts', requireAuth, requirePermission('affiliate.portal.view'), async (req, res, next) => {
  const connection = await pool.connect();
  try {
    const amount = Math.floor(Number(req.body?.amount || 0));
    const affiliateNote = String(req.body?.note || '').trim().slice(0, 280);
    if (!Number.isFinite(amount) || amount < AFFILIATE_MIN_WITHDRAW_IDR) {
      return res.status(400).json({
        message: `Minimal pencairan komisi adalah Rp ${AFFILIATE_MIN_WITHDRAW_IDR.toLocaleString('id-ID')}.`
      });
    }

    await connection.query('BEGIN');
    const affRes = await connection.query('SELECT * FROM affiliates WHERE admin_id = $1 FOR UPDATE', [req.admin.id]);
    const aff = affRes.rows[0];
    if (!aff) { await connection.query('ROLLBACK'); return res.status(404).json({ message: 'Profil affiliator tidak ditemukan.' }); }
    if (aff.status !== 'active') {
      await connection.query('ROLLBACK');
      return res.status(403).json({ message: 'Akun affiliator sedang ditangguhkan. Hubungi administrator.' });
    }

    const bankName = String(req.body?.bankName || aff.bank_name || '').trim().slice(0, 80);
    const bankAccountNumber = String(req.body?.bankAccountNumber || aff.bank_account_number || '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 60);
    const bankAccountName = String(req.body?.bankAccountName || aff.bank_account_name || '').trim().slice(0, 160);
    if (!bankName || !bankAccountNumber || !bankAccountName) {
      await connection.query('ROLLBACK');
      return res.status(400).json({ message: 'Lengkapi Nama Bank/E-Wallet, Nomor Rekening, dan Nama Pemilik Rekening terlebih dahulu.' });
    }

    if (Number(aff.available_balance) < amount) {
      await connection.query('ROLLBACK');
      return res.status(400).json({
        message: `Saldo tersedia Anda (Rp ${Number(aff.available_balance).toLocaleString('id-ID')}) tidak mencukupi.`
      });
    }

    // Deduct immediately into pending escrow to guarantee zero double-withdrawal
    await connection.query(`
      UPDATE affiliates
      SET available_balance = available_balance - $1,
          bank_name = $2,
          bank_account_number = $3,
          bank_account_name = $4,
          updated_at = NOW()
      WHERE id = $5
    `, [amount, bankName, bankAccountNumber, bankAccountName, aff.id]);

    const payoutRef = `WD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const payoutRes = await connection.query(`
      INSERT INTO affiliate_payouts (
        payout_ref, affiliate_id, amount, bank_name, bank_account_number, bank_account_name,
        status, affiliate_note
      )
      VALUES ($1,$2,$3,$4,$5,$6,'pending',$7)
      RETURNING *
    `, [payoutRef, aff.id, amount, bankName, bankAccountNumber, bankAccountName, affiliateNote]);

    await connection.query('COMMIT');
    await writeAuditLog(req.admin.id, 'affiliate_payout_requested', { payoutRef, amount, bankName });
    res.status(201).json({
      message: `Pengajuan pencairan ${payoutRef} sebesar Rp ${amount.toLocaleString('id-ID')} berhasil dikirim! Menunggu verifikasi transfer Master Admin.`,
      payout: payoutRes.rows[0]
    });
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    connection.release();
  }
});

app.get('/api/master/affiliates', requireAuth, requirePermission('affiliates.view'), async (_req, res, next) => {
  try {
    const [affiliatesRes, payoutsRes, commissionsRes] = await Promise.all([
      pool.query(`
        SELECT a.id, a.admin_id, a.affiliate_code, a.full_name, a.email, a.whatsapp_number,
          a.bank_name, a.bank_account_number, a.bank_account_name,
          a.commission_rate::float AS commission_rate,
          a.referral_discount_amount::float AS referral_discount_amount,
          a.available_balance::float AS available_balance,
          a.total_earned::float AS total_earned,
          a.total_withdrawn::float AS total_withdrawn,
          a.status, a.notes, a.created_at,
          (SELECT COUNT(*)::int FROM affiliate_clicks c WHERE c.affiliate_id = a.id) AS total_clicks,
          (SELECT COUNT(*)::int FROM sellers s WHERE s.referred_by_affiliate_id = a.id) AS total_leads,
          (SELECT COUNT(*)::int FROM affiliate_commissions ac WHERE ac.affiliate_id = a.id AND ac.status = 'credited') AS converted_leads
        FROM affiliates a
        ORDER BY a.total_earned DESC, a.created_at DESC
      `),
      pool.query(`
        SELECT p.id, p.payout_ref, p.affiliate_id, p.amount::float AS amount,
          p.bank_name, p.bank_account_number, p.bank_account_name,
          p.status, p.affiliate_note, p.admin_note, p.transfer_reference,
          p.processed_at, p.created_at,
          a.full_name AS affiliate_name, a.affiliate_code, a.email AS affiliate_email, a.whatsapp_number AS affiliate_whatsapp
        FROM affiliate_payouts p
        JOIN affiliates a ON a.id = p.affiliate_id
        ORDER BY (p.status = 'pending') DESC, p.created_at DESC
        LIMIT 100
      `),
      pool.query(`
        SELECT ac.id, ac.referral_code_used, ac.partner_type, ac.plan_code,
          ac.original_amount::float AS original_amount,
          ac.discount_amount::float AS discount_amount,
          ac.net_paid_amount::float AS net_paid_amount,
          ac.commission_rate::float AS commission_rate,
          ac.commission_amount::float AS commission_amount,
          ac.status, ac.created_at,
          a.full_name AS affiliate_name, a.affiliate_code,
          s.seller_name, s.seller_id AS seller_code
        FROM affiliate_commissions ac
        JOIN affiliates a ON a.id = ac.affiliate_id
        JOIN sellers s ON s.id = ac.referred_seller_row_id
        ORDER BY ac.created_at DESC
        LIMIT 100
      `)
    ]);

    const affiliates = affiliatesRes.rows;
    const payouts = payoutsRes.rows;
    const summary = {
      total_affiliates: affiliates.length,
      active_affiliates: affiliates.filter((a) => a.status === 'active').length,
      total_leads: affiliates.reduce((s, a) => s + Number(a.total_leads || 0), 0),
      converted_leads: affiliates.reduce((s, a) => s + Number(a.converted_leads || 0), 0),
      total_commissions_earned: affiliates.reduce((s, a) => s + Number(a.total_earned || 0), 0),
      total_available_balance: affiliates.reduce((s, a) => s + Number(a.available_balance || 0), 0),
      total_withdrawn: affiliates.reduce((s, a) => s + Number(a.total_withdrawn || 0), 0),
      pending_payouts_count: payouts.filter((p) => p.status === 'pending').length,
      pending_payouts_amount: payouts.filter((p) => p.status === 'pending').reduce((s, p) => s + Number(p.amount || 0), 0)
    };

    res.json({ summary, affiliates, payouts, commissions: commissionsRes.rows });
  } catch (error) { next(error); }
});

app.patch('/api/master/affiliates/:id', requireAuth, requirePermission('affiliates.manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'ID affiliator tidak valid.' });
    const status = req.body?.status !== undefined ? String(req.body.status).trim() : null;
    const notes = req.body?.notes !== undefined ? String(req.body.notes).trim().slice(0, 500) : null;
    if (status !== null && !['active', 'suspended'].includes(status)) {
      return res.status(400).json({ message: 'Status affiliator harus active atau suspended.' });
    }
    const { rows } = await pool.query(`
      UPDATE affiliates
      SET status = COALESCE($1, status),
          notes = COALESCE($2, notes),
          updated_at = NOW()
      WHERE id = $3
      RETURNING *
    `, [status, notes, id]);
    if (!rows[0]) return res.status(404).json({ message: 'Affiliator tidak ditemukan.' });
    await writeAuditLog(req.admin.id, 'master_affiliate_updated', { affiliateId: id, status: rows[0].status });
    res.json({ affiliate: rows[0] });
  } catch (error) { next(error); }
});

app.post('/api/master/affiliate-payouts/:id/approve', requireAuth, requirePermission('affiliates.manage'), async (req, res, next) => {
  const connection = await pool.connect();
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'ID pencairan tidak valid.' });
    const transferReference = String(req.body?.transferReference || '').trim().slice(0, 120) || null;
    const adminNote = String(req.body?.adminNote || '').trim().slice(0, 280);

    await connection.query('BEGIN');
    const payRes = await connection.query('SELECT * FROM affiliate_payouts WHERE id = $1 FOR UPDATE', [id]);
    const payout = payRes.rows[0];
    if (!payout) { await connection.query('ROLLBACK'); return res.status(404).json({ message: 'Pengajuan pencairan tidak ditemukan.' }); }
    if (payout.status !== 'pending') {
      await connection.query('ROLLBACK');
      return res.status(409).json({ message: `Pengajuan ini sudah diproses (${payout.status}).` });
    }

    const updated = await connection.query(`
      UPDATE affiliate_payouts
      SET status = 'paid',
          transfer_reference = $1,
          admin_note = $2,
          processed_by = $3,
          processed_at = NOW(),
          updated_at = NOW()
      WHERE id = $4
      RETURNING *
    `, [transferReference, adminNote, req.admin.id, id]);

    await connection.query(`
      UPDATE affiliates
      SET total_withdrawn = total_withdrawn + $1,
          updated_at = NOW()
      WHERE id = $2
    `, [payout.amount, payout.affiliate_id]);

    await connection.query('COMMIT');
    await writeAuditLog(req.admin.id, 'master_affiliate_payout_approved', {
      payoutRef: payout.payout_ref, amount: Number(payout.amount), transferReference
    });
    res.json({
      message: `Pencairan ${payout.payout_ref} sebesar Rp ${Number(payout.amount).toLocaleString('id-ID')} ditandai SUDAH DITRANSFER.`,
      payout: updated.rows[0]
    });
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    connection.release();
  }
});

app.post('/api/master/affiliate-payouts/:id/reject', requireAuth, requirePermission('affiliates.manage'), async (req, res, next) => {
  const connection = await pool.connect();
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'ID pencairan tidak valid.' });
    const adminNote = String(req.body?.adminNote || 'Ditolak oleh administrator').trim().slice(0, 280);

    await connection.query('BEGIN');
    const payRes = await connection.query('SELECT * FROM affiliate_payouts WHERE id = $1 FOR UPDATE', [id]);
    const payout = payRes.rows[0];
    if (!payout) { await connection.query('ROLLBACK'); return res.status(404).json({ message: 'Pengajuan pencairan tidak ditemukan.' }); }
    if (payout.status !== 'pending') {
      await connection.query('ROLLBACK');
      return res.status(409).json({ message: `Pengajuan ini sudah diproses (${payout.status}).` });
    }

    const updated = await connection.query(`
      UPDATE affiliate_payouts
      SET status = 'rejected',
          admin_note = $1,
          processed_by = $2,
          processed_at = NOW(),
          updated_at = NOW()
      WHERE id = $3
      RETURNING *
    `, [adminNote, req.admin.id, id]);

    // Refund escrowed balance back to affiliate
    await connection.query(`
      UPDATE affiliates
      SET available_balance = available_balance + $1,
          updated_at = NOW()
      WHERE id = $2
    `, [payout.amount, payout.affiliate_id]);

    await connection.query('COMMIT');
    await writeAuditLog(req.admin.id, 'master_affiliate_payout_rejected', {
      payoutRef: payout.payout_ref, amount: Number(payout.amount), adminNote
    });
    res.json({
      message: `Pencairan ${payout.payout_ref} ditolak & saldo Rp ${Number(payout.amount).toLocaleString('id-ID')} dikembalikan ke affiliator.`,
      payout: updated.rows[0]
    });
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    connection.release();
  }
});

// =============================================================================
// QRIS WEBHOOKS (PLATFORM SUBSCRIPTIONS + PER-PARTNER CLIENT ORDERS)
// =============================================================================
app.post('/api/payments/webhook/qris', webhookRateLimit, async (req, res, next) => {
  const connection = await pool.connect();
  try {
    if (!config.qris.webhookSecret) {
      return res.status(503).json({ message: 'QRIS_WEBHOOK_SECRET belum dikonfigurasi di server.' });
    }
    const sigHeaderName = config.qris.webhookSignatureHeader || 'x-qris-signature';
    const signature = req.headers[sigHeaderName] || req.headers['x-callback-signature'] || req.headers['x-signature'];
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    if (!verifyQrisWebhookSignature(rawBody, signature, config.qris.webhookSecret)) {
      return res.status(403).json({ message: 'Invalid webhook signature.' });
    }

    const event = extractQrisWebhookEvent(req.body || {});
    if (!event.orderRef) return res.status(400).json({ message: 'Missing order reference.' });

    await connection.query('BEGIN');
    // 1. Seller subscription payment (SUB-...)
    if (event.orderRef.startsWith('SUB-')) {
      const subRes = await connection.query(
        'SELECT * FROM seller_subscription_payments WHERE payment_ref = $1 FOR UPDATE',
        [event.orderRef]
      );
      const subPay = subRes.rows[0];
      if (!subPay) { await connection.query('ROLLBACK'); return res.status(404).json({ message: 'Subscription payment not found.' }); }

      if (event.status === 'paid') {
        if (event.amount > 0 && event.amount + 1 < Number(subPay.amount)) {
          await connection.query('ROLLBACK');
          return res.status(400).json({ message: 'Paid amount is lower than expected subscription amount.' });
        }
        await fulfillSellerSubscriptionPayment(connection, subPay, event.gatewayReference || null);
      } else if (['expired', 'failed', 'cancelled'].includes(event.status) && subPay.status === 'pending') {
        await connection.query(
          'UPDATE seller_subscription_payments SET status = $1, updated_at = NOW() WHERE id = $2',
          [event.status, subPay.id]
        );
      }
      await connection.query('COMMIT');
      return res.json({ received: true, scope: 'seller_subscription', status: event.status });
    }

    // 2. Client-to-seller order payment (PAY-...) routed through platform webhook
    const txRes = await connection.query('SELECT * FROM payment_transactions WHERE order_ref = $1 FOR UPDATE', [event.orderRef]);
    const tx = txRes.rows[0];
    if (!tx) { await connection.query('ROLLBACK'); return res.status(404).json({ message: 'Order not found.' }); }
    if (event.status === 'paid') {
      if (event.amount > 0 && event.amount + 1 < Number(tx.total_amount)) {
        await connection.query('ROLLBACK');
        return res.status(400).json({ message: 'Paid amount is lower than expected order total.' });
      }
      await fulfillPaidTransaction(connection, tx);
    } else if (['expired', 'cancelled', 'failed'].includes(event.status) && tx.status === 'pending') {
      await connection.query(
        'UPDATE payment_transactions SET status = $1, updated_at = NOW() WHERE id = $2',
        [event.status === 'expired' ? 'expired' : 'cancelled', tx.id]
      );
    }
    await connection.query('COMMIT');
    return res.json({ received: true, scope: 'client_order', status: event.status });
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    connection.release();
  }
});

// Dedicated per-partner QRIS webhook for Client -> Seller payments (setup bareng mitra)
app.post('/api/payments/webhook/qris/partner/:sellerId', webhookRateLimit, async (req, res, next) => {
  const connection = await pool.connect();
  try {
    const sellerCode = String(req.params.sellerId || '').trim().toUpperCase();
    const sellerRes = await pool.query('SELECT id, admin_id, seller_id, payment_config FROM sellers WHERE UPPER(seller_id) = $1', [sellerCode]);
    const seller = sellerRes.rows[0];
    if (!seller) return res.status(404).json({ message: 'Mitra seller tidak ditemukan.' });

    const partnerCfg = resolvePartnerQrisConfig(seller);
    if (!partnerCfg.webhookSecret) {
      return res.status(503).json({ message: 'Webhook secret mitra belum dikonfigurasi.' });
    }
    const sigHeaderName = config.qris.webhookSignatureHeader || 'x-qris-signature';
    const signature = req.headers[sigHeaderName] || req.headers['x-callback-signature'] || req.headers['x-signature'];
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    if (!verifyQrisWebhookSignature(rawBody, signature, partnerCfg.webhookSecret)) {
      return res.status(403).json({ message: 'Invalid partner webhook signature.' });
    }

    const event = extractQrisWebhookEvent(req.body || {});
    if (!event.orderRef) return res.status(400).json({ message: 'Missing order reference.' });

    await connection.query('BEGIN');
    const txRes = await connection.query(
      'SELECT * FROM payment_transactions WHERE order_ref = $1 AND seller_id = $2 FOR UPDATE',
      [event.orderRef, seller.admin_id]
    );
    const tx = txRes.rows[0];
    if (!tx) { await connection.query('ROLLBACK'); return res.status(404).json({ message: 'Order mitra tidak ditemukan.' }); }

    if (event.status === 'paid') {
      if (event.amount > 0 && event.amount + 1 < Number(tx.total_amount)) {
        await connection.query('ROLLBACK');
        return res.status(400).json({ message: 'Paid amount is lower than expected order total.' });
      }
      await fulfillPaidTransaction(connection, tx);
    } else if (['expired', 'cancelled', 'failed'].includes(event.status) && tx.status === 'pending') {
      await connection.query(
        'UPDATE payment_transactions SET status = $1, updated_at = NOW() WHERE id = $2',
        [event.status === 'expired' ? 'expired' : 'cancelled', tx.id]
      );
    }
    await connection.query('COMMIT');
    return res.json({ received: true, partner: seller.seller_id, status: event.status });
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    connection.release();
  }
});

app.post('/api/payments/webhook/midtrans', webhookRateLimit, async (req, res, next) => {
  const connection = await pool.connect();
  try {
    if (!config.midtransServerKey) return res.status(503).json({ message: 'Midtrans belum dikonfigurasi.' });
    const orderId = String(req.body?.order_id || '');
    const statusCode = String(req.body?.status_code || '');
    const grossAmount = String(req.body?.gross_amount || '');
    const signatureKey = String(req.body?.signature_key || '');
    const expected = crypto.createHash('sha512').update(`${orderId}${statusCode}${grossAmount}${config.midtransServerKey}`).digest('hex');
    if (!constantTimeEqualHex(signatureKey, expected)) {
      return res.status(403).json({ message: 'Invalid signature.' });
    }
    const txStatus = String(req.body?.transaction_status || '');
    const fraudStatus = String(req.body?.fraud_status || 'accept');
    const isSettled = txStatus === 'settlement' || (txStatus === 'capture' && fraudStatus === 'accept');
    const numericGross = Number(grossAmount);

    await connection.query('BEGIN');
    if (orderId.startsWith('SUB-')) {
      const subRes = await connection.query('SELECT * FROM seller_subscription_payments WHERE payment_ref = $1 FOR UPDATE', [orderId]);
      const subPay = subRes.rows[0];
      if (!subPay) { await connection.query('ROLLBACK'); return res.status(404).json({ message: 'Subscription order not found.' }); }
      if (isSettled) {
        if (!Number.isFinite(numericGross) || Math.abs(numericGross - Number(subPay.amount)) > 1) {
          await connection.query('ROLLBACK');
          return res.status(400).json({ message: 'Gross amount mismatch.' });
        }
        await fulfillSellerSubscriptionPayment(connection, subPay, String(req.body?.transaction_id || orderId));
      } else if (['cancel', 'deny', 'expire'].includes(txStatus)) {
        await connection.query(
          'UPDATE seller_subscription_payments SET status = $1, updated_at = NOW() WHERE id = $2',
          [txStatus === 'expire' ? 'expired' : 'cancelled', subPay.id]
        );
      }
      await connection.query('COMMIT');
      return res.json({ received: true });
    }

    const txRes = await connection.query('SELECT * FROM payment_transactions WHERE order_ref = $1 FOR UPDATE', [orderId]);
    const tx = txRes.rows[0];
    if (!tx) { await connection.query('ROLLBACK'); return res.status(404).json({ message: 'Order not found.' }); }
    if (isSettled) {
      if (!Number.isFinite(numericGross) || Math.abs(numericGross - Number(tx.total_amount)) > 1) {
        await connection.query('ROLLBACK');
        return res.status(400).json({ message: 'Gross amount mismatch.' });
      }
      await fulfillPaidTransaction(connection, tx);
    } else if (['cancel', 'deny', 'expire'].includes(txStatus)) {
      await connection.query(
        "UPDATE payment_transactions SET status = $1, updated_at = NOW() WHERE id = $2",
        [txStatus === 'expire' ? 'expired' : 'cancelled', tx.id]
      );
    }
    await connection.query('COMMIT');
    res.json({ received: true });
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    connection.release();
  }
});

app.post('/api/public/storefront/:identifier/orders', publicWriteRateLimit, async (req, res, next) => {
  try {
    const identifier = String(req.params.identifier || '').trim().toLowerCase();
    const templateId = Number(req.body?.templateId);
    const buyerName = String(req.body?.buyerName || '').trim().slice(0, 160);
    const coupleNames = String(req.body?.coupleNames || '').trim().slice(0, 180);
    const buyerPhone = normalizePhoneDigits(req.body?.buyerPhone);
    const buyerEmail = String(req.body?.buyerEmail || '').trim().toLowerCase().slice(0, 255) || null;
    const rawDate = String(req.body?.eventDate || '').trim();
    const eventDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
    const notes = String(req.body?.notes || '').trim().slice(0, 1000);

    if (!identifier || !Number.isInteger(templateId) || !buyerName || !coupleNames || !buyerPhone) {
      return res.status(400).json({ message: 'Lengkapi nama pemesan, nama mempelai/acara, nomor WhatsApp, dan template pilihan.' });
    }

    const seller = await resolveActiveSeller(req, identifier);
    if (!seller || !seller.admin_id) {
      return res.status(404).json({ message: 'Etalase seller tidak ditemukan atau sedang nonaktif.' });
    }

    const tplRes = await pool.query(`
      SELECT t.id, COALESCE(NULLIF(cat.custom_name, ''), t.name) AS name,
        COALESCE(cat.selling_price, t.base_price)::float AS selling_price
      FROM invitation_templates t
      LEFT JOIN seller_template_catalog cat ON cat.template_id = t.id AND cat.seller_id = $1
      WHERE t.id = $2 AND t.status = 'published' AND COALESCE(cat.is_enabled, TRUE) = TRUE
    `, [seller.admin_id, templateId]);
    if (!tplRes.rows[0]) {
      return res.status(404).json({ message: 'Template yang dipilih tidak tersedia di etalase ini.' });
    }

    const { rows } = await pool.query(`
      INSERT INTO storefront_orders (
        seller_id, template_id, buyer_name, couple_names, buyer_phone,
        buyer_email, event_date, quoted_price, notes
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *
    `, [seller.admin_id, templateId, buyerName, coupleNames, buyerPhone, buyerEmail, eventDate, tplRes.rows[0].selling_price, notes]);

    const waText = [
      `Halo ${seller.seller_name}, saya baru saja mengirim pesanan undangan digital (#ORD-${rows[0].id}):`,
      `• Pemesan: ${buyerName}`,
      `• Nama Mempelai / Acara: ${coupleNames}`,
      `• Template: ${tplRes.rows[0].name}`,
      eventDate ? `• Tanggal Acara: ${eventDate}` : null,
      notes ? `• Catatan: ${notes}` : null
    ].filter(Boolean).join('\n');
    const waUrl = seller.whatsapp_number
      ? `https://wa.me/${seller.whatsapp_number}?text=${encodeURIComponent(waText)}`
      : null;

    res.status(201).json({
      order: { ...rows[0], template_name: tplRes.rows[0].name },
      waUrl,
      message: 'Pesanan berhasil dikirim ke seller!'
    });
  } catch (error) {
    next(error);
  }
});

// =============================================================================
// MASTER PLATFORM PUBLIC LANDING PAGE & B2B SELLER LEADS ACQUISITION CRM
// =============================================================================
app.get('/api/public/platform-landing', async (_req, res, next) => {
  try {
    await syncTemplatesFromDisk(FRONTEND_TEMPLATES_DIR);
    const [templatesRes, countsRes, reviewsRes] = await Promise.all([
      pool.query(`
        SELECT id, name, slug, category, description, primary_color, accent_color, base_price::float AS base_price, is_featured
        FROM invitation_templates
        WHERE status = 'published'
        ORDER BY is_featured DESC, created_at DESC, name ASC
        LIMIT 12
      `),
      pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM invitation_templates WHERE status = 'published') AS total_templates,
          (SELECT COUNT(*)::int FROM sellers WHERE status = 'active') AS active_sellers,
          (SELECT COUNT(*)::int FROM client_template_workspaces WHERE is_published = TRUE) AS published_invitations
      `),
      pool.query(`
        SELECT id, author_name, author_role, rating, comment, created_at
        FROM platform_reviews
        WHERE scope = 'platform' AND is_published = TRUE
        ORDER BY updated_at DESC, created_at DESC
        LIMIT 24
      `)
    ]);

    const platformReviews = reviewsRes.rows;
    const platformAvg = platformReviews.length
      ? Number((platformReviews.reduce((s, r) => s + Number(r.rating || 5), 0) / platformReviews.length).toFixed(1))
      : 5.0;

    const allTemplates = templatesRes.rows.map((t) => ({
      ...t,
      has_files: templateHasFiles(t.slug),
      thumbnail_url: getTemplateThumbnailUrl(FRONTEND_TEMPLATES_DIR, t.slug)
    }));
    // Prioritize templates with real raster cover thumbnails first for the showcase
    allTemplates.sort((a, b) => {
      const aJpg = a.thumbnail_url && /\.(jpe?g|webp|png)(\?.*)?$/i.test(a.thumbnail_url) ? 1 : 0;
      const bJpg = b.thumbnail_url && /\.(jpe?g|webp|png)(\?.*)?$/i.test(b.thumbnail_url) ? 1 : 0;
      return bJpg - aJpg;
    });

    res.json({
      stats: {
        total_templates: countsRes.rows[0]?.total_templates || allTemplates.length,
        active_sellers: Math.max(12, Number(countsRes.rows[0]?.active_sellers || 0)),
        published_invitations: Math.max(150, Number(countsRes.rows[0]?.published_invitations || 0))
      },
      plans: [
        { id: 'wo_yearly', partner_type: 'mitra_wo', name: 'Mitra Wedding Organizer', price: 1000000, cycle: 'tahun', badge: 'Khusus WO · Tanpa Landing Page', trial_days: 14 },
        { id: 'monthly', partner_type: 'reseller', name: 'Reseller Starter Bulanan', price: 150000, cycle: 'bulan', badge: 'Fleksibel · + Landing Page', trial_days: 14 },
        { id: 'yearly', partner_type: 'reseller', name: 'Reseller Partner Tahunan', price: 1200000, cycle: 'tahun', badge: 'Hemat 33% · Populer', trial_days: 14 },
        { id: 'affiliator', partner_type: 'affiliator', name: 'Affiliator Asakisah.id', price: 0, cycle: 'gratis', badge: 'Komisi 30% · Tanpa Modal', trial_days: 0 }
      ],
      affiliate_program: {
        referral_discount_idr: REFERRAL_DISCOUNT_IDR,
        commission_rate: AFFILIATE_COMMISSION_RATE,
        min_withdraw_idr: AFFILIATE_MIN_WITHDRAW_IDR
      },
      contact: {
        whatsapp: config.platformWhatsapp || ''
      },
      showcase: allTemplates.slice(0, 9),
      reviews: platformReviews,
      review_summary: {
        total: platformReviews.length,
        avg_rating: platformAvg
      }
    });
  } catch (error) {
    next(error);
  }
});

// =============================================================================
// REVIEWS: SELLER -> ORVIA LANDING PAGE & CLIENT -> SELLER STOREFRONT
// =============================================================================
app.get('/api/seller/platform-review', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const [reviewRes, sellerRes] = await Promise.all([
      pool.query("SELECT * FROM platform_reviews WHERE scope = 'platform' AND author_admin_id = $1", [req.admin.id]),
      pool.query('SELECT seller_name, seller_domain, office_address FROM sellers WHERE admin_id = $1', [req.admin.id])
    ]);
    res.json({ review: reviewRes.rows[0] || null, seller: sellerRes.rows[0] || null });
  } catch (error) { next(error); }
});

app.put('/api/seller/platform-review', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const rating = Number(req.body?.rating);
    const authorName = String(req.body?.authorName || req.admin.display_name || '').trim().slice(0, 160);
    const authorRole = String(req.body?.authorRole || '').trim().slice(0, 160);
    const comment = String(req.body?.comment || '').trim().slice(0, 1000);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 || !authorName || comment.length < 10) {
      return res.status(400).json({ message: 'Isi rating (1-5), nama tampilan, dan ulasan minimal 10 karakter.' });
    }
    const existing = await pool.query("SELECT id FROM platform_reviews WHERE scope = 'platform' AND author_admin_id = $1", [req.admin.id]);
    let saved;
    if (existing.rows[0]) {
      const updated = await pool.query(`
        UPDATE platform_reviews
        SET author_name = $1, author_role = $2, rating = $3, comment = $4, updated_at = NOW()
        WHERE id = $5
        RETURNING *
      `, [authorName, authorRole, rating, comment, existing.rows[0].id]);
      saved = updated.rows[0];
    } else {
      const inserted = await pool.query(`
        INSERT INTO platform_reviews (scope, seller_id, author_admin_id, author_name, author_role, rating, comment, is_published)
        VALUES ('platform', $1, $1, $2, $3, $4, $5, TRUE)
        RETURNING *
      `, [req.admin.id, authorName, authorRole, rating, comment]);
      saved = inserted.rows[0];
    }
    await writeAuditLog(req.admin.id, 'seller_platform_review_saved', { rating });
    res.json({ review: saved, message: 'Ulasan Anda tersimpan dan tampil di landing page Asakisah.id!' });
  } catch (error) { next(error); }
});

app.get('/api/seller/client-reviews', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT id, author_name, author_role, rating, comment, is_published, created_at, updated_at
      FROM platform_reviews
      WHERE scope = 'seller' AND seller_id = $1
      ORDER BY updated_at DESC, created_at DESC
      LIMIT 60
    `, [req.admin.id]);
    res.json({ reviews: rows });
  } catch (error) { next(error); }
});

app.patch('/api/seller/client-reviews/:id', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const isPublished = Boolean(req.body?.isPublished);
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'ID ulasan tidak valid.' });
    const { rows } = await pool.query(
      "UPDATE platform_reviews SET is_published = $1, updated_at = NOW() WHERE id = $2 AND scope = 'seller' AND seller_id = $3 RETURNING *",
      [isPublished, id, req.admin.id]
    );
    if (!rows[0]) return res.status(404).json({ message: 'Ulasan tidak ditemukan.' });
    res.json({ review: rows[0] });
  } catch (error) { next(error); }
});

app.get('/api/master/platform-reviews', requireAuth, requirePermission('sellers.view'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT id, author_name, author_role, rating, comment, is_published, created_at, updated_at
      FROM platform_reviews
      WHERE scope = 'platform'
      ORDER BY updated_at DESC, created_at DESC
      LIMIT 80
    `);
    res.json({ reviews: rows });
  } catch (error) { next(error); }
});

app.patch('/api/master/platform-reviews/:id', requireAuth, requirePermission('sellers.manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const isPublished = Boolean(req.body?.isPublished);
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'ID ulasan tidak valid.' });
    const { rows } = await pool.query(
      "UPDATE platform_reviews SET is_published = $1, updated_at = NOW() WHERE id = $2 AND scope = 'platform' RETURNING *",
      [isPublished, id]
    );
    if (!rows[0]) return res.status(404).json({ message: 'Ulasan tidak ditemukan.' });
    res.json({ review: rows[0] });
  } catch (error) { next(error); }
});

app.get('/api/client-portal/reviews', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const [sellersRes, reviewsRes] = await Promise.all([
      pool.query(`
        SELECT DISTINCT ON (c.seller_id) c.seller_id, c.id AS client_order_id, c.company_name,
          s.seller_name, s.seller_domain, t.name AS template_name
        FROM clients c
        JOIN sellers s ON s.admin_id = c.seller_id
        LEFT JOIN invitation_templates t ON t.id = c.template_id
        WHERE c.client_admin_id = $1
        ORDER BY c.seller_id, c.created_at DESC
      `, [req.admin.id]),
      pool.query(
        "SELECT * FROM platform_reviews WHERE scope = 'seller' AND author_admin_id = $1 ORDER BY updated_at DESC",
        [req.admin.id]
      )
    ]);
    res.json({ sellers: sellersRes.rows, reviews: reviewsRes.rows });
  } catch (error) { next(error); }
});

app.put('/api/client-portal/reviews', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const sellerId = Number(req.body?.sellerId);
    const rating = Number(req.body?.rating);
    const authorName = String(req.body?.authorName || req.admin.display_name || '').trim().slice(0, 160);
    const authorRole = String(req.body?.authorRole || '').trim().slice(0, 160);
    const comment = String(req.body?.comment || '').trim().slice(0, 1000);
    if (!Number.isInteger(sellerId) || !Number.isInteger(rating) || rating < 1 || rating > 5 || !authorName || comment.length < 10) {
      return res.status(400).json({ message: 'Pilih seller, rating (1-5), nama tampilan, dan ulasan minimal 10 karakter.' });
    }
    const orderRes = await pool.query(
      'SELECT id FROM clients WHERE client_admin_id = $1 AND seller_id = $2 ORDER BY created_at DESC LIMIT 1',
      [req.admin.id, sellerId]
    );
    if (!orderRes.rows[0]) {
      return res.status(403).json({ message: 'Anda hanya dapat memberi ulasan untuk seller tempat Anda memesan.' });
    }

    const existing = await pool.query(
      "SELECT id FROM platform_reviews WHERE scope = 'seller' AND author_admin_id = $1 AND seller_id = $2",
      [req.admin.id, sellerId]
    );
    let saved;
    if (existing.rows[0]) {
      const updated = await pool.query(`
        UPDATE platform_reviews
        SET author_name = $1, author_role = $2, rating = $3, comment = $4, updated_at = NOW()
        WHERE id = $5
        RETURNING *
      `, [authorName, authorRole, rating, comment, existing.rows[0].id]);
      saved = updated.rows[0];
    } else {
      const inserted = await pool.query(`
        INSERT INTO platform_reviews (scope, seller_id, author_admin_id, client_order_id, author_name, author_role, rating, comment, is_published)
        VALUES ('seller', $1, $2, $3, $4, $5, $6, $7, TRUE)
        RETURNING *
      `, [sellerId, req.admin.id, orderRes.rows[0].id, authorName, authorRole, rating, comment]);
      saved = inserted.rows[0];
    }
    await writeAuditLog(req.admin.id, 'client_seller_review_saved', { sellerId, rating });
    res.json({ review: saved, message: 'Terima kasih! Ulasan Anda sudah tampil di halaman etalase seller.' });
  } catch (error) { next(error); }
});

app.get('/api/public/catalog', async (req, res, next) => {
  try {
    await syncTemplatesFromDisk(FRONTEND_TEMPLATES_DIR);
    const page = Math.max(1, Number.parseInt(String(req.query?.page || '1'), 10) || 1);
    const limit = Math.max(1, Math.min(24, Number.parseInt(String(req.query?.limit || '9'), 10) || 9));
    const offset = (page - 1) * limit;
    const q = String(req.query?.q || '').trim();
    const rawEventType = String(req.query?.event_type || req.query?.type || '').trim();
    const eventType = rawEventType ? normalizeEventType(rawEventType, '') : '';
    const rawCategory = String(req.query?.category || '').trim();
    const category = rawCategory ? normalizeStyleCategory(rawCategory, '') : '';
    const sort = String(req.query?.sort || 'featured').trim();

    const orderMap = {
      featured: 'is_featured DESC, created_at DESC, name ASC',
      newest: 'created_at DESC, id DESC',
      price_asc: 'base_price ASC, name ASC',
      price_desc: 'base_price DESC, name ASC',
      name_asc: 'name ASC'
    };
    const orderSql = orderMap[sort] || orderMap.featured;

    const whereParts = ["status = 'published'"];
    const params = [];
    if (eventType) {
      params.push(eventType);
      whereParts.push(`event_type = $${params.length}`);
    }
    if (category) {
      params.push(category);
      whereParts.push(`category = $${params.length}`);
    }
    if (q) {
      params.push(`%${q}%`);
      whereParts.push(`(name ILIKE $${params.length} OR slug ILIKE $${params.length} OR category ILIKE $${params.length} OR event_type ILIKE $${params.length} OR description ILIKE $${params.length})`);
    }
    const whereSql = whereParts.join(' AND ');

    const catCountSql = eventType
      ? `SELECT category, COUNT(*)::int AS count FROM invitation_templates WHERE status = 'published' AND event_type = $1 GROUP BY category`
      : `SELECT category, COUNT(*)::int AS count FROM invitation_templates WHERE status = 'published' GROUP BY category`;

    const [countRes, listRes, eventTypesRes, catsRes] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS total FROM invitation_templates WHERE ${whereSql}`, params),
      pool.query(`
        SELECT id, template_key, name, slug, event_type, category, description, primary_color, accent_color,
          font_pair, base_price::float AS base_price, is_featured, created_at
        FROM invitation_templates
        WHERE ${whereSql}
        ORDER BY ${orderSql}
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}
      `, [...params, limit, offset]),
      pool.query(`
        SELECT event_type, COUNT(*)::int AS count
        FROM invitation_templates
        WHERE status = 'published'
        GROUP BY event_type
      `),
      pool.query(catCountSql, eventType ? [eventType] : [])
    ]);

    const eventMap = new Map(eventTypesRes.rows.map((r) => [r.event_type, Number(r.count || 0)]));
    const catMap = new Map(catsRes.rows.map((r) => [r.category, Number(r.count || 0)]));

    const total = countRes.rows[0]?.total || 0;
    res.json({
      templates: listRes.rows.map((t) => ({
        ...t,
        event_type: normalizeEventType(t.event_type, 'pernikahan'),
        category: normalizeStyleCategory(t.category, 'Classic'),
        has_files: templateHasFiles(t.slug),
        thumbnail_url: getTemplateThumbnailUrl(FRONTEND_TEMPLATES_DIR, t.slug)
      })),
      event_types: INVITATION_EVENT_TYPES.map((et) => ({
        event_type: et,
        label: INVITATION_EVENT_TYPE_LABELS[et],
        count: eventMap.get(et) || 0
      })),
      categories: INVITATION_STYLE_CATEGORIES.map((c) => ({
        category: c,
        count: catMap.get(c) || 0
      })),
      pagination: {
        page,
        limit,
        total,
        loaded: Math.min(offset + listRes.rows.length, total),
        hasMore: offset + listRes.rows.length < total
      }
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/public/seller-leads', publicWriteRateLimit, async (req, res, next) => {
  try {
    const fullName = String(req.body?.fullName || '').trim().slice(0, 160);
    const businessName = String(req.body?.businessName || '').trim().slice(0, 180);
    const whatsappNumber = normalizePhoneDigits(req.body?.whatsappNumber);
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 255) || null;
    const allowedPlans = new Set(['trial', 'monthly', 'yearly', 'wo_yearly', 'enterprise', 'affiliator']);
    const planInterest = allowedPlans.has(req.body?.planInterest) ? req.body.planInterest : 'monthly';
    const partnerType = req.body?.partnerType
      ? normalizePartnerType(req.body.partnerType)
      : (planInterest === 'wo_yearly' || planInterest === 'enterprise' ? 'mitra_wo' : (planInterest === 'affiliator' ? 'affiliator' : 'reseller'));
    const referralCode = normalizeReferralCode(req.body?.referralCode || '') || null;
    const estimatedMonthlyClients = String(req.body?.estimatedMonthlyClients || '5-15').trim().slice(0, 40);
    const notes = String(req.body?.notes || '').trim().slice(0, 1000);
    const source = String(req.body?.source || 'landing_page').trim().slice(0, 120) || 'landing_page';

    if (!fullName || !businessName || !whatsappNumber) {
      return res.status(400).json({ message: 'Isi nama lengkap, nama usaha/brand, dan nomor WhatsApp aktif Anda.' });
    }
    if (email && !/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ message: 'Format email tidak valid.' });
    }

    const { rows } = await pool.query(`
      INSERT INTO seller_leads (
        full_name, business_name, whatsapp_number, email,
        plan_interest, partner_type, referral_code, estimated_monthly_clients, notes, source
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      RETURNING *
    `, [fullName, businessName, whatsappNumber, email, planInterest, partnerType, referralCode, estimatedMonthlyClients, notes, source]);

    res.status(201).json({
      lead: rows[0],
      message: 'Terima kasih! Data Anda telah kami terima dan tim kami akan segera menghubungi via WhatsApp.'
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/master/seller-leads', requireAuth, requirePermission('sellers.view'), async (_req, res, next) => {
  try {
    const [listRes, summaryRes] = await Promise.all([
      pool.query(`
        SELECT l.*, s.seller_id AS converted_seller_code, s.seller_domain AS converted_seller_domain
        FROM seller_leads l
        LEFT JOIN sellers s ON s.id = l.converted_seller_id
        ORDER BY (l.status = 'new') DESC, (l.status = 'qualified') DESC, l.created_at DESC
        LIMIT 200
      `),
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'new')::int AS new_count,
          COUNT(*) FILTER (WHERE status IN ('contacted', 'qualified'))::int AS active_followup,
          COUNT(*) FILTER (WHERE status = 'converted')::int AS converted_count
        FROM seller_leads
      `)
    ]);
    res.json({ leads: listRes.rows, summary: summaryRes.rows[0] });
  } catch (error) { next(error); }
});

app.patch('/api/master/seller-leads/:id', requireAuth, requirePermission('sellers.manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const allowedStatus = new Set(['new', 'contacted', 'qualified', 'converted', 'lost']);
    const status = req.body?.status !== undefined ? String(req.body.status).trim() : null;
    const adminNotes = req.body?.adminNotes !== undefined ? String(req.body.adminNotes).trim().slice(0, 1000) : null;
    if (!Number.isInteger(id) || (status !== null && !allowedStatus.has(status))) {
      return res.status(400).json({ message: 'Status lead tidak valid.' });
    }
    const { rows } = await pool.query(`
      UPDATE seller_leads
      SET status = COALESCE($1, status),
          admin_notes = COALESCE($2, admin_notes),
          updated_at = NOW()
      WHERE id = $3
      RETURNING *
    `, [status, adminNotes, id]);
    if (!rows[0]) return res.status(404).json({ message: 'Lead tidak ditemukan.' });
    await writeAuditLog(req.admin.id, 'seller_lead_updated', { leadId: id, status: rows[0].status });
    res.json({ lead: rows[0] });
  } catch (error) { next(error); }
});

app.post('/api/master/seller-leads/:id/convert', requireAuth, requirePermission('sellers.manage'), async (req, res, next) => {
  const connection = await pool.connect();
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'ID lead tidak valid.' });
    await connection.query('BEGIN');
    const leadRes = await connection.query('SELECT * FROM seller_leads WHERE id = $1 FOR UPDATE', [id]);
    const lead = leadRes.rows[0];
    if (!lead) { await connection.query('ROLLBACK'); return res.status(404).json({ message: 'Lead tidak ditemukan.' }); }
    if (lead.status === 'converted' && lead.converted_seller_id) {
      await connection.query('ROLLBACK');
      return res.status(409).json({ message: 'Lead ini sudah dikonversi menjadi Seller.' });
    }

    const partnerType = (req.body?.partnerType || lead.partner_type) === 'mitra_wo' || lead.plan_interest === 'wo_yearly' || lead.plan_interest === 'enterprise'
      ? 'mitra_wo'
      : 'reseller';
    const email = (String(req.body?.email || lead.email || '').trim().toLowerCase())
      || `${slugifyText(lead.business_name, 'seller')}.${lead.id}@partner.local`;
    const tempPassword = String(req.body?.password || '').trim() || `Seller#${crypto.randomBytes(3).toString('hex')}`;
    const billingCycle = partnerType === 'mitra_wo' || lead.plan_interest === 'yearly' ? 'yearly' : 'monthly';
    const billingAmount = partnerType === 'mitra_wo' ? 1000000 : (billingCycle === 'yearly' ? 1200000 : 150000);
    const expiryDays = 14;
    const expiryDate = new Date(Date.now() + expiryDays * 86400000).toISOString().slice(0, 10);

    const roleRes = await connection.query("SELECT id FROM roles WHERE role_key = 'seller'");
    if (!roleRes.rows[0]) throw new Error('Role seller belum tersedia.');

    const referredAffiliate = lead.referral_code
      ? await findActiveAffiliateByCode(connection, lead.referral_code, { excludeEmail: email })
      : null;

    const passwordHash = await bcrypt.hash(tempPassword, 12);
    const adminRes = await connection.query(
      'INSERT INTO admins (email, display_name, password_hash) VALUES ($1, $2, $3) RETURNING id',
      [email, lead.business_name, passwordHash]
    );
    const adminId = adminRes.rows[0].id;
    await connection.query('INSERT INTO admin_roles (admin_id, role_id) VALUES ($1, $2)', [adminId, roleRes.rows[0].id]);

    const sellerCode = partnerType === 'mitra_wo'
      ? `WO-${String(adminId).padStart(4, '0')}`
      : `SLR-${String(adminId).padStart(4, '0')}`;
    const sellerDomain = partnerType === 'mitra_wo'
      ? `wo-${slugifyText(lead.business_name, 'partner').slice(0, 48)}-${adminId}`
      : slugifyText(req.body?.sellerDomain || lead.business_name, `seller-${lead.id}`).slice(0, 80);

    const sellerRes = await connection.query(`
      INSERT INTO sellers (
        admin_id, seller_id, seller_name, seller_email, seller_domain,
        whatsapp_number, brand_tagline, expiry_date, billing_amount, billing_cycle, status, notes,
        partner_type, referred_by_affiliate_id, referred_code_used
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'active',$11,$12,$13,$14)
      RETURNING *
    `, [
      adminId, sellerCode, lead.business_name, email, sellerDomain, lead.whatsapp_number,
      partnerType === 'mitra_wo'
        ? `Mitra Wedding Organizer resmi — ${lead.business_name}.`
        : `Studio undangan digital resmi dari ${lead.business_name}.`,
      expiryDate, billingAmount, billingCycle,
      `Converted dari Lead #${lead.id} (${lead.full_name})`,
      partnerType,
      referredAffiliate?.id || null,
      referredAffiliate?.affiliate_code || null
    ]);

    await connection.query(
      "UPDATE seller_leads SET status = 'converted', converted_seller_id = $1, updated_at = NOW() WHERE id = $2",
      [sellerRes.rows[0].id, lead.id]
    );

    await connection.query('COMMIT');
    await writeAuditLog(req.admin.id, 'seller_lead_converted', { leadId: lead.id, sellerId: sellerCode, partnerType });
    res.status(201).json({
      seller: sellerRes.rows[0],
      credentials: { email, password: tempPassword, domain: sellerDomain, partnerType },
      message: `Lead #${lead.id} berhasil dikonversi menjadi ${partnerType === 'mitra_wo' ? 'Mitra WO' : 'Reseller'} aktif (${sellerCode})!`
    });
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      return res.status(409).json({ message: 'Email atau domain seller sudah terdaftar. Gunakan email/domain lain.' });
    }
    next(error);
  } finally {
    connection.release();
  }
});

app.delete('/api/master/seller-leads/:id', requireAuth, requirePermission('sellers.manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'ID lead tidak valid.' });
    const { rows } = await pool.query('DELETE FROM seller_leads WHERE id = $1 RETURNING id', [id]);
    if (!rows[0]) return res.status(404).json({ message: 'Lead tidak ditemukan.' });
    res.status(204).end();
  } catch (error) { next(error); }
});

// =============================================================================
// CLIENT PORTAL
// =============================================================================
function normalizePhoneDigits(value) {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 25);
  if (!digits) return null;
  return digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
}

function sanitizeShareConfig(input = {}) {
  const clean = (v, max = 200) => String(v || '').trim().slice(0, max);
  const allowedStyles = new Set(['classic_serif', 'romantic_script', 'royal_caps', 'modern_clean']);
  const allowedPresets = new Set(['formal_islami', 'formal_umum', 'hangat_santai', 'adat_keluarga', 'custom']);
  const style = allowedStyles.has(input.guest_font_style) ? input.guest_font_style : 'classic_serif';
  const preset = allowedPresets.has(input.message_preset) ? input.message_preset : 'formal_islami';
  return {
    couple_names: clean(input.couple_names, 160),
    event_title: clean(input.event_title, 120) || 'Pernikahan',
    event_date: clean(input.event_date, 120),
    event_time: clean(input.event_time, 120),
    venue_name: clean(input.venue_name, 160),
    venue_address: clean(input.venue_address, 300),
    guest_font_family: clean(input.guest_font_family, 120) || "'Cormorant Garamond', Georgia, serif",
    guest_font_style: style,
    message_preset: preset,
    message_template: clean(input.message_template, 2500),
    hide_photos: Boolean(input.hide_photos)
  };
}

async function saveClientShareConfig(clientRow, shareConfig) {
  const defaultSlug = `${slugifyText(clientRow.company_name, 'undangan')}-${clientRow.id}`;
  const { rows } = await pool.query(`
    INSERT INTO client_template_workspaces (client_id, seller_id, template_id, public_slug, invitation_title, share_config, status, expires_at)
    VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'in_progress', NOW() + make_interval(days => $7))
    ON CONFLICT (client_id) DO UPDATE SET
      share_config = EXCLUDED.share_config,
      expires_at = COALESCE(client_template_workspaces.expires_at, EXCLUDED.expires_at),
      updated_at = NOW()
    RETURNING share_config, public_slug, is_published, expires_at
  `, [clientRow.id, clientRow.seller_id, clientRow.template_id, defaultSlug, clientRow.company_name, JSON.stringify(shareConfig), INVITATION_LIFETIME_DAYS]);
  return rows[0];
}

async function handleInvitationExport(req, res, next, { clientId, sellerAdminId = null, clientAdminId = null }) {
  try {
    if (!Number.isInteger(clientId)) {
      return res.status(400).json({ message: 'ID undangan klien tidak valid.' });
    }
    const format = String(req.query?.format || 'html').trim().toLowerCase();
    if (!['html', 'zip'].includes(format)) {
      return res.status(400).json({ message: 'Format unduh hanya mendukung "html" atau "zip".' });
    }

    const whereClause = clientAdminId
      ? 'c.id = $1 AND c.client_admin_id = $2'
      : 'c.id = $1 AND c.seller_id = $2';
    const ownerId = clientAdminId || sellerAdminId;

    const { rows } = await pool.query(`
      SELECT c.id AS client_id, c.company_name, c.created_at AS client_created_at,
        t.slug AS template_slug, t.name AS template_name, t.design_data AS template_design_data,
        w.public_slug, w.invitation_title, w.is_published, w.published_at,
        w.expires_at, COALESCE(w.created_at, c.created_at) AS workspace_created_at,
        w.design_data, w.asset_data, w.share_config
      FROM clients c
      JOIN invitation_templates t ON t.id = c.template_id
      LEFT JOIN client_template_workspaces w ON w.client_id = c.id
      WHERE ${whereClause}
    `, [clientId, ownerId]);

    const item = rows[0];
    if (!item || !item.template_slug) {
      return res.status(404).json({ message: 'Undangan atau template tidak ditemukan.' });
    }

    const expiryMeta = computeInvitationExpiryMeta(item);
    if (expiryMeta.is_expired) {
      return res.status(410).json({
        code: 'INVITATION_EXPIRED',
        expires_at: expiryMeta.expires_at,
        message: `Masa aktif ${INVITATION_LIFETIME_DAYS} hari untuk mengunduh undangan ini telah berakhir. Hubungi seller untuk perpanjangan.`
      });
    }

    const templateDir = path.join(FRONTEND_TEMPLATES_DIR, item.template_slug);
    if (!fs.existsSync(path.join(templateDir, 'index.html'))) {
      return res.status(404).json({ message: 'Berkas template utama tidak ditemukan di server.' });
    }

    const [uploadsRes, rsvpsRes] = await Promise.all([
      pool.query(
        'SELECT id, file_type, original_name, mime_type, file_data, public_url FROM workspace_uploads WHERE client_id = $1 ORDER BY id ASC',
        [clientId]
      ),
      pool.query(
        'SELECT id, guest_name, attendance, guest_count, message, created_at FROM invitation_rsvps WHERE client_id = $1 ORDER BY created_at DESC LIMIT 120',
        [clientId]
      )
    ]);

    const designData = item.design_data && Object.keys(item.design_data).length
      ? item.design_data
      : (item.template_design_data || {});
    const assetData = item.asset_data || {};
    const presetTrack = assetData.backsound_preset ? await findMusicTrackById(assetData.backsound_preset) : null;
    const enrichedAssetData = {
      ...assetData,
      backsound_preset_url: presetTrack?.url || null,
      backsound_preset_title: presetTrack?.title || null
    };
    const fileSlug = slugifyText(item.public_slug || item.invitation_title || item.company_name, `undangan-${clientId}`);
    const publicBaseUrl = resolveFrontendBaseUrl(req);

    if (format === 'zip') {
      const zipBuf = buildFullZipExport({
        templatesDir: FRONTEND_TEMPLATES_DIR,
        frontendDir: FRONTEND_DIR,
        templateSlug: item.template_slug,
        templateName: item.template_name,
        invitationTitle: item.invitation_title || item.company_name,
        designData,
        assetData: enrichedAssetData,
        shareConfig: item.share_config || {},
        rsvps: rsvpsRes.rows,
        uploads: uploadsRes.rows,
        presetMusicFile: presetTrack ? presetTrack.file : null,
        expiresAt: expiryMeta.expires_at
      });
      await writeAuditLog(req.admin.id, 'invitation_exported', { clientId, format: 'zip', bytes: zipBuf.length });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="undangan-${fileSlug}-full.zip"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.send(zipBuf);
    }

    const htmlBuf = buildStandaloneHtmlExport({
      templateDir,
      templateSlug: item.template_slug,
      templateName: item.template_name,
      publicBaseUrl,
      invitationTitle: item.invitation_title || item.company_name,
      designData,
      assetData: enrichedAssetData,
      shareConfig: item.share_config || {},
      rsvps: rsvpsRes.rows,
      uploads: uploadsRes.rows,
      presetMusicFile: presetTrack ? presetTrack.file : null,
      expiresAt: expiryMeta.expires_at
    });
    await writeAuditLog(req.admin.id, 'invitation_exported', { clientId, format: 'html', bytes: htmlBuf.length });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="undangan-${fileSlug}.html"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(htmlBuf);
  } catch (error) {
    return next(error);
  }
}

async function portalOrders(adminId) {
  const { rows } = await pool.query(`
    SELECT c.id, c.client_code, c.company_name, c.project_name, c.revenue, c.currency, c.deadline, c.status,
      c.seller_id, c.created_at AS client_created_at,
      s.seller_name, s.seller_domain, s.whatsapp_number AS seller_whatsapp,
      t.name AS template_name, t.slug AS template_slug,
      w.public_slug, w.invitation_title, COALESCE(w.is_published, FALSE) AS is_published,
      COALESCE(w.allow_client_edit, FALSE) AS allow_client_edit,
      COALESCE(w.share_config, '{}'::jsonb) AS share_config,
      COALESCE(w.status, 'pending') AS workspace_status, COALESCE(w.view_count, 0)::int AS view_count,
      w.published_at, w.expires_at, COALESCE(w.created_at, c.created_at) AS workspace_created_at,
      COALESCE(cw.balance, 0)::float AS balance,
      (SELECT COUNT(*)::int FROM invitation_rsvps r WHERE r.client_id = c.id) AS rsvp_count,
      (SELECT COUNT(*)::int FROM invitation_guests g WHERE g.client_id = c.id) AS guest_count,
      (SELECT COUNT(*)::int FROM invitation_guests g WHERE g.client_id = c.id AND g.sent_status = 'sent') AS guest_sent_count,
      (SELECT status FROM invoices i WHERE i.client_id = c.id ORDER BY i.created_at DESC LIMIT 1) AS invoice_status
    FROM clients c
    JOIN sellers s ON s.admin_id = c.seller_id
    LEFT JOIN invitation_templates t ON t.id = c.template_id
    LEFT JOIN client_template_workspaces w ON w.client_id = c.id
    LEFT JOIN client_wallets cw ON cw.client_id = c.id
    WHERE c.client_admin_id = $1
    ORDER BY c.created_at DESC
  `, [adminId]);
  return rows.map((row) => ({ ...row, ...computeInvitationExpiryMeta(row) }));
}

app.get('/api/client-portal/orders/:clientId/export', requireAuth, requirePermission('client.portal.view'), (req, res, next) => (
  handleInvitationExport(req, res, next, { clientId: Number(req.params.clientId), clientAdminId: req.admin.id })
));

app.get('/api/client-portal/overview', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const orders = await portalOrders(req.admin.id);
    const topups = await pool.query(`
      SELECT tp.id, tp.client_id, tp.amount::float AS amount, tp.status, tp.note, tp.created_at, tp.processed_at
      FROM client_topups tp JOIN clients c ON c.id = tp.client_id
      WHERE c.client_admin_id = $1 ORDER BY tp.created_at DESC LIMIT 12
    `, [req.admin.id]);
    const balance = orders.reduce((total, order) => total + Number(order.balance || 0), 0);
    res.json({ balance, orders, topups: topups.rows });
  } catch (error) { next(error); }
});

app.post('/api/client-portal/topups', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.body?.clientId);
    const amount = Number(req.body?.amount);
    const note = String(req.body?.note || '').trim();
    if (!Number.isInteger(clientId) || !Number.isFinite(amount) || amount <= 0 || amount > 100000000 || note.length > 280) {
      return res.status(400).json({ message: 'Data top up tidak valid.' });
    }
    const client = await pool.query('SELECT id FROM clients WHERE id = $1 AND client_admin_id = $2', [clientId, req.admin.id]);
    if (!client.rows[0]) return res.status(404).json({ message: 'Pesanan tidak ditemukan pada akun Anda.' });
    const { rows } = await pool.query(
      'INSERT INTO client_topups (client_id, amount, note) VALUES ($1,$2,$3) RETURNING id, client_id, amount::float AS amount, status, note, created_at',
      [clientId, amount, note]
    );
    await writeAuditLog(req.admin.id, 'client_topup_requested', { clientId, topupId: rows[0].id, amount });
    res.status(201).json({ topup: rows[0] });
  } catch (error) { next(error); }
});

app.get('/api/client-portal/templates', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    await syncTemplatesFromDisk(FRONTEND_TEMPLATES_DIR);
    const { rows } = await pool.query(`
      SELECT t.id, t.slug, t.primary_color, t.accent_color,
        COALESCE(NULLIF(cat.custom_event_type, ''), t.event_type, 'pernikahan') AS event_type,
        COALESCE(NULLIF(cat.custom_category, ''), t.category, 'Classic') AS category,
        COALESCE(NULLIF(cat.custom_name, ''), t.name) AS name,
        COALESCE(NULLIF(cat.custom_description, ''), t.description) AS description,
        COALESCE(cat.selling_price, t.base_price)::float AS selling_price,
        s.seller_name, s.seller_domain,
        COALESCE(s.catalog_config, '{}'::jsonb) AS seller_catalog_config
      FROM (SELECT DISTINCT seller_id FROM clients WHERE client_admin_id = $1) cs
      JOIN sellers s ON s.admin_id = cs.seller_id AND s.status = 'active'
      CROSS JOIN invitation_templates t
      LEFT JOIN seller_template_catalog cat ON cat.seller_id = cs.seller_id AND cat.template_id = t.id
      WHERE t.status = 'published' AND COALESCE(cat.is_enabled, TRUE) = TRUE
      ORDER BY s.seller_name, COALESCE(cat.display_order, 0), t.is_featured DESC, t.name
    `, [req.admin.id]);
    const filtered = rows
      .map((t) => ({
        ...t,
        event_type: normalizeEventType(t.event_type, 'pernikahan'),
        category: normalizeStyleCategory(t.category, 'Classic')
      }))
      .filter((t) => {
        const cfg = normalizeSellerCatalogConfig(t.seller_catalog_config);
        return cfg.enabled_event_types.includes(t.event_type) && cfg.enabled_categories.includes(t.category);
      })
      .map(({ seller_catalog_config, ...t }) => ({
        ...t,
        has_files: templateHasFiles(t.slug),
        thumbnail_url: getTemplateThumbnailUrl(FRONTEND_TEMPLATES_DIR, t.slug)
      }));
    res.json({ templates: filtered });
  } catch (error) { next(error); }
});

app.get('/api/client-portal/orders/:clientId/guests', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const owner = await pool.query(`
      SELECT c.id, c.seller_id, c.company_name, c.template_id, COALESCE(w.share_config, '{}'::jsonb) AS share_config
      FROM clients c
      LEFT JOIN client_template_workspaces w ON w.client_id = c.id
      WHERE c.id = $1 AND c.client_admin_id = $2
    `, [clientId, req.admin.id]);
    if (!owner.rows[0]) return res.status(404).json({ message: 'Pesanan tidak ditemukan.' });
    const [guests, rsvps] = await Promise.all([
      pool.query('SELECT id, salutation, guest_name, guest_group, phone, max_pax, sent_status, sent_at, checkin_code, checked_in_at, checked_in_pax, notes, created_at FROM invitation_guests WHERE client_id = $1 ORDER BY created_at DESC', [clientId]),
      pool.query('SELECT id, guest_name, attendance, guest_count, message, created_at FROM invitation_rsvps WHERE client_id = $1 ORDER BY created_at DESC', [clientId])
    ]);
    res.json({ guests: guests.rows, rsvps: rsvps.rows, shareConfig: owner.rows[0].share_config || {} });
  } catch (error) { next(error); }
});

app.put('/api/client-portal/orders/:clientId/share-config', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const owner = await pool.query('SELECT id, seller_id, company_name, template_id FROM clients WHERE id = $1 AND client_admin_id = $2', [clientId, req.admin.id]);
    if (!owner.rows[0]) return res.status(404).json({ message: 'Pesanan tidak ditemukan.' });
    if (!owner.rows[0].template_id) return res.status(400).json({ message: 'Pesanan ini belum memiliki template.' });
    const shareConfig = sanitizeShareConfig(req.body || {});
    const saved = await saveClientShareConfig(owner.rows[0], shareConfig);
    await writeAuditLog(req.admin.id, 'client_share_config_updated', { clientId });
    res.json({ shareConfig: saved.share_config, publicSlug: saved.public_slug });
  } catch (error) { next(error); }
});

function generateCheckinCode(clientId) {
  return `CHK-${clientId}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

async function processGuestCheckin(clientId, body = {}) {
  const undo = Boolean(body.undo);
  const code = String(body.code || '').trim().toUpperCase();
  const guestId = body.guestId ? Number(body.guestId) : null;
  const paxInput = body.pax !== undefined && body.pax !== null ? Number(body.pax) : null;

  let target;
  if (guestId && Number.isInteger(guestId)) {
    target = await pool.query('SELECT * FROM invitation_guests WHERE id = $1 AND client_id = $2', [guestId, clientId]);
  } else if (code) {
    target = await pool.query('SELECT * FROM invitation_guests WHERE UPPER(checkin_code) = $1 AND client_id = $2', [code, clientId]);
  } else {
    throw Object.assign(new Error('Masukkan kode QR check-in atau pilih tamu.'), { status: 400 });
  }
  const guest = target.rows[0];
  if (!guest) {
    throw Object.assign(new Error('Kode QR / tamu tidak ditemukan pada daftar undangan ini.'), { status: 404 });
  }

  const pax = undo ? null : Math.max(1, Math.min(20, Number.isInteger(paxInput) ? paxInput : (guest.max_pax || 1)));
  const { rows } = await pool.query(`
    UPDATE invitation_guests
    SET checked_in_at = CASE WHEN $1::boolean THEN NULL ELSE NOW() END,
        checked_in_pax = $2
    WHERE id = $3
    RETURNING id, salutation, guest_name, guest_group, phone, max_pax, sent_status, sent_at, checkin_code, checked_in_at, checked_in_pax, notes
  `, [undo, pax, guest.id]);

  return {
    guest: rows[0],
    alreadyCheckedIn: !undo && Boolean(guest.checked_in_at),
    message: undo
      ? `Check-in ${guest.guest_name} dibatalkan.`
      : `${guest.salutation} ${guest.guest_name} berhasil check-in (${pax} orang)!`
  };
}

async function bulkInsertGuests(clientId, sellerId, rawList) {
  if (!Array.isArray(rawList) || rawList.length === 0 || rawList.length > 500) {
    throw Object.assign(new Error('Kirim antara 1 hingga 500 data tamu dalam sekali impor.'), { status: 400 });
  }
  const inserted = [];
  let skipped = 0;
  for (const item of rawList) {
    const salutation = String(item?.salutation || 'Bapak/Ibu/Saudara/i').trim().slice(0, 40) || 'Bapak/Ibu/Saudara/i';
    const guestName = String(item?.guestName || item?.name || '').trim().slice(0, 160);
    const guestGroup = (String(item?.guestGroup || item?.group || 'Umum').trim() || 'Umum').slice(0, 80);
    const phone = normalizePhoneDigits(item?.phone);
    const parsedPax = Number(item?.maxPax ?? item?.pax ?? 2);
    const maxPax = Number.isInteger(parsedPax) && parsedPax >= 1 && parsedPax <= 20 ? parsedPax : 2;
    const notes = String(item?.notes || '').trim().slice(0, 200);
    if (!guestName) {
      skipped += 1;
      continue;
    }
    const checkinCode = generateCheckinCode(clientId);
    const res = await pool.query(`
      INSERT INTO invitation_guests (client_id, seller_id, salutation, guest_name, guest_group, phone, max_pax, checkin_code, notes)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT DO NOTHING
      RETURNING id, salutation, guest_name, guest_group, phone, max_pax, sent_status, sent_at, checkin_code, checked_in_at, checked_in_pax, notes, created_at
    `, [clientId, sellerId, salutation, guestName, guestGroup, phone, maxPax, checkinCode, notes]);
    if (res.rows[0]) inserted.push(res.rows[0]);
    else skipped += 1;
  }
  return { insertedCount: inserted.length, skippedCount: skipped, guests: inserted };
}

app.post('/api/client-portal/orders/:clientId/guests/checkin', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    if (!Number.isInteger(clientId)) return res.status(400).json({ message: 'ID pesanan tidak valid.' });
    const owner = await pool.query('SELECT id FROM clients WHERE id = $1 AND client_admin_id = $2', [clientId, req.admin.id]);
    if (!owner.rows[0]) return res.status(404).json({ message: 'Pesanan tidak ditemukan.' });
    const result = await processGuestCheckin(clientId, req.body || {});
    res.json(result);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    next(error);
  }
});

app.post('/api/client-portal/orders/:clientId/guests/bulk', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    if (!Number.isInteger(clientId)) return res.status(400).json({ message: 'ID pesanan tidak valid.' });
    const owner = await pool.query('SELECT id, seller_id FROM clients WHERE id = $1 AND client_admin_id = $2', [clientId, req.admin.id]);
    if (!owner.rows[0]) return res.status(404).json({ message: 'Pesanan tidak ditemukan.' });
    const result = await bulkInsertGuests(clientId, owner.rows[0].seller_id, req.body?.guests);
    await writeAuditLog(req.admin.id, 'client_guests_bulk_imported', { clientId, insertedCount: result.insertedCount, skippedCount: result.skippedCount });
    res.status(201).json(result);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    next(error);
  }
});

// Client Portal Self-Edit Design Studio (gated strictly by allow_client_edit = TRUE)
async function getEditableClientWorkspace(clientId, clientAdminId) {
  const { rows } = await pool.query(`
    SELECT w.client_id, w.seller_id, w.design_data, w.public_slug, w.invitation_title,
      w.is_published, w.allow_client_edit, w.asset_data,
      c.company_name, t.name AS template_name, t.slug AS template_slug
    FROM client_template_workspaces w
    JOIN clients c ON c.id = w.client_id
    JOIN invitation_templates t ON t.id = w.template_id
    WHERE w.client_id = $1 AND c.client_admin_id = $2
  `, [clientId, clientAdminId]);
  return rows[0] || null;
}

app.get('/api/client-portal/orders/:clientId/design', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const ws = await getEditableClientWorkspace(clientId, req.admin.id);
    if (!ws) return res.status(404).json({ message: 'Workspace undangan belum dimulai oleh seller.' });
    if (!ws.allow_client_edit) return res.status(403).json({ message: 'Akses edit mandiri belum diaktifkan oleh seller Anda.' });
    res.json({
      design: ws.design_data || {},
      meta: {
        client_id: clientId,
        company_name: ws.company_name,
        public_slug: ws.public_slug,
        invitation_title: ws.invitation_title || ws.company_name,
        is_published: ws.is_published,
        allow_client_edit: ws.allow_client_edit,
        template_name: ws.template_name,
        template_slug: ws.template_slug,
        assets: ws.asset_data || {},
        portal_mode: 'client'
      }
    });
  } catch (error) { next(error); }
});

app.put('/api/client-portal/orders/:clientId/design', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const ws = await getEditableClientWorkspace(clientId, req.admin.id);
    if (!ws) return res.status(404).json({ message: 'Workspace undangan belum dimulai.' });
    if (!ws.allow_client_edit) return res.status(403).json({ message: 'Akses edit mandiri belum diaktifkan oleh seller Anda.' });
    const serialized = JSON.stringify(req.body?.design);
    const label = String(req.body?.label || 'Edit mandiri klien').trim();
    if (!serialized || Array.isArray(req.body?.design) || serialized.length > 5_500_000) {
      return res.status(400).json({ message: 'Data desain tidak valid atau terlalu besar.' });
    }
    await pool.query('UPDATE client_template_workspaces SET design_data = $1::jsonb, updated_at = NOW() WHERE client_id = $2', [serialized, clientId]);
    if (!req.body?.silent) {
      await saveDesignRevision({ scope: 'workspace', clientId, savedBy: req.admin.id, label, designJson: serialized });
    }
    await writeAuditLog(req.admin.id, 'client_self_edit_design_saved', { clientId });
    res.json({ message: 'Perubahan desain Anda tersimpan.' });
  } catch (error) { next(error); }
});

app.get('/api/client-portal/orders/:clientId/revisions', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const ws = await getEditableClientWorkspace(clientId, req.admin.id);
    if (!ws || !ws.allow_client_edit) return res.status(403).json({ message: 'Akses edit mandiri tidak aktif.' });
    const { rows } = await pool.query(`
      SELECT r.id, r.label, r.created_at, a.display_name AS saved_by_name
      FROM design_revisions r
      LEFT JOIN admins a ON a.id = r.saved_by
      WHERE r.scope = 'workspace' AND r.client_id = $1
      ORDER BY r.created_at DESC LIMIT 20
    `, [clientId]);
    res.json({ revisions: rows });
  } catch (error) { next(error); }
});

app.post('/api/client-portal/orders/:clientId/revisions/:revId/restore', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const revId = Number(req.params.revId);
    const ws = await getEditableClientWorkspace(clientId, req.admin.id);
    if (!ws || !ws.allow_client_edit) return res.status(403).json({ message: 'Akses edit mandiri tidak aktif.' });
    const rev = await pool.query("SELECT design_data FROM design_revisions WHERE id = $1 AND scope = 'workspace' AND client_id = $2", [revId, clientId]);
    if (!rev.rows[0]) return res.status(404).json({ message: 'Revisi tidak ditemukan.' });
    await pool.query('UPDATE client_template_workspaces SET design_data = $1::jsonb, updated_at = NOW() WHERE client_id = $2', [JSON.stringify(rev.rows[0].design_data), clientId]);
    res.json({ design: rev.rows[0].design_data, message: 'Versi desain dipulihkan.' });
  } catch (error) { next(error); }
});

app.get('/api/client-portal/orders/:clientId/assets', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const ws = await getEditableClientWorkspace(clientId, req.admin.id);
    if (!ws || !ws.allow_client_edit) return res.status(403).json({ message: 'Akses edit mandiri tidak aktif.' });
    res.json({ assets: ws.asset_data || {} });
  } catch (error) { next(error); }
});

app.put('/api/client-portal/orders/:clientId/assets', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const ws = await getEditableClientWorkspace(clientId, req.admin.id);
    if (!ws || !ws.allow_client_edit) return res.status(403).json({ message: 'Akses edit mandiri tidak aktif.' });
    const externalBacksound = req.body?.externalBacksound ? parseExternalBacksound(req.body.externalBacksound) : null;
    const hasPreset = req.body?.backsoundPreset !== undefined;
    const presetId = (!externalBacksound && hasPreset && req.body.backsoundPreset) ? String(req.body.backsoundPreset).trim() : null;
    if (presetId && !(await findMusicTrackById(presetId))) {
      return res.status(400).json({ message: 'Musik perpustakaan tidak ditemukan.' });
    }
    const backsoundUploadId = (req.body?.backsoundUploadId === null || req.body?.backsoundUploadId === undefined || presetId || externalBacksound)
      ? null
      : Number(req.body.backsoundUploadId);
    if (backsoundUploadId !== null && !Number.isInteger(backsoundUploadId)) {
      return res.status(400).json({ message: 'Data backsound tidak valid.' });
    }
    if (backsoundUploadId !== null) {
      const upload = await pool.query("SELECT id FROM workspace_uploads WHERE id = $1 AND client_id = $2 AND file_type = 'music'", [backsoundUploadId, clientId]);
      if (!upload.rows[0]) return res.status(404).json({ message: 'File musik tidak ditemukan.' });
    }
    const nextAssets = { ...(ws.asset_data || {}) };
    if (externalBacksound) {
      nextAssets.backsound_external = externalBacksound;
      delete nextAssets.backsound_preset;
      delete nextAssets.backsound_upload_id;
    } else if (presetId) {
      nextAssets.backsound_preset = presetId;
      delete nextAssets.backsound_upload_id;
      delete nextAssets.backsound_external;
    } else if (backsoundUploadId !== null) {
      nextAssets.backsound_upload_id = backsoundUploadId;
      delete nextAssets.backsound_preset;
      delete nextAssets.backsound_external;
    } else {
      delete nextAssets.backsound_upload_id;
      delete nextAssets.backsound_preset;
      delete nextAssets.backsound_external;
    }
    const { rows } = await pool.query(
      'UPDATE client_template_workspaces SET asset_data = $1::jsonb, updated_at = NOW() WHERE client_id = $2 RETURNING asset_data',
      [JSON.stringify(nextAssets), clientId]
    );
    res.json({ assets: rows[0]?.asset_data || {} });
  } catch (error) { next(error); }
});

app.get('/api/client-portal/orders/:clientId/uploads', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const ws = await getEditableClientWorkspace(clientId, req.admin.id);
    if (!ws || !ws.allow_client_edit) return res.status(403).json({ message: 'Akses edit mandiri tidak aktif.' });
    const { rows } = await pool.query(`
      SELECT id, client_id, file_type, original_name, mime_type, byte_size, public_url, created_at
      FROM workspace_uploads WHERE client_id = $1 ORDER BY created_at DESC
    `, [clientId]);
    res.json({ uploads: rows });
  } catch (error) { next(error); }
});

app.post('/api/client-portal/orders/:clientId/uploads', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const ws = await getEditableClientWorkspace(clientId, req.admin.id);
    if (!ws || !ws.allow_client_edit) return res.status(403).json({ message: 'Akses edit mandiri tidak aktif.' });
    const upload = parseWorkspaceUpload({ ...(req.body || {}), clientId });
    if (!upload) return res.status(400).json({ message: 'File tidak valid. Gunakan gambar atau musik hingga 3 MB.' });
    let storageKey = null;
    let publicUrl = null;
    let dbFileData = upload.fileData;
    const r2Cfg = await getCloudflareR2Config();
    if (r2Cfg.active) {
      const safeFile = upload.originalName.replace(/[^a-z0-9._-]+/gi, '-').slice(0, 80) || 'file';
      const uploaded = await putR2Object(r2Cfg, {
        key: `workspaces/client-${clientId}/${Date.now()}-${safeFile}`,
        body: upload.fileData,
        contentType: upload.mimeType
      });
      storageKey = uploaded.key;
      publicUrl = uploaded.publicUrl;
      dbFileData = Buffer.alloc(0);
    }
    const { rows } = await pool.query(`
      INSERT INTO workspace_uploads (seller_id, client_id, file_type, original_name, mime_type, byte_size, file_data, storage_key, public_url)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, client_id, file_type, original_name, mime_type, byte_size, public_url, created_at
    `, [ws.seller_id, clientId, upload.fileType, upload.originalName, upload.mimeType, upload.fileData.length, dbFileData, storageKey, publicUrl]);
    res.status(201).json({ upload: rows[0] });
  } catch (error) { next(error); }
});

app.get('/api/client-portal/orders/:clientId/uploads/:uploadId/download', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const uploadId = Number(req.params.uploadId);
    const ws = await getEditableClientWorkspace(clientId, req.admin.id);
    if (!ws || !ws.allow_client_edit) return res.status(403).json({ message: 'Akses edit mandiri tidak aktif.' });
    const { rows } = await pool.query('SELECT original_name, mime_type, file_data, public_url FROM workspace_uploads WHERE id = $1 AND client_id = $2', [uploadId, clientId]);
    if (!rows[0]) return res.status(404).json({ message: 'File tidak ditemukan.' });
    if (rows[0].public_url && /^https?:\/\//i.test(rows[0].public_url)) {
      return res.redirect(302, rows[0].public_url);
    }
    const filename = rows[0].original_name.replace(/[\r\n"]/g, '_');
    res.setHeader('Content-Type', rows[0].mime_type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.send(rows[0].file_data);
  } catch (error) { next(error); }
});

app.delete('/api/client-portal/orders/:clientId/uploads/:uploadId', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const uploadId = Number(req.params.uploadId);
    const ws = await getEditableClientWorkspace(clientId, req.admin.id);
    if (!ws || !ws.allow_client_edit) return res.status(403).json({ message: 'Akses edit mandiri tidak aktif.' });
    const { rows } = await pool.query('DELETE FROM workspace_uploads WHERE id = $1 AND client_id = $2 RETURNING id, storage_key', [uploadId, clientId]);
    if (!rows[0]) return res.status(404).json({ message: 'File tidak ditemukan.' });
    if (rows[0].storage_key) {
      const r2Cfg = await getCloudflareR2Config();
      if (r2Cfg.configured) await deleteR2Object(r2Cfg, rows[0].storage_key).catch(() => {});
    }
    res.status(204).end();
  } catch (error) { next(error); }
});

app.post('/api/client-portal/orders/:clientId/guests', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const salutation = String(req.body?.salutation || 'Bapak/Ibu/Saudara/i').trim().slice(0, 40) || 'Bapak/Ibu/Saudara/i';
    const guestName = String(req.body?.guestName || '').trim();
    const guestGroup = String(req.body?.guestGroup || 'Umum').trim() || 'Umum';
    const phone = normalizePhoneDigits(req.body?.phone);
    const maxPax = Number(req.body?.maxPax ?? 2);
    const notes = String(req.body?.notes || '').trim().slice(0, 200);
    if (!Number.isInteger(clientId) || !guestName || guestName.length > 160 || !Number.isInteger(maxPax) || maxPax < 1 || maxPax > 20) {
      return res.status(400).json({ message: 'Data tamu tidak valid.' });
    }
    const owner = await pool.query('SELECT id, seller_id FROM clients WHERE id = $1 AND client_admin_id = $2', [clientId, req.admin.id]);
    if (!owner.rows[0]) return res.status(404).json({ message: 'Pesanan tidak ditemukan.' });
    const checkinCode = generateCheckinCode(clientId);
    const { rows } = await pool.query(`
      INSERT INTO invitation_guests (client_id, seller_id, salutation, guest_name, guest_group, phone, max_pax, checkin_code, notes)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING id, salutation, guest_name, guest_group, phone, max_pax, sent_status, sent_at, checkin_code, checked_in_at, checked_in_pax, notes, created_at
    `, [clientId, owner.rows[0].seller_id, salutation, guestName, guestGroup.slice(0, 80), phone, maxPax, checkinCode, notes]);
    res.status(201).json({ guest: rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ message: 'Nama tamu sudah ada dalam daftar.' });
    next(error);
  }
});

app.patch('/api/client-portal/orders/:clientId/guests/:guestId', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const guestId = Number(req.params.guestId);
    const sentStatus = req.body?.sentStatus;
    if (!Number.isInteger(clientId) || !Number.isInteger(guestId) || !['pending', 'sent'].includes(sentStatus)) {
      return res.status(400).json({ message: 'Status kirim tamu tidak valid.' });
    }
    const { rows } = await pool.query(`
      UPDATE invitation_guests g
      SET sent_status = $1,
          sent_at = CASE WHEN $1 = 'sent' THEN NOW() ELSE NULL END
      FROM clients c
      WHERE g.id = $2 AND g.client_id = $3 AND c.id = g.client_id AND c.client_admin_id = $4
      RETURNING g.id, g.salutation, g.guest_name, g.guest_group, g.phone, g.max_pax, g.sent_status, g.sent_at, g.notes
    `, [sentStatus, guestId, clientId, req.admin.id]);
    if (!rows[0]) return res.status(404).json({ message: 'Tamu tidak ditemukan.' });
    res.json({ guest: rows[0] });
  } catch (error) { next(error); }
});

app.delete('/api/client-portal/orders/:clientId/guests/:guestId', requireAuth, requirePermission('client.portal.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const guestId = Number(req.params.guestId);
    const { rows } = await pool.query(`
      DELETE FROM invitation_guests g
      USING clients c
      WHERE g.id = $1 AND g.client_id = $2 AND c.id = g.client_id AND c.client_admin_id = $3
      RETURNING g.id
    `, [guestId, clientId, req.admin.id]);
    if (!rows[0]) return res.status(404).json({ message: 'Tamu tidak ditemukan.' });
    res.status(204).end();
  } catch (error) { next(error); }
});

// =============================================================================
// SELLER TOP-UP APPROVALS
// =============================================================================
app.get('/api/client-topups', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT tp.id, tp.client_id, tp.amount::float AS amount, tp.status, tp.note, tp.created_at, tp.processed_at,
        c.company_name, c.client_code
      FROM client_topups tp JOIN clients c ON c.id = tp.client_id
      WHERE c.seller_id = $1 ORDER BY tp.status = 'pending' DESC, tp.created_at DESC LIMIT 30
    `, [req.admin.id]);
    res.json({ topups: rows });
  } catch (error) { next(error); }
});

app.patch('/api/client-topups/:id', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  const connection = await pool.connect();
  try {
    const topupId = Number(req.params.id);
    const status = String(req.body?.status || '');
    if (!Number.isInteger(topupId) || !['approved', 'rejected'].includes(status)) return res.status(400).json({ message: 'Status top up tidak valid.' });
    await connection.query('BEGIN');
    const topup = await connection.query(`
      SELECT tp.id, tp.client_id, tp.amount::float AS amount, tp.status
      FROM client_topups tp JOIN clients c ON c.id = tp.client_id
      WHERE tp.id = $1 AND c.seller_id = $2 FOR UPDATE
    `, [topupId, req.admin.id]);
    if (!topup.rows[0]) { await connection.query('ROLLBACK'); return res.status(404).json({ message: 'Permintaan top up tidak ditemukan.' }); }
    if (topup.rows[0].status !== 'pending') { await connection.query('ROLLBACK'); return res.status(409).json({ message: 'Permintaan top up sudah diproses.' }); }
    const updated = await connection.query(`
      UPDATE client_topups SET status = $1, processed_at = NOW()
      WHERE id = $2 RETURNING id, client_id, amount::float AS amount, status, processed_at
    `, [status, topupId]);
    if (status === 'approved') {
      await connection.query(`
        INSERT INTO client_wallets (client_id, balance) VALUES ($1, $2)
        ON CONFLICT (client_id) DO UPDATE SET balance = client_wallets.balance + EXCLUDED.balance, updated_at = NOW()
      `, [topup.rows[0].client_id, topup.rows[0].amount]);
    }
    await connection.query('COMMIT');
    await writeAuditLog(req.admin.id, 'client_topup_processed', { topupId, clientId: topup.rows[0].client_id, status, amount: topup.rows[0].amount });
    res.json({ topup: updated.rows[0] });
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    connection.release();
  }
});

// =============================================================================
// MASTER OVERVIEW & FINANCE
// =============================================================================
app.get('/api/dashboard/overview', requireAuth, requirePermission('users.view'), async (_req, res, next) => {
  try {
    const [adminCount, activity, recentAdmins, platformStats] = await Promise.all([
      pool.query('SELECT COUNT(*)::int AS count FROM admins'),
      pool.query('SELECT action, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 6'),
      pool.query('SELECT email, display_name, last_login_at FROM admins ORDER BY created_at DESC LIMIT 5'),
      pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM invitation_templates WHERE status = 'published') AS published_templates,
          (SELECT COUNT(*)::int FROM client_template_workspaces WHERE is_published = TRUE) AS published_invitations,
          (SELECT COUNT(*)::int FROM clients) AS total_clients
      `)
    ]);
    return res.json({
      stats: { admins: adminCount.rows[0].count, activities: activity.rowCount, ...platformStats.rows[0] },
      recentActivity: activity.rows,
      recentAdmins: recentAdmins.rows
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/master/finance', requireAuth, requirePermission('sellers.view'), async (_req, res, next) => {
  try {
    const [summary, projection, upcoming] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'active')::int AS active_sellers,
          COALESCE(SUM(CASE WHEN status = 'active' AND billing_cycle = 'monthly' THEN billing_amount * 12 WHEN status = 'active' AND billing_cycle = 'yearly' THEN billing_amount ELSE 0 END), 0)::float AS annual_projection,
          COALESCE(SUM(CASE WHEN status = 'active' AND expiry_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '30 days' THEN billing_amount ELSE 0 END), 0)::float AS due_30_days,
          COUNT(*) FILTER (WHERE status = 'active' AND expiry_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '30 days')::int AS due_sellers,
          (SELECT COUNT(*)::int FROM invitation_templates WHERE status = 'published') AS published_templates,
          (SELECT COUNT(*)::int FROM client_template_workspaces WHERE is_published = TRUE) AS published_invitations
        FROM sellers
      `),
      pool.query(`
        WITH months AS (
          SELECT date_trunc('month', CURRENT_DATE) + (n * INTERVAL '1 month') AS month_start
          FROM generate_series(0, 5) AS g(n)
        )
        SELECT to_char(m.month_start, 'Mon') AS month_label,
          COALESCE(SUM(CASE WHEN s.status = 'active' AND s.billing_cycle = 'monthly' THEN s.billing_amount ELSE 0 END), 0)::float AS monthly_total,
          COALESCE(SUM(CASE WHEN s.status = 'active' AND s.billing_cycle = 'yearly' AND date_trunc('month', s.expiry_date) = m.month_start THEN s.billing_amount ELSE 0 END), 0)::float AS yearly_total
        FROM months m LEFT JOIN sellers s ON s.status = 'active'
        GROUP BY m.month_start ORDER BY m.month_start
      `),
      pool.query(`SELECT seller_name, seller_domain, expiry_date, billing_amount, billing_currency, billing_cycle, (expiry_date - CURRENT_DATE)::int AS days_remaining FROM sellers WHERE status = 'active' AND expiry_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '30 days' ORDER BY expiry_date LIMIT 6`)
    ]);
    res.json({ summary: summary.rows[0], projection: projection.rows, upcoming: upcoming.rows });
  } catch (error) { next(error); }
});

// =============================================================================
// MASTER INVITATION TEMPLATES & REVISIONS
// =============================================================================
function validateInvitationTemplate(input) {
  const templateKey = String(input.templateKey || '').trim().toUpperCase();
  const name = String(input.name || '').trim();
  const slug = String(input.slug || '').trim().toLowerCase();
  const eventType = normalizeEventType(input.eventType ?? input.event_type ?? 'pernikahan', '');
  const category = normalizeStyleCategory(input.category || '', '');
  const description = String(input.description || '').trim();
  const primaryColor = String(input.primaryColor || '').trim();
  const accentColor = String(input.accentColor || '').trim();
  const fontPair = String(input.fontPair || '').trim();
  const basePrice = input.basePrice === undefined || input.basePrice === '' ? 150000 : Number(input.basePrice);
  const status = String(input.status || 'draft').trim();
  if (!/^[A-Z0-9][A-Z0-9-]{1,78}$/.test(templateKey) || !name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !eventType || !category || !/^#[0-9a-f]{6}$/i.test(primaryColor) || !/^#[0-9a-f]{6}$/i.test(accentColor) || !fontPair || !Number.isFinite(basePrice) || basePrice < 0 || !['draft', 'published', 'archived'].includes(status)) return null;
  return { templateKey, name, slug, eventType, category, description, primaryColor, accentColor, fontPair, basePrice, status, isFeatured: Boolean(input.isFeatured) };
}

async function saveDesignRevision({ scope, templateId = null, clientId = null, savedBy, label = '', designJson }) {
  await pool.query(`
    INSERT INTO design_revisions (scope, template_id, client_id, saved_by, label, design_data)
    VALUES ($1, $2, $3, $4, $5, $6::jsonb)
  `, [scope, templateId, clientId, savedBy, label.slice(0, 160), designJson]);

  if (scope === 'workspace' && clientId) {
    await pool.query(`
      DELETE FROM design_revisions
      WHERE scope = 'workspace' AND client_id = $1
        AND id NOT IN (
          SELECT id FROM design_revisions WHERE scope = 'workspace' AND client_id = $1 ORDER BY created_at DESC LIMIT 20
        )
    `, [clientId]);
  } else if (scope === 'template' && templateId) {
    await pool.query(`
      DELETE FROM design_revisions
      WHERE scope = 'template' AND template_id = $1
        AND id NOT IN (
          SELECT id FROM design_revisions WHERE scope = 'template' AND template_id = $1 ORDER BY created_at DESC LIMIT 20
        )
    `, [templateId]);
  }
}

function hasValidTemplateSyncKey(req) {
  const secret = config.templateSyncSecret;
  if (!secret) return false;
  const provided = String(req.headers['x-template-sync-key'] || '').trim();
  if (!provided) return false;
  const a = Buffer.from(secret, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function requireTemplateManageOrSyncKey(req, res, next) {
  if (hasValidTemplateSyncKey(req)) {
    req.syncAuthenticated = true;
    return next();
  }
  return requireAuth(req, res, () => requirePermission('templates.manage')(req, res, next));
}

app.get('/api/invitation-templates', requireAuth, requirePermission('templates.view'), async (_req, res, next) => {
  try {
    await syncTemplatesFromDisk(FRONTEND_TEMPLATES_DIR);
    const { rows } = await pool.query(`
      SELECT t.*,
        (SELECT COUNT(*)::int FROM clients c WHERE c.template_id = t.id) AS usage_count
      FROM invitation_templates t
      ORDER BY t.is_featured DESC, t.status = 'published' DESC, t.name ASC
    `);
    res.json({
      templates: rows.map((row) => {
        const assetSummary = getTemplateAssetSummary(FRONTEND_TEMPLATES_DIR, row.slug);
        return {
          ...row,
          has_files: templateHasFiles(row.slug),
          thumbnail_url: getTemplateThumbnailUrl(FRONTEND_TEMPLATES_DIR, row.slug),
          asset_pending_count: assetSummary.pending_count,
          asset_placeholder_files: assetSummary.placeholder_files
        };
      })
    });
  } catch (error) { next(error); }
});

app.get('/api/master/template-assets-audit', requireAuth, requirePermission('templates.view'), async (_req, res, next) => {
  try {
    await syncTemplatesFromDisk(FRONTEND_TEMPLATES_DIR);
    const report = auditAllTemplateAssets(FRONTEND_TEMPLATES_DIR, AUTOMATION_DIR);
    res.json(report);
  } catch (error) { next(error); }
});

app.post(
  '/api/master/template-assets/:slug/upload',
  express.json({ limit: '12mb' }),
  requireAuth,
  requirePermission('templates.manage'),
  async (req, res, next) => {
    try {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      const slotFile = String(req.body?.slotFile || req.body?.slot_file || '').trim();
      const imageDataUrl = String(req.body?.imageDataUrl || req.body?.image_data_url || '');
      const result = await saveTemplateAssetUpload(
        FRONTEND_TEMPLATES_DIR,
        slug,
        slotFile,
        imageDataUrl,
        AUTOMATION_DIR
      );
      await writeAuditLog(req.admin.id, 'template_asset_replaced', {
        slug,
        slotFile,
        fileSizeKb: result.file_size_kb
      });
      res.json({
        message: `Foto ${slotFile} pada template ${slug} berhasil diganti dan otomatis diperbarui.`,
        ...result
      });
    } catch (error) { next(error); }
  }
);

app.patch('/api/master/template-assets/:slug/mark', requireAuth, requirePermission('templates.manage'), async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const slotFile = String(req.body?.slotFile || req.body?.slot_file || '').trim();
    const status = req.body?.status ? String(req.body.status).trim() : undefined;
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : undefined;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const result = updateTemplateAssetMark(
      FRONTEND_TEMPLATES_DIR,
      slug,
      slotFile,
      { status, prompt, reason },
      AUTOMATION_DIR
    );
    await writeAuditLog(req.admin.id, 'template_asset_status_updated', {
      slug,
      slotFile,
      status: result.record.status
    });
    res.json({
      message: `Status foto ${slotFile} pada template ${slug} diperbarui.`,
      ...result
    });
  } catch (error) { next(error); }
});

app.delete('/api/master/template-assets/:slug/:slotFile', requireAuth, requirePermission('templates.manage'), async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const slotFile = String(req.params.slotFile || '').trim();
    const result = await deleteTemplateDecorationAsset(
      FRONTEND_TEMPLATES_DIR,
      slug,
      slotFile
    );
    await writeAuditLog(req.admin.id, 'template_decoration_deleted', {
      slug,
      slotFile,
      existed: result.deleted
    });
    res.json({
      message: `Dekorasi ${slotFile} pada template ${slug} berhasil dihapus.`,
      ...result
    });
  } catch (error) { next(error); }
});

app.post('/api/invitation-templates/sync-disk', requireAuth, requirePermission('templates.manage'), async (req, res, next) => {
  try {
    const result = await syncTemplatesFromDisk(FRONTEND_TEMPLATES_DIR, { force: true });
    await writeAuditLog(req.admin.id, 'invitation_templates_synced_from_disk', {
      addedCount: result.added.length,
      wiredCount: result.wired.length,
      totalOnDisk: result.totalOnDisk
    });
    res.json({
      message: result.added.length
        ? `${result.added.length} template baru berhasil dideteksi dan dipublikasikan.`
        : 'Semua folder template sudah tersinkronisasi.',
      ...result
    });
  } catch (error) { next(error); }
});

app.get('/api/invitation-templates/catalog-sync', requireTemplateManageOrSyncKey, async (_req, res, next) => {
  try {
    await syncTemplatesFromDisk(FRONTEND_TEMPLATES_DIR);
    const slugs = listTemplateSlugsOnDisk(FRONTEND_TEMPLATES_DIR);
    res.json({ slugs, total: slugs.length });
  } catch (error) { next(error); }
});

app.post(
  '/api/invitation-templates/import-bundle',
  express.json({ limit: '25mb' }),
  requireTemplateManageOrSyncKey,
  async (req, res, next) => {
    try {
      const result = await importTemplateBundle(FRONTEND_TEMPLATES_DIR, req.body);
      if (req.admin?.id) {
        await writeAuditLog(req.admin.id, 'invitation_template_bundle_imported', {
          slug: result.template?.slug,
          filesWritten: result.filesWritten
        });
      }
      res.status(201).json({
        message: 'Bundle template berhasil dipasang ke folder templates dan langsung aktif.',
        ...result
      });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ message: error.message });
      next(error);
    }
  }
);

app.get('/api/invitation-templates/:slug/export-bundle', requireTemplateManageOrSyncKey, async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const bundle = exportTemplateBundle(FRONTEND_TEMPLATES_DIR, slug);
    if (!bundle) return res.status(404).json({ message: 'Folder template tidak ditemukan di disk.' });
    res.json(bundle);
  } catch (error) {
    next(error);
  }
});

app.get('/api/invitation-templates/:slug/design', requireAuth, requirePermission('templates.view'), async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const { rows } = await pool.query('SELECT id, name, slug, design_data FROM invitation_templates WHERE slug = $1', [slug]);
    if (!rows[0]) return res.status(404).json({ message: 'Template tidak ditemukan.' });
    return res.json({ design: rows[0].design_data || {}, template: { id: rows[0].id, name: rows[0].name, slug: rows[0].slug } });
  } catch (error) { next(error); }
});

app.put('/api/invitation-templates/:slug/design', requireAuth, requirePermission('templates.manage'), async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const design = req.body?.design;
    const label = String(req.body?.label || 'Simpan template').trim();
    const serialized = JSON.stringify(design);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !design || Array.isArray(design) || serialized.length > 5_500_000) {
      return res.status(400).json({ message: 'Data desain tidak valid atau terlalu besar.' });
    }
    const { rows } = await pool.query(
      'UPDATE invitation_templates SET design_data = $1::jsonb, updated_at = NOW() WHERE slug = $2 RETURNING id, slug',
      [serialized, slug]
    );
    if (!rows[0]) return res.status(404).json({ message: 'Template tidak ditemukan.' });
    await saveDesignRevision({ scope: 'template', templateId: rows[0].id, savedBy: req.admin.id, label, designJson: serialized });
    await writeAuditLog(req.admin.id, 'invitation_template_design_updated', { slug });
    return res.json({ message: 'Desain master template tersimpan.' });
  } catch (error) { next(error); }
});

app.get('/api/invitation-templates/:slug/revisions', requireAuth, requirePermission('templates.view'), async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const { rows } = await pool.query(`
      SELECT r.id, r.label, r.created_at, a.display_name AS saved_by_name
      FROM design_revisions r
      JOIN invitation_templates t ON t.id = r.template_id
      LEFT JOIN admins a ON a.id = r.saved_by
      WHERE r.scope = 'template' AND t.slug = $1
      ORDER BY r.created_at DESC LIMIT 20
    `, [slug]);
    res.json({ revisions: rows });
  } catch (error) { next(error); }
});

app.post('/api/invitation-templates/:slug/revisions/:revId/restore', requireAuth, requirePermission('templates.manage'), async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const revId = Number(req.params.revId);
    if (!Number.isInteger(revId)) return res.status(400).json({ message: 'ID revisi tidak valid.' });
    const rev = await pool.query(`
      SELECT r.design_data, t.id AS template_id
      FROM design_revisions r
      JOIN invitation_templates t ON t.id = r.template_id
      WHERE r.id = $1 AND r.scope = 'template' AND t.slug = $2
    `, [revId, slug]);
    if (!rev.rows[0]) return res.status(404).json({ message: 'Revisi tidak ditemukan.' });
    await pool.query('UPDATE invitation_templates SET design_data = $1::jsonb, updated_at = NOW() WHERE id = $2', [JSON.stringify(rev.rows[0].design_data), rev.rows[0].template_id]);
    res.json({ design: rev.rows[0].design_data, message: 'Versi desain dipulihkan.' });
  } catch (error) { next(error); }
});

app.post('/api/invitation-templates', requireAuth, requirePermission('templates.manage'), async (req, res, next) => {
  try {
    const template = validateInvitationTemplate(req.body);
    if (!template) return res.status(400).json({ message: 'Informasi template tidak valid.' });
    const { rows } = await pool.query(`
      INSERT INTO invitation_templates (template_key, name, slug, event_type, category, description, primary_color, accent_color, font_pair, base_price, status, is_featured)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *
    `, [template.templateKey, template.name, template.slug, template.eventType, template.category, template.description, template.primaryColor, template.accentColor, template.fontPair, template.basePrice, template.status, template.isFeatured]);
    await writeAuditLog(req.admin.id, 'invitation_template_created', { templateKey: template.templateKey });
    res.status(201).json({ template: { ...rows[0], has_files: templateHasFiles(rows[0].slug) } });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ message: 'Template key atau slug sudah digunakan.' });
    next(error);
  }
});

app.patch('/api/invitation-templates/:id', requireAuth, requirePermission('templates.manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id); const template = validateInvitationTemplate(req.body);
    if (!Number.isInteger(id) || !template) return res.status(400).json({ message: 'Informasi template tidak valid.' });
    const { rows } = await pool.query(`
      UPDATE invitation_templates SET template_key=$1, name=$2, slug=$3, event_type=$4, category=$5, description=$6, primary_color=$7, accent_color=$8, font_pair=$9, base_price=$10, status=$11, is_featured=$12, updated_at=NOW()
      WHERE id=$13 RETURNING *
    `, [template.templateKey, template.name, template.slug, template.eventType, template.category, template.description, template.primaryColor, template.accentColor, template.fontPair, template.basePrice, template.status, template.isFeatured, id]);
    if (!rows[0]) return res.status(404).json({ message: 'Template tidak ditemukan.' });
    await writeAuditLog(req.admin.id, 'invitation_template_updated', { templateKey: template.templateKey });
    res.json({ template: { ...rows[0], has_files: templateHasFiles(rows[0].slug) } });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ message: 'Template key atau slug sudah digunakan.' });
    next(error);
  }
});

app.delete('/api/invitation-templates/:id', requireAuth, requirePermission('templates.manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'Invalid template id.' });
    const { rows } = await pool.query('DELETE FROM invitation_templates WHERE id = $1 RETURNING template_key', [id]);
    if (!rows[0]) return res.status(404).json({ message: 'Template tidak ditemukan.' });
    await writeAuditLog(req.admin.id, 'invitation_template_deleted', { templateKey: rows[0].template_key });
    res.status(204).end();
  } catch (error) {
    if (error.code === '23503') return res.status(409).json({ message: 'Template sedang digunakan oleh workspace klien aktif dan tidak dapat dihapus.' });
    next(error);
  }
});

// =============================================================================
// SELLER DASHBOARD, RESELLER CATALOG & STOREFRONT
// =============================================================================
app.get('/api/seller/overview', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const [clientStats, invoiceStats, activity, revenueHistory] = await Promise.all([
      pool.query(`
        SELECT COUNT(*)::int AS clients,
          COALESCE(SUM(revenue), 0)::float AS revenue,
          COUNT(*) FILTER (WHERE status = 'active' AND deadline BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '7 days')::int AS upcoming_deadlines,
          (SELECT COUNT(*)::int FROM client_template_workspaces w WHERE w.seller_id = $1 AND w.is_published = TRUE) AS published_invitations
        FROM clients WHERE seller_id = $1
      `, [req.admin.id]),
      pool.query(`SELECT COUNT(*)::int AS invoices, COUNT(*) FILTER (WHERE i.status IN ('draft', 'sent', 'overdue'))::int AS open_invoices FROM invoices i JOIN clients c ON c.id = i.client_id WHERE c.seller_id = $1`, [req.admin.id]),
      pool.query(`SELECT action, created_at FROM audit_logs WHERE admin_id = $1 ORDER BY created_at DESC LIMIT 6`, [req.admin.id]),
      pool.query(`
        SELECT COALESCE(i.paid_at, i.created_at) AS earned_at, i.amount, i.currency
        FROM invoices i
        JOIN clients c ON c.id = i.client_id
        WHERE c.seller_id = $1
          AND i.status = 'paid'
          AND COALESCE(i.paid_at, i.created_at) >= CURRENT_DATE - INTERVAL '6 months'
        ORDER BY earned_at ASC
      `, [req.admin.id])
    ]);
    res.json({ stats: { ...clientStats.rows[0], ...invoiceStats.rows[0] }, recentActivity: activity.rows, revenueHistory: revenueHistory.rows });
  } catch (error) { next(error); }
});

app.get('/api/seller/catalog', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    await syncTemplatesFromDisk(FRONTEND_TEMPLATES_DIR);
    const [sellerRow, templates] = await Promise.all([
      pool.query(`
        SELECT seller_id, seller_name, seller_domain, whatsapp_number, brand_tagline,
          brand_color, accent_color, hero_title, about_text, instagram_handle, office_address,
          logo_url,
          COALESCE((SELECT byte_size FROM seller_media_assets sma WHERE sma.seller_row_id = sellers.id AND sma.asset_kind = 'logo'), 0)::int AS logo_byte_size,
          self_edit_price_delta::float AS self_edit_price_delta,
          COALESCE(partner_type, 'reseller') AS partner_type,
          COALESCE(payment_config, '{}'::jsonb) AS payment_config,
          COALESCE(catalog_config, '{}'::jsonb) AS catalog_config
        FROM sellers WHERE admin_id = $1
      `, [req.admin.id]),
      pool.query(`
        SELECT t.id, t.template_key, t.name, t.slug,
          COALESCE(t.event_type, 'pernikahan') AS default_event_type,
          t.category AS default_category,
          COALESCE(NULLIF(cat.custom_event_type, ''), t.event_type, 'pernikahan') AS event_type,
          COALESCE(NULLIF(cat.custom_category, ''), t.category, 'Classic') AS category,
          COALESCE(cat.custom_event_type, '') AS custom_event_type,
          COALESCE(cat.custom_category, '') AS custom_category,
          t.description, t.primary_color, t.accent_color, t.font_pair,
          t.base_price::float AS base_price, t.is_featured,
          COALESCE(cat.is_enabled, TRUE) AS is_enabled,
          COALESCE(cat.selling_price, t.base_price)::float AS selling_price,
          cat.self_edit_price::float AS custom_self_edit_price,
          COALESCE(cat.custom_name, '') AS custom_name,
          COALESCE(cat.custom_description, '') AS custom_description,
          COALESCE(cat.display_order, 0) AS display_order,
          (SELECT COUNT(*)::int FROM clients c WHERE c.seller_id = $1 AND c.template_id = t.id) AS seller_usage_count
        FROM invitation_templates t
        LEFT JOIN seller_template_catalog cat ON cat.template_id = t.id AND cat.seller_id = $1
        WHERE t.status = 'published'
        ORDER BY COALESCE(cat.display_order, 0) ASC, t.is_featured DESC, t.name ASC
      `, [req.admin.id])
    ]);
    const delta = Number(sellerRow.rows[0]?.self_edit_price_delta ?? 50000);
    const catalogConfig = normalizeSellerCatalogConfig(sellerRow.rows[0]?.catalog_config);
    const storefrontOut = sellerRow.rows[0]
      ? {
          ...sellerRow.rows[0],
          catalog_config: catalogConfig,
          payment_config: sanitizePartnerPaymentConfigForDashboard(sellerRow.rows[0].payment_config)
        }
      : null;
    res.json({
      storefront: storefrontOut,
      catalog_config: catalogConfig,
      event_types: INVITATION_EVENT_TYPES.map((et) => ({ value: et, label: INVITATION_EVENT_TYPE_LABELS[et] })),
      style_categories: [...INVITATION_STYLE_CATEGORIES],
      templates: templates.rows.map((t) => {
        const sellingPrice = Number(t.selling_price || 0);
        const selfEditPrice = t.custom_self_edit_price !== null && t.custom_self_edit_price !== undefined
          ? Number(t.custom_self_edit_price)
          : Math.max(0, sellingPrice + delta);
        return {
          ...t,
          event_type: normalizeEventType(t.event_type, 'pernikahan'),
          default_event_type: normalizeEventType(t.default_event_type, 'pernikahan'),
          category: normalizeStyleCategory(t.category, 'Classic'),
          default_category: normalizeStyleCategory(t.default_category, 'Classic'),
          self_edit_price: selfEditPrice,
          has_files: templateHasFiles(t.slug),
          thumbnail_url: getTemplateThumbnailUrl(FRONTEND_TEMPLATES_DIR, t.slug)
        };
      })
    });
  } catch (error) { next(error); }
});

app.put('/api/seller/catalog/:templateId', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const templateId = Number(req.params.templateId);
    const isEnabled = Boolean(req.body?.isEnabled);
    const sellingPrice = Number(req.body?.sellingPrice);
    const hasSelfEditPrice = req.body?.selfEditPrice !== undefined && req.body?.selfEditPrice !== '' && req.body?.selfEditPrice !== null;
    const selfEditPrice = hasSelfEditPrice ? Number(req.body.selfEditPrice) : null;
    const customName = String(req.body?.customName || '').trim().slice(0, 160);
    const customDescription = String(req.body?.customDescription || '').trim().slice(0, 500);
    const displayOrder = Number.isInteger(Number(req.body?.displayOrder)) ? Number(req.body.displayOrder) : 0;

    const rawEventType = String(req.body?.customEventType ?? req.body?.eventType ?? '').trim();
    const customEventType = rawEventType ? normalizeEventType(rawEventType, '') : null;
    if (rawEventType && !customEventType) {
      return res.status(400).json({ message: 'Jenis undangan tidak valid. Pilih Pernikahan, Aqiqah, atau Ulang Tahun.' });
    }

    const rawCategory = String(req.body?.customCategory ?? req.body?.category ?? '').trim();
    const customCategory = rawCategory ? normalizeStyleCategory(rawCategory, '') : null;
    if (rawCategory && !customCategory) {
      return res.status(400).json({ message: 'Kategori gaya tidak valid. Pilih Adat, Classic, Luxury, Game 2D, Game 3D, atau Religion.' });
    }

    if (!Number.isInteger(templateId) || !Number.isFinite(sellingPrice) || sellingPrice < 0
      || (selfEditPrice !== null && (!Number.isFinite(selfEditPrice) || selfEditPrice < 0))) {
      return res.status(400).json({ message: 'Pengaturan katalog template tidak valid.' });
    }
    const exists = await pool.query('SELECT id, event_type, category FROM invitation_templates WHERE id = $1 AND status = $2', [templateId, 'published']);
    if (!exists.rows[0]) return res.status(404).json({ message: 'Template tidak ditemukan.' });

    // Store NULL if matches platform default so future defaults stay clean; store explicit value when customized
    const finalEventType = customEventType && customEventType !== exists.rows[0].event_type ? customEventType : (customEventType || null);
    const finalCategory = customCategory && customCategory !== exists.rows[0].category ? customCategory : (customCategory || null);

    const { rows } = await pool.query(`
      INSERT INTO seller_template_catalog (
        seller_id, template_id, is_enabled, selling_price, self_edit_price,
        custom_name, custom_description, custom_event_type, custom_category, display_order
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (seller_id, template_id) DO UPDATE SET
        is_enabled = EXCLUDED.is_enabled,
        selling_price = EXCLUDED.selling_price,
        self_edit_price = EXCLUDED.self_edit_price,
        custom_name = EXCLUDED.custom_name,
        custom_description = EXCLUDED.custom_description,
        custom_event_type = EXCLUDED.custom_event_type,
        custom_category = EXCLUDED.custom_category,
        display_order = EXCLUDED.display_order,
        updated_at = NOW()
      RETURNING *
    `, [
      req.admin.id, templateId, isEnabled, sellingPrice, selfEditPrice,
      customName || null, customDescription || null, finalEventType, finalCategory, displayOrder
    ]);

    await writeAuditLog(req.admin.id, 'seller_catalog_updated', {
      templateId, isEnabled, sellingPrice, selfEditPrice,
      customEventType: finalEventType, customCategory: finalCategory
    });
    res.json({ catalogItem: rows[0] });
  } catch (error) { next(error); }
});

app.patch('/api/seller/catalog-config', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const rawEventTypes = Array.isArray(req.body?.enabled_event_types) ? req.body.enabled_event_types : [];
    const rawCategories = Array.isArray(req.body?.enabled_categories) ? req.body.enabled_categories : [];
    const enabledEventTypes = INVITATION_EVENT_TYPES.filter((t) => rawEventTypes.includes(t));
    const enabledCategories = INVITATION_STYLE_CATEGORIES.filter((c) => rawCategories.includes(c));
    if (!enabledEventTypes.length) {
      return res.status(400).json({ message: 'Minimal 1 jenis undangan utama harus aktif.' });
    }
    if (!enabledCategories.length) {
      return res.status(400).json({ message: 'Minimal 1 kategori gaya harus aktif.' });
    }
    const nextConfig = {
      enabled_event_types: enabledEventTypes,
      enabled_categories: enabledCategories
    };
    const { rows } = await pool.query(`
      UPDATE sellers
      SET catalog_config = $1::jsonb, updated_at = NOW()
      WHERE admin_id = $2
      RETURNING catalog_config
    `, [JSON.stringify(nextConfig), req.admin.id]);
    if (!rows[0]) return res.status(404).json({ message: 'Profil seller tidak ditemukan.' });
    await writeAuditLog(req.admin.id, 'seller_catalog_config_updated', nextConfig);
    res.json({
      catalog_config: normalizeSellerCatalogConfig(rows[0].catalog_config),
      message: 'Pengaturan kategori etalase berhasil disimpan.'
    });
  } catch (error) { next(error); }
});

app.post('/api/seller/catalog/bulk-categorize', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const templateIds = Array.isArray(req.body?.templateIds)
      ? [...new Set(req.body.templateIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0))]
      : [];
    if (!templateIds.length || templateIds.length > 250) {
      return res.status(400).json({ message: 'Pilih minimal 1 template untuk diatur massal.' });
    }
    const rawEventType = String(req.body?.eventType || '').trim();
    const rawCategory = String(req.body?.category || '').trim();
    const eventType = rawEventType ? normalizeEventType(rawEventType, '') : null;
    const category = rawCategory ? normalizeStyleCategory(rawCategory, '') : null;
    const hasEnabled = typeof req.body?.isEnabled === 'boolean';
    const isEnabledVal = hasEnabled ? req.body.isEnabled : null;

    if (rawEventType && !eventType) {
      return res.status(400).json({ message: 'Jenis undangan tidak valid.' });
    }
    if (rawCategory && !category) {
      return res.status(400).json({ message: 'Kategori gaya tidak valid.' });
    }
    if (!eventType && !category && !hasEnabled) {
      return res.status(400).json({ message: 'Pilih minimal 1 perubahan (jenis undangan, kategori gaya, atau status jual).' });
    }

    const { rows } = await pool.query(
      'SELECT id, base_price::float AS base_price FROM invitation_templates WHERE id = ANY($1::int[]) AND status = $2',
      [templateIds, 'published']
    );
    if (!rows.length) return res.status(404).json({ message: 'Template yang dipilih tidak ditemukan.' });

    for (const tpl of rows) {
      await pool.query(`
        INSERT INTO seller_template_catalog (
          seller_id, template_id, is_enabled, selling_price, custom_event_type, custom_category
        )
        VALUES ($1, $2, COALESCE($3, TRUE), $4, $5, $6)
        ON CONFLICT (seller_id, template_id) DO UPDATE SET
          is_enabled = COALESCE($3, seller_template_catalog.is_enabled),
          custom_event_type = COALESCE($5, seller_template_catalog.custom_event_type),
          custom_category = COALESCE($6, seller_template_catalog.custom_category),
          updated_at = NOW()
      `, [req.admin.id, tpl.id, isEnabledVal, tpl.base_price, eventType, category]);
    }

    await writeAuditLog(req.admin.id, 'seller_catalog_bulk_categorized', {
      count: rows.length, eventType, category, isEnabled: isEnabledVal
    });
    res.json({
      updated: rows.length,
      message: `${rows.length} template berhasil diperbarui kategorinya.`
    });
  } catch (error) { next(error); }
});

app.patch('/api/seller/storefront-profile', requireAuth, requireActiveSeller, requireResellerStorefront, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const existingRes = await pool.query('SELECT id, seller_id, logo_url, payment_config FROM sellers WHERE admin_id = $1', [req.admin.id]);
    if (!existingRes.rows[0]) return res.status(404).json({ message: 'Profil seller tidak ditemukan.' });
    const existingSeller = existingRes.rows[0];
    const prevPay = existingSeller.payment_config && typeof existingSeller.payment_config === 'object'
      ? existingSeller.payment_config
      : {};

    const whatsappNumber = String(req.body?.whatsappNumber || '').replace(/\D/g, '').slice(0, 25);
    const normalizedWa = whatsappNumber.startsWith('0') ? `62${whatsappNumber.slice(1)}` : whatsappNumber;
    const brandTagline = String(req.body?.brandTagline || '').trim().slice(0, 240);
    const brandColor = /^#[0-9a-f]{6}$/i.test(String(req.body?.brandColor || '').trim()) ? String(req.body.brandColor).trim() : '#1c1917';
    const accentColor = /^#[0-9a-f]{6}$/i.test(String(req.body?.accentColor || '').trim()) ? String(req.body.accentColor).trim() : '#d4a84f';
    const heroTitle = String(req.body?.heroTitle || '').trim().slice(0, 200);
    const aboutText = String(req.body?.aboutText || '').trim().slice(0, 1200);
    const instagramHandle = String(req.body?.instagramHandle || '').trim().replace(/^@+/, '').slice(0, 80);
    const officeAddress = String(req.body?.officeAddress || '').trim().slice(0, 240);

    let nextLogoUrl = existingSeller.logo_url || null;
    if (req.body?.logoUrl !== undefined) {
      const rawLogoUrl = String(req.body.logoUrl || '').trim().slice(0, 600);
      if (!rawLogoUrl) {
        nextLogoUrl = null;
      } else if (isInternalSellerLogoUrl(rawLogoUrl, existingSeller.seller_id) || isValidExternalHttpsUrl(rawLogoUrl)) {
        nextLogoUrl = rawLogoUrl;
      } else {
        return res.status(400).json({ message: 'Logo studio tidak valid. Unggah file logo langsung dari perangkat Anda.' });
      }
    }

    const parsedDelta = Number(req.body?.selfEditPriceDelta ?? 50000);
    const selfEditPriceDelta = Number.isFinite(parsedDelta) ? Math.max(-500000, Math.min(5000000, parsedDelta)) : 50000;

    const rawPay = req.body?.paymentConfig && typeof req.body.paymentConfig === 'object' ? req.body.paymentConfig : {};
    const qrisMode = ['pending_setup', 'partner_gateway', 'partner_qris_static'].includes(rawPay.qris_mode)
      ? rawPay.qris_mode
      : (prevPay.qris_mode || 'pending_setup');
    const qrisProvider = String(rawPay.qris_provider ?? prevPay.qris_provider ?? 'custom_qris').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40) || 'custom_qris';
    const qrisCreateEndpoint = String(rawPay.qris_create_endpoint ?? prevPay.qris_create_endpoint ?? '').trim().slice(0, 500);
    const qrisStatusEndpoint = String(rawPay.qris_status_endpoint ?? prevPay.qris_status_endpoint ?? '').trim().slice(0, 500);
    const qrisImageUrl = rawPay.qris_image_url !== undefined
      ? String(rawPay.qris_image_url || '').trim().slice(0, 600)
      : String(prevPay.qris_image_url || '').trim().slice(0, 600);
    if (qrisCreateEndpoint && !isValidExternalHttpsUrl(qrisCreateEndpoint)) {
      return res.status(400).json({ message: 'Endpoint QRIS Create harus berupa URL HTTPS publik yang valid.' });
    }
    if (qrisStatusEndpoint && !isValidExternalHttpsUrl(qrisStatusEndpoint.replace(/\{reference\}/gi, 'test'))) {
      return res.status(400).json({ message: 'Endpoint QRIS Status harus berupa URL HTTPS publik yang valid.' });
    }
    if (qrisImageUrl && !isValidExternalHttpsUrl(qrisImageUrl)) {
      return res.status(400).json({ message: 'URL gambar QRIS harus berupa URL HTTPS publik yang valid.' });
    }

    const qrisAuthScheme = ['bearer', 'x-api-key', 'basic'].includes(String(rawPay.qris_auth_scheme || '').toLowerCase())
      ? String(rawPay.qris_auth_scheme).toLowerCase()
      : (prevPay.qris_auth_scheme || 'bearer');
    const nextApiKey = String(rawPay.qris_api_key || '').trim();
    const nextWebhookSecret = String(rawPay.qris_webhook_secret || '').trim();
    const nextStaticPayload = String(rawPay.qris_static_payload || '').trim();
    if (nextStaticPayload && !nextStaticPayload.startsWith('000201')) {
      return res.status(400).json({ message: 'String EMVCo QRIS statis harus dimulai dengan "000201".' });
    }

    const paymentConfig = {
      qris_mode: qrisMode,
      qris_provider: qrisProvider,
      qris_create_endpoint: qrisCreateEndpoint,
      qris_status_endpoint: qrisStatusEndpoint,
      qris_merchant_id: String(rawPay.qris_merchant_id ?? prevPay.qris_merchant_id ?? '').trim().slice(0, 120),
      qris_auth_scheme: qrisAuthScheme,
      qris_api_key: nextApiKey ? nextApiKey.slice(0, 400) : (prevPay.qris_api_key || ''),
      qris_webhook_secret: nextWebhookSecret ? nextWebhookSecret.slice(0, 400) : (prevPay.qris_webhook_secret || ''),
      qris_static_payload: nextStaticPayload ? nextStaticPayload.slice(0, 1200) : (prevPay.qris_static_payload || ''),
      qris_image_uploaded: Boolean(prevPay.qris_image_uploaded),
      qris_image_updated_at: prevPay.qris_image_updated_at || '',
      qris_image_byte_size: Number(prevPay.qris_image_byte_size || 0),
      qris_image_mime: prevPay.qris_image_mime || '',
      qris_image_url: qrisImageUrl,
      bank_name: String(rawPay.bank_name ?? prevPay.bank_name ?? '').trim().slice(0, 80),
      bank_account_no: String(rawPay.bank_account_no ?? prevPay.bank_account_no ?? '').trim().slice(0, 60),
      bank_account_name: String(rawPay.bank_account_name ?? prevPay.bank_account_name ?? '').trim().slice(0, 120),
      payment_note: String(rawPay.payment_note ?? prevPay.payment_note ?? '').trim().slice(0, 300)
    };

    const { rows } = await pool.query(`
      UPDATE sellers
      SET whatsapp_number = $1, brand_tagline = $2, brand_color = $3, accent_color = $4,
          hero_title = $5, about_text = $6, instagram_handle = $7, office_address = $8,
          logo_url = $9, self_edit_price_delta = $10, payment_config = $11::jsonb, updated_at = NOW()
      WHERE admin_id = $12
      RETURNING seller_id, seller_name, seller_domain, whatsapp_number, brand_tagline,
        brand_color, accent_color, hero_title, about_text, instagram_handle, office_address,
        logo_url,
        COALESCE((SELECT byte_size FROM seller_media_assets sma WHERE sma.seller_row_id = sellers.id AND sma.asset_kind = 'logo'), 0)::int AS logo_byte_size,
        self_edit_price_delta::float AS self_edit_price_delta, payment_config
    `, [
      normalizedWa || null, brandTagline || null, brandColor, accentColor,
      heroTitle || null, aboutText || null, instagramHandle || null, officeAddress || null,
      nextLogoUrl, selfEditPriceDelta, JSON.stringify(paymentConfig), req.admin.id
    ]);
    if (!rows[0]) return res.status(404).json({ message: 'Profil seller tidak ditemukan.' });
    await writeAuditLog(req.admin.id, 'seller_storefront_updated', { qrisMode });
    res.json({
      storefront: {
        ...rows[0],
        payment_config: sanitizePartnerPaymentConfigForDashboard(rows[0].payment_config)
      }
    });
  } catch (error) { next(error); }
});

async function fetchSellerStorefrontSummary(adminId) {
  const { rows } = await pool.query(`
    SELECT seller_id, seller_name, seller_domain, whatsapp_number, brand_tagline,
      brand_color, accent_color, hero_title, about_text, instagram_handle, office_address,
      logo_url,
      COALESCE((SELECT byte_size FROM seller_media_assets sma WHERE sma.seller_row_id = sellers.id AND sma.asset_kind = 'logo'), 0)::int AS logo_byte_size,
      self_edit_price_delta::float AS self_edit_price_delta,
      COALESCE(partner_type, 'reseller') AS partner_type,
      COALESCE(payment_config, '{}'::jsonb) AS payment_config,
      COALESCE(catalog_config, '{}'::jsonb) AS catalog_config
    FROM sellers WHERE admin_id = $1
  `, [adminId]);
  if (!rows[0]) return null;
  return {
    ...rows[0],
    catalog_config: normalizeSellerCatalogConfig(rows[0].catalog_config),
    payment_config: sanitizePartnerPaymentConfigForDashboard(rows[0].payment_config)
  };
}

app.post('/api/seller/assets/logo', requireAuth, requireActiveSeller, requireResellerStorefront, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    let media;
    try {
      media = parseSellerMediaUpload('logo', req.body || {});
    } catch (err) {
      if (err instanceof SellerMediaError) return res.status(err.status).json({ message: err.message });
      throw err;
    }

    const sellerRes = await pool.query('SELECT id, seller_id FROM sellers WHERE admin_id = $1', [req.admin.id]);
    const seller = sellerRes.rows[0];
    if (!seller) return res.status(404).json({ message: 'Profil seller tidak ditemukan.' });

    const logoUrl = buildSellerLogoPublicUrl(seller.seller_id, Date.now());
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`
        INSERT INTO seller_media_assets (seller_row_id, asset_kind, original_name, mime_type, byte_size, file_data, updated_at)
        VALUES ($1, 'logo', $2, $3, $4, $5, NOW())
        ON CONFLICT (seller_row_id, asset_kind) DO UPDATE
          SET original_name = EXCLUDED.original_name,
              mime_type = EXCLUDED.mime_type,
              byte_size = EXCLUDED.byte_size,
              file_data = EXCLUDED.file_data,
              updated_at = NOW()
      `, [seller.id, media.originalName, media.mimeType, media.byteSize, media.fileData]);
      await client.query('UPDATE sellers SET logo_url = $1, updated_at = NOW() WHERE id = $2', [logoUrl, seller.id]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    await writeAuditLog(req.admin.id, 'seller_logo_uploaded', { byteSize: media.byteSize, mimeType: media.mimeType });
    const storefront = await fetchSellerStorefrontSummary(req.admin.id);
    return res.status(201).json({
      logo_url: logoUrl,
      byte_size: media.byteSize,
      mime_type: media.mimeType,
      storefront
    });
  } catch (error) { next(error); }
});

app.delete('/api/seller/assets/logo', requireAuth, requireActiveSeller, requireResellerStorefront, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const sellerRes = await pool.query('SELECT id FROM sellers WHERE admin_id = $1', [req.admin.id]);
    const seller = sellerRes.rows[0];
    if (!seller) return res.status(404).json({ message: 'Profil seller tidak ditemukan.' });

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("DELETE FROM seller_media_assets WHERE seller_row_id = $1 AND asset_kind = 'logo'", [seller.id]);
      await client.query('UPDATE sellers SET logo_url = NULL, updated_at = NOW() WHERE id = $1', [seller.id]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    await writeAuditLog(req.admin.id, 'seller_logo_deleted');
    const storefront = await fetchSellerStorefrontSummary(req.admin.id);
    return res.json({ logo_url: '', storefront });
  } catch (error) { next(error); }
});

app.get('/api/seller/assets/qris', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT a.mime_type, a.file_data
      FROM seller_media_assets a
      JOIN sellers s ON s.id = a.seller_row_id
      WHERE s.admin_id = $1 AND a.asset_kind = 'qris_manual'
      LIMIT 1
    `, [req.admin.id]);
    const asset = rows[0];
    if (!asset) return res.status(404).json({ message: 'Belum ada gambar QRIS manual yang diunggah.' });
    res.setHeader('Content-Type', asset.mime_type);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    return res.send(asset.file_data);
  } catch (error) { next(error); }
});

app.post('/api/seller/assets/qris', requireAuth, requireActiveSeller, requireResellerStorefront, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    let media;
    try {
      media = parseSellerMediaUpload('qris_manual', req.body || {});
    } catch (err) {
      if (err instanceof SellerMediaError) return res.status(err.status).json({ message: err.message });
      throw err;
    }

    const sellerRes = await pool.query('SELECT id, payment_config FROM sellers WHERE admin_id = $1', [req.admin.id]);
    const seller = sellerRes.rows[0];
    if (!seller) return res.status(404).json({ message: 'Profil seller tidak ditemukan.' });

    const prevPay = seller.payment_config && typeof seller.payment_config === 'object' ? seller.payment_config : {};
    const updatedAtIso = new Date().toISOString();
    const nextPay = {
      ...prevPay,
      qris_mode: prevPay.qris_mode === 'partner_gateway' ? 'partner_gateway' : 'partner_qris_static',
      qris_image_uploaded: true,
      qris_image_updated_at: updatedAtIso,
      qris_image_byte_size: media.byteSize,
      qris_image_mime: media.mimeType,
      qris_image_url: ''
    };

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`
        INSERT INTO seller_media_assets (seller_row_id, asset_kind, original_name, mime_type, byte_size, file_data, updated_at)
        VALUES ($1, 'qris_manual', $2, $3, $4, $5, NOW())
        ON CONFLICT (seller_row_id, asset_kind) DO UPDATE
          SET original_name = EXCLUDED.original_name,
              mime_type = EXCLUDED.mime_type,
              byte_size = EXCLUDED.byte_size,
              file_data = EXCLUDED.file_data,
              updated_at = NOW()
      `, [seller.id, media.originalName, media.mimeType, media.byteSize, media.fileData]);
      await client.query('UPDATE sellers SET payment_config = $1::jsonb, updated_at = NOW() WHERE id = $2', [JSON.stringify(nextPay), seller.id]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    await writeAuditLog(req.admin.id, 'seller_qris_manual_uploaded', { byteSize: media.byteSize, mimeType: media.mimeType });
    const storefront = await fetchSellerStorefrontSummary(req.admin.id);
    return res.status(201).json({
      has_qris_image: true,
      byte_size: media.byteSize,
      mime_type: media.mimeType,
      updated_at: updatedAtIso,
      storefront
    });
  } catch (error) { next(error); }
});

app.delete('/api/seller/assets/qris', requireAuth, requireActiveSeller, requireResellerStorefront, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const sellerRes = await pool.query('SELECT id, payment_config FROM sellers WHERE admin_id = $1', [req.admin.id]);
    const seller = sellerRes.rows[0];
    if (!seller) return res.status(404).json({ message: 'Profil seller tidak ditemukan.' });

    const prevPay = seller.payment_config && typeof seller.payment_config === 'object' ? seller.payment_config : {};
    const nextPay = {
      ...prevPay,
      qris_image_uploaded: false,
      qris_image_updated_at: '',
      qris_image_byte_size: 0,
      qris_image_mime: '',
      qris_image_url: ''
    };

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("DELETE FROM seller_media_assets WHERE seller_row_id = $1 AND asset_kind = 'qris_manual'", [seller.id]);
      await client.query('UPDATE sellers SET payment_config = $1::jsonb, updated_at = NOW() WHERE id = $2', [JSON.stringify(nextPay), seller.id]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    await writeAuditLog(req.admin.id, 'seller_qris_manual_deleted');
    const storefront = await fetchSellerStorefrontSummary(req.admin.id);
    return res.json({ has_qris_image: false, storefront });
  } catch (error) { next(error); }
});

app.get('/api/seller/checkout-transactions', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT pt.id, pt.order_ref, pt.package_tier, pt.couple_names, pt.buyer_name, pt.buyer_phone,
        pt.event_date, pt.notes, pt.base_amount::float AS base_amount, pt.tier_adjustment::float AS tier_adjustment,
        pt.unique_code, pt.total_amount::float AS total_amount, pt.payment_method, pt.gateway_provider,
        pt.payment_proof_name, (pt.payment_proof_base64 IS NOT NULL) AS has_proof,
        pt.status, pt.expires_at, pt.paid_at, pt.created_client_id, pt.created_at,
        t.name AS template_name, a.email AS client_email
      FROM payment_transactions pt
      JOIN invitation_templates t ON t.id = pt.template_id
      LEFT JOIN admins a ON a.id = pt.client_admin_id
      WHERE pt.seller_id = $1
      ORDER BY (pt.status = 'awaiting_verification') DESC, (pt.status = 'pending') DESC, pt.created_at DESC
      LIMIT 60
    `, [req.admin.id]);
    res.json({ transactions: rows });
  } catch (error) { next(error); }
});

app.get('/api/seller/checkout-transactions/:id/proof', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'ID transaksi tidak valid.' });
    const { rows } = await pool.query(
      'SELECT payment_proof_base64, payment_proof_name FROM payment_transactions WHERE id = $1 AND seller_id = $2',
      [id, req.admin.id]
    );
    if (!rows[0]?.payment_proof_base64) return res.status(404).json({ message: 'Bukti transfer belum diunggah.' });
    res.json({ proof: rows[0].payment_proof_base64, name: rows[0].payment_proof_name });
  } catch (error) { next(error); }
});

app.post('/api/seller/checkout-transactions/:id/confirm', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  const connection = await pool.connect();
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'ID transaksi tidak valid.' });
    await connection.query('BEGIN');
    const txRes = await connection.query(
      'SELECT * FROM payment_transactions WHERE id = $1 AND seller_id = $2 FOR UPDATE',
      [id, req.admin.id]
    );
    const tx = txRes.rows[0];
    if (!tx) { await connection.query('ROLLBACK'); return res.status(404).json({ message: 'Transaksi tidak ditemukan.' }); }
    const fulfilled = await fulfillPaidTransaction(connection, tx);
    await connection.query('COMMIT');
    await writeAuditLog(req.admin.id, 'seller_confirmed_checkout_payment', { orderRef: tx.order_ref, clientId: fulfilled.client_id });
    res.json({ message: `Pembayaran ${tx.order_ref} dikonfirmasi lunas! Undangan & akun klien otomatis aktif.`, fulfillment: fulfilled });
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    connection.release();
  }
});

app.post('/api/seller/checkout-transactions/:id/cancel', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'ID transaksi tidak valid.' });
    const { rows } = await pool.query(
      "UPDATE payment_transactions SET status = 'cancelled', updated_at = NOW() WHERE id = $1 AND seller_id = $2 AND status IN ('pending', 'awaiting_verification') RETURNING id, order_ref",
      [id, req.admin.id]
    );
    if (!rows[0]) return res.status(404).json({ message: 'Transaksi tidak ditemukan atau tidak bisa dibatalkan.' });
    res.json({ message: `Transaksi ${rows[0].order_ref} dibatalkan.` });
  } catch (error) { next(error); }
});

app.get('/api/seller/storefront-orders', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT o.*, t.name AS template_name, t.slug AS template_slug
      FROM storefront_orders o
      LEFT JOIN invitation_templates t ON t.id = o.template_id
      WHERE o.seller_id = $1
      ORDER BY (o.status = 'new') DESC, o.created_at DESC
      LIMIT 60
    `, [req.admin.id]);
    res.json({ orders: rows });
  } catch (error) { next(error); }
});

app.post('/api/seller/storefront-orders/:id/convert', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  const connection = await pool.connect();
  try {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId)) return res.status(400).json({ message: 'ID pesanan tidak valid.' });
    await connection.query('BEGIN');
    const orderRes = await connection.query(`
      SELECT o.*, t.name AS template_name, t.design_data
      FROM storefront_orders o
      LEFT JOIN invitation_templates t ON t.id = o.template_id
      WHERE o.id = $1 AND o.seller_id = $2 FOR UPDATE OF o
    `, [orderId, req.admin.id]);
    const order = orderRes.rows[0];
    if (!order) { await connection.query('ROLLBACK'); return res.status(404).json({ message: 'Pesanan etalase tidak ditemukan.' }); }
    if (order.status === 'converted' && order.converted_client_id) {
      await connection.query('ROLLBACK');
      return res.status(409).json({ message: 'Pesanan ini sudah dikonversi menjadi klien.' });
    }

    const clientCode = `ORD-${String(order.id).padStart(4, '0')}`;
    const sellerRowId = req.sellerWorkspace?.seller_row_id || null;
    const deadline = order.event_date || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const insertedClient = await connection.query(`
      INSERT INTO clients (
        seller_id, seller_profile_id, client_code, company_name, contact_name, email, phone,
        project_name, revenue, currency, deadline, status, payment_method, template_id
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'IDR',$10,'active','cash',$11)
      RETURNING *
    `, [
      req.admin.id, sellerRowId, clientCode, order.couple_names, order.buyer_name,
      order.buyer_email, order.buyer_phone, `Undangan — ${order.template_name || 'Custom'}`,
      order.quoted_price || 0, deadline, order.template_id
    ]);
    const newClient = insertedClient.rows[0];
    await connection.query('INSERT INTO client_wallets (client_id) VALUES ($1)', [newClient.id]);

    if (order.template_id) {
      const publicSlug = `${slugifyText(order.couple_names, 'undangan')}-${newClient.id}`;
      await connection.query(`
        INSERT INTO client_template_workspaces (client_id, seller_id, template_id, public_slug, invitation_title, design_data, status)
        VALUES ($1,$2,$3,$4,$5,$6::jsonb,'in_progress')
      `, [newClient.id, req.admin.id, order.template_id, publicSlug, order.couple_names, JSON.stringify(order.design_data || {})]);
    }

    await connection.query(
      "UPDATE storefront_orders SET status = 'converted', converted_client_id = $1, updated_at = NOW() WHERE id = $2",
      [newClient.id, order.id]
    );
    await connection.query('COMMIT');
    await writeAuditLog(req.admin.id, 'storefront_order_converted', { orderId: order.id, clientId: newClient.id });
    res.status(201).json({ client: newClient, message: `Pesanan #${order.id} diterima dan dibuatkan workspace klien!` });
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    connection.release();
  }
});

app.patch('/api/seller/storefront-orders/:id', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const orderId = Number(req.params.id);
    const status = String(req.body?.status || '');
    if (!Number.isInteger(orderId) || !['new', 'rejected'].includes(status)) {
      return res.status(400).json({ message: 'Status pesanan tidak valid.' });
    }
    const { rows } = await pool.query(
      'UPDATE storefront_orders SET status = $1, updated_at = NOW() WHERE id = $2 AND seller_id = $3 RETURNING *',
      [status, orderId, req.admin.id]
    );
    if (!rows[0]) return res.status(404).json({ message: 'Pesanan tidak ditemukan.' });
    res.json({ order: rows[0] });
  } catch (error) { next(error); }
});

app.get('/api/client-templates', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    await syncTemplatesFromDisk(FRONTEND_TEMPLATES_DIR);
    const { rows } = await pool.query(`
      SELECT t.id, t.template_key,
        COALESCE(NULLIF(cat.custom_name, ''), t.name) AS name,
        t.slug, t.category,
        COALESCE(cat.selling_price, t.base_price)::float AS selling_price
      FROM invitation_templates t
      LEFT JOIN seller_template_catalog cat ON cat.template_id = t.id AND cat.seller_id = $1
      WHERE t.status = 'published' AND COALESCE(cat.is_enabled, TRUE) = TRUE
      ORDER BY COALESCE(cat.display_order, 0) ASC, t.is_featured DESC, t.name ASC
    `, [req.admin.id]);
    res.json({ templates: rows });
  } catch (error) { next(error); }
});

// =============================================================================
// CLIENT WORKSPACES, PUBLISHING, REVISIONS, GUESTS & RSVPS
// =============================================================================
app.get('/api/client-workspace', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT c.id AS client_id, c.company_name, c.client_code, c.deadline, c.status AS client_status,
        c.created_at AS client_created_at,
        t.id AS template_id, t.name AS template_name, t.slug AS template_slug,
        COALESCE(w.status, 'pending') AS workspace_status, w.updated_at AS workspace_updated_at,
        w.public_slug, w.invitation_title, COALESCE(w.is_published, FALSE) AS is_published,
        COALESCE(w.allow_client_edit, FALSE) AS allow_client_edit,
        w.published_at, w.expires_at, COALESCE(w.created_at, c.created_at) AS workspace_created_at,
        COALESCE(w.view_count, 0)::int AS view_count,
        (SELECT COUNT(*)::int FROM invitation_guests g WHERE g.client_id = c.id) AS guest_count,
        (SELECT COUNT(*)::int FROM invitation_rsvps r WHERE r.client_id = c.id) AS rsvp_count
      FROM clients c
      JOIN invitation_templates t ON t.id = c.template_id
      LEFT JOIN client_template_workspaces w ON w.client_id = c.id
      WHERE c.seller_id = $1
      ORDER BY (COALESCE(w.status, 'pending') = 'completed') ASC, c.deadline NULLS LAST, c.created_at DESC
    `, [req.admin.id]);
    const enriched = rows.map((row) => ({ ...row, ...computeInvitationExpiryMeta(row) }));
    const tasks = enriched.filter((row) => row.client_status !== 'completed' && row.workspace_status !== 'completed');
    const completed = enriched.filter((row) => row.client_status === 'completed' || row.workspace_status === 'completed');
    res.json({ tasks, completed });
  } catch (error) { next(error); }
});

app.get('/api/client-workspace/:clientId/export', requireAuth, requireActiveSeller, requirePermission('clients.view'), (req, res, next) => (
  handleInvitationExport(req, res, next, { clientId: Number(req.params.clientId), sellerAdminId: req.admin.id })
));

app.post('/api/client-workspace/:clientId/extend-expiry', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const days = Math.max(1, Math.min(365, Number(req.body?.days || INVITATION_LIFETIME_DAYS)));
    if (!Number.isInteger(clientId)) return res.status(400).json({ message: 'ID klien tidak valid.' });

    const { rows } = await pool.query(`
      UPDATE client_template_workspaces w
      SET expires_at = GREATEST(NOW(), COALESCE(w.expires_at, NOW())) + make_interval(days => $1),
          expired_cleaned_at = NULL,
          updated_at = NOW()
      WHERE w.client_id = $2 AND w.seller_id = $3
      RETURNING w.client_id, w.public_slug, w.is_published, w.published_at, w.expires_at
    `, [days, clientId, req.admin.id]);

    if (!rows[0]) return res.status(404).json({ message: 'Workspace klien belum dibuat. Klik Kerjakan di Studio terlebih dahulu.' });
    await writeAuditLog(req.admin.id, 'client_workspace_expiry_extended', { clientId, days, expires_at: rows[0].expires_at });
    res.json({
      message: `Masa aktif undangan diperpanjang +${days} hari.`,
      workspace: { ...rows[0], ...computeInvitationExpiryMeta(rows[0]) }
    });
  } catch (error) { next(error); }
});

app.post('/api/client-workspace/:clientId/start', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    if (!Number.isInteger(clientId)) return res.status(400).json({ message: 'ID klien tidak valid.' });
    const clientInfo = await pool.query(`
      SELECT c.id, c.company_name, c.template_id, t.slug AS template_slug, t.name AS template_name, t.design_data
      FROM clients c
      JOIN invitation_templates t ON t.id = c.template_id
      WHERE c.id = $1 AND c.seller_id = $2
    `, [clientId, req.admin.id]);
    const info = clientInfo.rows[0];
    if (!info) return res.status(404).json({ message: 'Klien dengan template belum ditemukan.' });

    const defaultSlug = `${slugifyText(info.company_name, 'undangan')}-${clientId}`;
    await pool.query(`
      INSERT INTO client_template_workspaces (client_id, seller_id, template_id, public_slug, invitation_title, design_data, status, expires_at)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'in_progress', NOW() + make_interval(days => $7))
      ON CONFLICT (client_id) DO UPDATE SET
        template_id = EXCLUDED.template_id,
        public_slug = COALESCE(client_template_workspaces.public_slug, EXCLUDED.public_slug),
        invitation_title = COALESCE(client_template_workspaces.invitation_title, EXCLUDED.invitation_title),
        expires_at = COALESCE(client_template_workspaces.expires_at, EXCLUDED.expires_at),
        status = 'in_progress',
        completed_at = NULL,
        updated_at = NOW()
    `, [clientId, req.admin.id, info.template_id, defaultSlug, info.company_name, JSON.stringify(info.design_data || {}), INVITATION_LIFETIME_DAYS]);

    const { rows } = await pool.query(`
      SELECT w.client_id, w.status, w.public_slug, w.invitation_title, w.is_published, w.expires_at,
        c.company_name, t.name AS template_name, t.slug AS template_slug
      FROM client_template_workspaces w
      JOIN clients c ON c.id = w.client_id
      JOIN invitation_templates t ON t.id = w.template_id
      WHERE w.client_id = $1 AND w.seller_id = $2
    `, [clientId, req.admin.id]);
    await writeAuditLog(req.admin.id, 'client_workspace_started', { clientId });
    res.status(201).json({ workspace: rows[0], editorPath: `templates/${rows[0].template_slug}/index.html?edit=1&clientId=${clientId}` });
  } catch (error) { next(error); }
});

app.get('/api/client-workspace/:clientId/meta', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    if (!Number.isInteger(clientId)) return res.status(400).json({ message: 'ID klien tidak valid.' });
    const { rows } = await pool.query(`
      SELECT w.client_id, w.public_slug, w.invitation_title, w.is_published, COALESCE(w.allow_client_edit, FALSE) AS allow_client_edit, w.published_at, w.view_count,
        w.status, w.asset_data, c.company_name, c.client_code,
        t.name AS template_name, t.slug AS template_slug
      FROM client_template_workspaces w
      JOIN clients c ON c.id = w.client_id
      JOIN invitation_templates t ON t.id = w.template_id
      WHERE w.client_id = $1 AND w.seller_id = $2
    `, [clientId, req.admin.id]);
    if (!rows[0]) return res.status(404).json({ message: 'Workspace klien tidak ditemukan.' });
    res.json({ workspace: rows[0] });
  } catch (error) { next(error); }
});

app.get('/api/client-workspace/:clientId/design', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const { rows } = await pool.query(`
      SELECT w.design_data, w.public_slug, w.invitation_title, w.is_published, w.asset_data,
        c.company_name, t.name AS template_name, t.slug AS template_slug
      FROM client_template_workspaces w
      JOIN clients c ON c.id = w.client_id
      JOIN invitation_templates t ON t.id = w.template_id
      WHERE w.client_id = $1 AND w.seller_id = $2 AND c.seller_id = $2
    `, [clientId, req.admin.id]);
    if (!rows[0]) return res.status(404).json({ message: 'Workspace klien tidak ditemukan.' });
    res.json({
      design: rows[0].design_data || {},
      meta: {
        client_id: clientId,
        company_name: rows[0].company_name,
        public_slug: rows[0].public_slug,
        invitation_title: rows[0].invitation_title || rows[0].company_name,
        is_published: rows[0].is_published,
        template_name: rows[0].template_name,
        template_slug: rows[0].template_slug,
        assets: rows[0].asset_data || {}
      }
    });
  } catch (error) { next(error); }
});

app.put('/api/client-workspace/:clientId/design', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const serialized = JSON.stringify(req.body?.design);
    const label = String(req.body?.label || 'Simpan desain').trim();
    if (!Number.isInteger(clientId) || !serialized || Array.isArray(req.body?.design) || serialized.length > 5_500_000) {
      return res.status(400).json({ message: 'Data desain tidak valid atau terlalu besar.' });
    }
    const { rows } = await pool.query(`
      UPDATE client_template_workspaces w
      SET design_data = $1::jsonb, updated_at = NOW()
      FROM clients c
      WHERE w.client_id = $2 AND w.seller_id = $3 AND c.id = w.client_id AND c.seller_id = $3
      RETURNING w.client_id
    `, [serialized, clientId, req.admin.id]);
    if (!rows[0]) return res.status(404).json({ message: 'Workspace klien tidak ditemukan.' });
    if (!req.body?.silent) {
      await saveDesignRevision({ scope: 'workspace', clientId, savedBy: req.admin.id, label, designJson: serialized });
    }
    await writeAuditLog(req.admin.id, 'client_workspace_design_updated', { clientId });
    res.json({ message: 'Desain klien tersimpan.' });
  } catch (error) { next(error); }
});

app.put('/api/client-workspace/:clientId/publish', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const rawSlug = String(req.body?.publicSlug || '').trim().toLowerCase();
    const publicSlug = slugifyText(rawSlug, `undangan-${clientId}`);
    const invitationTitle = String(req.body?.invitationTitle || '').trim().slice(0, 180);
    const isPublished = Boolean(req.body?.isPublished);

    if (!Number.isInteger(clientId) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(publicSlug)) {
      return res.status(400).json({ message: 'Slug publik hanya boleh huruf kecil, angka, dan tanda hubung (-).' });
    }

    const { rows } = await pool.query(`
      UPDATE client_template_workspaces w
      SET public_slug = $1,
          invitation_title = COALESCE(NULLIF($2, ''), w.invitation_title),
          is_published = $3,
          published_at = CASE WHEN $3 THEN COALESCE(w.published_at, NOW()) ELSE w.published_at END,
          expires_at = CASE
            WHEN $3 AND (w.expires_at IS NULL OR w.expires_at <= NOW() OR w.published_at IS NULL)
              THEN NOW() + make_interval(days => $6)
            ELSE w.expires_at
          END,
          expired_cleaned_at = CASE WHEN $3 THEN NULL ELSE w.expired_cleaned_at END,
          updated_at = NOW()
      FROM invitation_templates t
      WHERE w.client_id = $4 AND w.seller_id = $5 AND t.id = w.template_id
      RETURNING w.client_id, w.public_slug, w.invitation_title, w.is_published, w.published_at, w.expires_at, t.slug AS template_slug
    `, [publicSlug, invitationTitle, isPublished, clientId, req.admin.id, INVITATION_LIFETIME_DAYS]);

    if (!rows[0]) return res.status(404).json({ message: 'Workspace klien tidak ditemukan.' });
    await writeAuditLog(req.admin.id, 'client_workspace_published', { clientId, publicSlug, isPublished });
    res.json({
      workspace: rows[0],
      publicPath: `templates/${rows[0].template_slug}/index.html?invitation=${encodeURIComponent(rows[0].public_slug)}`
    });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ message: 'Slug undangan ini sudah dipakai undangan lain. Pilih nama slug lain.' });
    next(error);
  }
});

app.get('/api/client-workspace/:clientId/revisions', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const { rows } = await pool.query(`
      SELECT r.id, r.label, r.created_at, a.display_name AS saved_by_name
      FROM design_revisions r
      JOIN client_template_workspaces w ON w.client_id = r.client_id
      LEFT JOIN admins a ON a.id = r.saved_by
      WHERE r.scope = 'workspace' AND r.client_id = $1 AND w.seller_id = $2
      ORDER BY r.created_at DESC LIMIT 20
    `, [clientId, req.admin.id]);
    res.json({ revisions: rows });
  } catch (error) { next(error); }
});

app.post('/api/client-workspace/:clientId/revisions/:revId/restore', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const revId = Number(req.params.revId);
    if (!Number.isInteger(clientId) || !Number.isInteger(revId)) return res.status(400).json({ message: 'Parameter revisi tidak valid.' });
    const rev = await pool.query(`
      SELECT r.design_data
      FROM design_revisions r
      JOIN client_template_workspaces w ON w.client_id = r.client_id
      WHERE r.id = $1 AND r.scope = 'workspace' AND r.client_id = $2 AND w.seller_id = $3
    `, [revId, clientId, req.admin.id]);
    if (!rev.rows[0]) return res.status(404).json({ message: 'Revisi tidak ditemukan.' });
    await pool.query(
      'UPDATE client_template_workspaces SET design_data = $1::jsonb, updated_at = NOW() WHERE client_id = $2 AND seller_id = $3',
      [JSON.stringify(rev.rows[0].design_data), clientId, req.admin.id]
    );
    res.json({ design: rev.rows[0].design_data, message: 'Versi desain klien dipulihkan.' });
  } catch (error) { next(error); }
});

app.get('/api/client-workspace/:clientId/assets', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    if (!Number.isInteger(clientId)) return res.status(400).json({ message: 'ID klien tidak valid.' });
    const { rows } = await pool.query(
      'SELECT asset_data FROM client_template_workspaces WHERE client_id = $1 AND seller_id = $2',
      [clientId, req.admin.id]
    );
    if (!rows[0]) return res.status(404).json({ message: 'Workspace klien tidak ditemukan.' });
    res.json({ assets: rows[0].asset_data || {} });
  } catch (error) { next(error); }
});

app.put('/api/client-workspace/:clientId/assets', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const externalBacksound = req.body?.externalBacksound ? parseExternalBacksound(req.body.externalBacksound) : null;
    const hasPreset = req.body?.backsoundPreset !== undefined;
    const presetId = (!externalBacksound && hasPreset && req.body.backsoundPreset) ? String(req.body.backsoundPreset).trim() : null;
    if (presetId && !(await findMusicTrackById(presetId))) {
      return res.status(400).json({ message: 'Musik perpustakaan tidak ditemukan.' });
    }
    const backsoundUploadId = (req.body?.backsoundUploadId === null || req.body?.backsoundUploadId === undefined || presetId || externalBacksound)
      ? null
      : Number(req.body.backsoundUploadId);
    if (!Number.isInteger(clientId) || (backsoundUploadId !== null && !Number.isInteger(backsoundUploadId))) {
      return res.status(400).json({ message: 'Data backsound tidak valid.' });
    }
    if (backsoundUploadId !== null) {
      const upload = await pool.query(
        "SELECT id FROM workspace_uploads WHERE id = $1 AND seller_id = $2 AND client_id = $3 AND file_type = 'music'",
        [backsoundUploadId, req.admin.id, clientId]
      );
      if (!upload.rows[0]) return res.status(404).json({ message: 'File musik tidak ditemukan pada workspace klien ini.' });
    }
    const current = await pool.query(
      'SELECT asset_data FROM client_template_workspaces WHERE client_id = $1 AND seller_id = $2',
      [clientId, req.admin.id]
    );
    if (!current.rows[0]) return res.status(404).json({ message: 'Workspace klien tidak ditemukan.' });
    const nextAssets = { ...(current.rows[0].asset_data || {}) };
    if (externalBacksound) {
      nextAssets.backsound_external = externalBacksound;
      delete nextAssets.backsound_preset;
      delete nextAssets.backsound_upload_id;
    } else if (presetId) {
      nextAssets.backsound_preset = presetId;
      delete nextAssets.backsound_upload_id;
      delete nextAssets.backsound_external;
    } else if (backsoundUploadId !== null) {
      nextAssets.backsound_upload_id = backsoundUploadId;
      delete nextAssets.backsound_preset;
      delete nextAssets.backsound_external;
    } else {
      delete nextAssets.backsound_upload_id;
      delete nextAssets.backsound_preset;
      delete nextAssets.backsound_external;
    }
    const { rows } = await pool.query(
      'UPDATE client_template_workspaces SET asset_data = $1::jsonb, updated_at = NOW() WHERE client_id = $2 AND seller_id = $3 RETURNING asset_data',
      [JSON.stringify(nextAssets), clientId, req.admin.id]
    );
    await writeAuditLog(req.admin.id, 'workspace_backsound_updated', {
      clientId,
      uploadId: backsoundUploadId,
      presetId,
      externalProvider: externalBacksound?.provider || null
    });
    res.json({ assets: rows[0].asset_data });
  } catch (error) { next(error); }
});

app.patch('/api/client-workspace/:clientId', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const hasStatus = req.body?.status !== undefined;
    const hasAllowClientEdit = typeof req.body?.allowClientEdit === 'boolean';
    const status = hasStatus ? String(req.body.status || '') : null;
    if (!Number.isInteger(clientId) || (!hasStatus && !hasAllowClientEdit) || (hasStatus && !['completed', 'in_progress'].includes(status))) {
      return res.status(400).json({ message: 'Pembaruan workspace tidak valid.' });
    }

    if (hasAllowClientEdit) {
      const clientInfo = await pool.query(`
        SELECT c.id, c.company_name, c.template_id, t.design_data
        FROM clients c
        JOIN invitation_templates t ON t.id = c.template_id
        WHERE c.id = $1 AND c.seller_id = $2
      `, [clientId, req.admin.id]);
      if (!clientInfo.rows[0]) return res.status(404).json({ message: 'Klien dengan template belum ditemukan.' });
      const info = clientInfo.rows[0];
      const defaultSlug = `${slugifyText(info.company_name, 'undangan')}-${clientId}`;
      await pool.query(`
        INSERT INTO client_template_workspaces (client_id, seller_id, template_id, public_slug, invitation_title, design_data, allow_client_edit, status)
        VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, 'in_progress')
        ON CONFLICT (client_id) DO UPDATE SET
          allow_client_edit = EXCLUDED.allow_client_edit,
          updated_at = NOW()
      `, [clientId, req.admin.id, info.template_id, defaultSlug, info.company_name, JSON.stringify(info.design_data || {}), req.body.allowClientEdit]);
      await writeAuditLog(req.admin.id, 'client_workspace_self_edit_toggled', { clientId, allowClientEdit: req.body.allowClientEdit });
    }

    if (hasStatus) {
      const { rows } = await pool.query(`
        UPDATE client_template_workspaces
        SET status = $1,
            completed_at = CASE WHEN $1 = 'completed' THEN NOW() ELSE NULL END,
            updated_at = NOW()
        WHERE client_id = $2 AND seller_id = $3
        RETURNING client_id, status, allow_client_edit
      `, [status, clientId, req.admin.id]);
      if (!rows[0]) return res.status(404).json({ message: 'Workspace klien tidak ditemukan.' });
      await writeAuditLog(req.admin.id, status === 'completed' ? 'client_workspace_completed' : 'client_workspace_reopened', { clientId });
      return res.json({ workspace: rows[0], message: status === 'completed' ? 'Tugas klien ditandai selesai.' : 'Workspace dibuka kembali.' });
    }

    const updated = await pool.query(
      'SELECT client_id, status, allow_client_edit FROM client_template_workspaces WHERE client_id = $1 AND seller_id = $2',
      [clientId, req.admin.id]
    );
    return res.json({
      workspace: updated.rows[0],
      message: req.body.allowClientEdit ? 'Klien kini diizinkan mengedit desain undangannya sendiri.' : 'Akses edit mandiri klien dinonaktifkan.'
    });
  } catch (error) { next(error); }
});

app.get('/api/client-workspace/:clientId/guests', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const owner = await pool.query(`
      SELECT c.id, c.company_name, c.template_id, COALESCE(w.share_config, '{}'::jsonb) AS share_config
      FROM clients c
      LEFT JOIN client_template_workspaces w ON w.client_id = c.id
      WHERE c.id = $1 AND c.seller_id = $2
    `, [clientId, req.admin.id]);
    if (!owner.rows[0]) return res.status(404).json({ message: 'Klien tidak ditemukan.' });
    const [guests, rsvps] = await Promise.all([
      pool.query('SELECT id, salutation, guest_name, guest_group, phone, max_pax, sent_status, sent_at, checkin_code, checked_in_at, checked_in_pax, notes, created_at FROM invitation_guests WHERE client_id = $1 ORDER BY created_at DESC', [clientId]),
      pool.query('SELECT id, guest_name, attendance, guest_count, message, created_at FROM invitation_rsvps WHERE client_id = $1 ORDER BY created_at DESC', [clientId])
    ]);
    res.json({ guests: guests.rows, rsvps: rsvps.rows, shareConfig: owner.rows[0].share_config || {} });
  } catch (error) { next(error); }
});

app.put('/api/client-workspace/:clientId/share-config', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const owner = await pool.query('SELECT id, seller_id, company_name, template_id FROM clients WHERE id = $1 AND seller_id = $2', [clientId, req.admin.id]);
    if (!owner.rows[0]) return res.status(404).json({ message: 'Klien tidak ditemukan.' });
    if (!owner.rows[0].template_id) return res.status(400).json({ message: 'Klien belum memiliki template.' });
    const shareConfig = sanitizeShareConfig(req.body || {});
    const saved = await saveClientShareConfig(owner.rows[0], shareConfig);
    await writeAuditLog(req.admin.id, 'workspace_share_config_updated', { clientId });
    res.json({ shareConfig: saved.share_config, publicSlug: saved.public_slug });
  } catch (error) { next(error); }
});

app.post('/api/client-workspace/:clientId/guests/checkin', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    if (!Number.isInteger(clientId)) return res.status(400).json({ message: 'ID klien tidak valid.' });
    const owner = await pool.query('SELECT id FROM clients WHERE id = $1 AND seller_id = $2', [clientId, req.admin.id]);
    if (!owner.rows[0]) return res.status(404).json({ message: 'Klien tidak ditemukan.' });
    const result = await processGuestCheckin(clientId, req.body || {});
    res.json(result);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    next(error);
  }
});

app.post('/api/client-workspace/:clientId/guests/bulk', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    if (!Number.isInteger(clientId)) return res.status(400).json({ message: 'ID klien tidak valid.' });
    const owner = await pool.query('SELECT id FROM clients WHERE id = $1 AND seller_id = $2', [clientId, req.admin.id]);
    if (!owner.rows[0]) return res.status(404).json({ message: 'Klien tidak ditemukan.' });
    const result = await bulkInsertGuests(clientId, req.admin.id, req.body?.guests);
    await writeAuditLog(req.admin.id, 'workspace_guests_bulk_imported', { clientId, insertedCount: result.insertedCount, skippedCount: result.skippedCount });
    res.status(201).json(result);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    next(error);
  }
});

app.post('/api/client-workspace/:clientId/guests', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const salutation = String(req.body?.salutation || 'Bapak/Ibu/Saudara/i').trim().slice(0, 40) || 'Bapak/Ibu/Saudara/i';
    const guestName = String(req.body?.guestName || '').trim();
    const guestGroup = String(req.body?.guestGroup || 'Umum').trim() || 'Umum';
    const phone = normalizePhoneDigits(req.body?.phone);
    const maxPax = Number(req.body?.maxPax ?? 2);
    const notes = String(req.body?.notes || '').trim().slice(0, 200);
    if (!Number.isInteger(clientId) || !guestName || guestName.length > 160 || !Number.isInteger(maxPax) || maxPax < 1 || maxPax > 20) {
      return res.status(400).json({ message: 'Data tamu tidak valid.' });
    }
    const owner = await pool.query('SELECT id FROM clients WHERE id = $1 AND seller_id = $2', [clientId, req.admin.id]);
    if (!owner.rows[0]) return res.status(404).json({ message: 'Klien tidak ditemukan.' });
    const checkinCode = generateCheckinCode(clientId);
    const { rows } = await pool.query(`
      INSERT INTO invitation_guests (client_id, seller_id, salutation, guest_name, guest_group, phone, max_pax, checkin_code, notes)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING id, salutation, guest_name, guest_group, phone, max_pax, sent_status, sent_at, checkin_code, checked_in_at, checked_in_pax, notes, created_at
    `, [clientId, req.admin.id, salutation, guestName, guestGroup.slice(0, 80), phone, maxPax, checkinCode, notes]);
    res.status(201).json({ guest: rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ message: 'Nama tamu sudah ada.' });
    next(error);
  }
});

app.patch('/api/client-workspace/:clientId/guests/:guestId', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const guestId = Number(req.params.guestId);
    const sentStatus = req.body?.sentStatus;
    if (!Number.isInteger(clientId) || !Number.isInteger(guestId) || !['pending', 'sent'].includes(sentStatus)) {
      return res.status(400).json({ message: 'Status kirim tamu tidak valid.' });
    }
    const { rows } = await pool.query(`
      UPDATE invitation_guests
      SET sent_status = $1,
          sent_at = CASE WHEN $1 = 'sent' THEN NOW() ELSE NULL END
      WHERE id = $2 AND client_id = $3 AND seller_id = $4
      RETURNING id, salutation, guest_name, guest_group, phone, max_pax, sent_status, sent_at, notes
    `, [sentStatus, guestId, clientId, req.admin.id]);
    if (!rows[0]) return res.status(404).json({ message: 'Tamu tidak ditemukan.' });
    res.json({ guest: rows[0] });
  } catch (error) { next(error); }
});

app.delete('/api/client-workspace/:clientId/guests/:guestId', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const guestId = Number(req.params.guestId);
    const { rows } = await pool.query(
      'DELETE FROM invitation_guests WHERE id = $1 AND client_id = $2 AND seller_id = $3 RETURNING id',
      [guestId, clientId, req.admin.id]
    );
    if (!rows[0]) return res.status(404).json({ message: 'Tamu tidak ditemukan.' });
    res.status(204).end();
  } catch (error) { next(error); }
});

app.delete('/api/client-workspace/:clientId/rsvps/:rsvpId', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.clientId);
    const rsvpId = Number(req.params.rsvpId);
    const { rows } = await pool.query(`
      DELETE FROM invitation_rsvps r
      USING clients c
      WHERE r.id = $1 AND r.client_id = $2 AND c.id = r.client_id AND c.seller_id = $3
      RETURNING r.id
    `, [rsvpId, clientId, req.admin.id]);
    if (!rows[0]) return res.status(404).json({ message: 'RSVP tidak ditemukan.' });
    res.status(204).end();
  } catch (error) { next(error); }
});

// =============================================================================
// WORKSPACE UPLOADS
// =============================================================================
const workspaceUploadMimeTypes = {
  image: new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  music: new Set(['audio/mpeg', 'audio/mp3', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/aac'])
};

function parseWorkspaceUpload(input) {
  const clientId = Number(input.clientId);
  const fileType = String(input.fileType || '').trim();
  const originalName = String(input.originalName || '').trim().replace(/[\r\n\\/]/g, '_');
  const mimeType = String(input.mimeType || '').trim().toLowerCase();
  const base64 = String(input.contentBase64 || '').trim();
  const validBase64 = base64.length > 0 && base64.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(base64);
  if (!Number.isInteger(clientId) || !workspaceUploadMimeTypes[fileType]?.has(mimeType) || !originalName || originalName.length > 255 || !validBase64) return null;
  const fileData = Buffer.from(base64, 'base64');
  if (!fileData.length || fileData.length > 3 * 1024 * 1024) return null;
  if (fileType === 'image') {
    const detected = detectImageMagicMime(fileData);
    if (!detected) return null;
    return { clientId, fileType, originalName, mimeType: detected, fileData };
  }
  const detectedAudio = detectAudioMagicMime(fileData);
  if (!detectedAudio) return null;
  return { clientId, fileType, originalName, mimeType, fileData };
}

app.get('/api/workspace-uploads', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const clientId = req.query.clientId === undefined ? null : Number(req.query.clientId);
    if (clientId !== null && !Number.isInteger(clientId)) return res.status(400).json({ message: 'ID klien tidak valid.' });
    const { rows } = await pool.query(`
      SELECT u.id, u.client_id, c.company_name AS client_name, c.client_code, u.file_type,
        u.original_name, u.mime_type, u.byte_size, u.public_url, u.created_at
      FROM workspace_uploads u
      JOIN clients c ON c.id = u.client_id AND c.seller_id = u.seller_id
      WHERE u.seller_id = $1 AND ($2::int IS NULL OR u.client_id = $2)
      ORDER BY u.created_at DESC
    `, [req.admin.id, clientId]);
    res.json({ uploads: rows });
  } catch (error) { next(error); }
});

app.post('/api/workspace-uploads', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const upload = parseWorkspaceUpload(req.body || {});
    if (!upload) return res.status(400).json({ message: 'File tidak valid. Gunakan gambar atau musik hingga 3 MB.' });
    const client = await pool.query('SELECT id, company_name FROM clients WHERE id = $1 AND seller_id = $2', [upload.clientId, req.admin.id]);
    if (!client.rows[0]) return res.status(404).json({ message: 'Klien tidak ditemukan pada workspace Anda.' });
    let storageKey = null;
    let publicUrl = null;
    let dbFileData = upload.fileData;
    const r2Cfg = await getCloudflareR2Config();
    if (r2Cfg.active) {
      const safeFile = upload.originalName.replace(/[^a-z0-9._-]+/gi, '-').slice(0, 80) || 'file';
      const uploaded = await putR2Object(r2Cfg, {
        key: `workspaces/client-${upload.clientId}/${Date.now()}-${safeFile}`,
        body: upload.fileData,
        contentType: upload.mimeType
      });
      storageKey = uploaded.key;
      publicUrl = uploaded.publicUrl;
      dbFileData = Buffer.alloc(0);
    }
    const { rows } = await pool.query(`
      INSERT INTO workspace_uploads (seller_id, client_id, file_type, original_name, mime_type, byte_size, file_data, storage_key, public_url)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, client_id, file_type, original_name, mime_type, byte_size, public_url, created_at
    `, [req.admin.id, upload.clientId, upload.fileType, upload.originalName, upload.mimeType, upload.fileData.length, dbFileData, storageKey, publicUrl]);
    await writeAuditLog(req.admin.id, 'workspace_file_uploaded', { uploadId: rows[0].id, clientId: upload.clientId, fileType: upload.fileType, storage: publicUrl ? 'r2' : 'db' });
    res.status(201).json({ upload: { ...rows[0], client_name: client.rows[0].company_name } });
  } catch (error) { next(error); }
});

app.get('/api/workspace-uploads/:id/download', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const uploadId = Number(req.params.id);
    if (!Number.isInteger(uploadId)) return res.status(400).json({ message: 'ID file tidak valid.' });
    const { rows } = await pool.query(`
      SELECT u.original_name, u.mime_type, u.file_data, u.public_url
      FROM workspace_uploads u
      JOIN clients c ON c.id = u.client_id AND c.seller_id = u.seller_id
      WHERE u.id = $1 AND u.seller_id = $2
    `, [uploadId, req.admin.id]);
    const upload = rows[0];
    if (!upload) return res.status(404).json({ message: 'File tidak ditemukan di workspace Anda.' });
    if (upload.public_url && /^https?:\/\//i.test(upload.public_url)) {
      return res.redirect(302, upload.public_url);
    }
    const filename = upload.original_name.replace(/[\r\n"]/g, '_');
    res.setHeader('Content-Type', upload.mime_type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.send(upload.file_data);
  } catch (error) { next(error); }
});

app.delete('/api/workspace-uploads/:id', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const uploadId = Number(req.params.id);
    if (!Number.isInteger(uploadId)) return res.status(400).json({ message: 'ID file tidak valid.' });
    const { rows } = await pool.query(
      'DELETE FROM workspace_uploads WHERE id = $1 AND seller_id = $2 RETURNING id, client_id, storage_key',
      [uploadId, req.admin.id]
    );
    if (!rows[0]) return res.status(404).json({ message: 'File tidak ditemukan.' });
    if (rows[0].storage_key) {
      const r2Cfg = await getCloudflareR2Config();
      if (r2Cfg.configured) await deleteR2Object(r2Cfg, rows[0].storage_key).catch(() => {});
    }
    await writeAuditLog(req.admin.id, 'workspace_file_deleted', { uploadId, clientId: rows[0].client_id });
    res.status(204).end();
  } catch (error) { next(error); }
});

// =============================================================================
// SELLER INVOICE DESIGN
// =============================================================================
function defaultInvoiceDesign(admin) {
  return {
    business_name: admin.display_name || admin.email || 'Asakisah.id',
    primary_color: '#1f2937',
    accent_color: '#d4a24c',
    footer_note: 'Terima kasih atas kepercayaan Anda.'
  };
}

function parseInvoiceDesign(input) {
  const businessName = String(input.businessName || '').trim();
  const primaryColor = String(input.primaryColor || '').trim();
  const accentColor = String(input.accentColor || '').trim();
  const footerNote = String(input.footerNote || '').trim();
  const color = /^#[0-9a-f]{6}$/i;
  if (!businessName || businessName.length > 160 || !color.test(primaryColor) || !color.test(accentColor) || footerNote.length > 280) return null;
  return { businessName, primaryColor, accentColor, footerNote: footerNote || 'Terima kasih atas kepercayaan Anda.' };
}

app.get('/api/invoice-design', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT business_name, primary_color, accent_color, footer_note FROM seller_invoice_designs WHERE seller_id = $1', [req.admin.id]);
    res.json({ design: rows[0] || defaultInvoiceDesign(req.admin) });
  } catch (error) { next(error); }
});

app.put('/api/invoice-design', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  try {
    const design = parseInvoiceDesign(req.body);
    if (!design) return res.status(400).json({ message: 'Desain invoice tidak valid.' });
    const { rows } = await pool.query(`
      INSERT INTO seller_invoice_designs (seller_id, business_name, primary_color, accent_color, footer_note)
      VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (seller_id) DO UPDATE SET business_name=EXCLUDED.business_name, primary_color=EXCLUDED.primary_color,
        accent_color=EXCLUDED.accent_color, footer_note=EXCLUDED.footer_note, updated_at=NOW()
      RETURNING business_name, primary_color, accent_color, footer_note
    `, [req.admin.id, design.businessName, design.primaryColor, design.accentColor, design.footerNote]);
    await writeAuditLog(req.admin.id, 'invoice_design_updated');
    res.json({ design: rows[0] });
  } catch (error) { next(error); }
});

// =============================================================================
// MASTER SELLER MANAGEMENT
// =============================================================================
function normalizeDomain(value) {
  return String(value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '');
}

function validateSeller(input) {
  const sellerId = String(input.sellerId || '').trim().toUpperCase();
  const sellerName = String(input.sellerName || '').trim();
  const sellerEmail = String(input.sellerEmail || '').trim().toLowerCase();
  const partnerType = String(input.partnerType || 'reseller').trim().toLowerCase() === 'mitra_wo' ? 'mitra_wo' : 'reseller';
  const rawDomain = normalizeDomain(input.sellerDomain);
  const sellerDomain = partnerType === 'mitra_wo'
    ? (rawDomain || `wo-${slugifyText(sellerName || sellerId, 'partner').slice(0, 48)}-${sellerId.toLowerCase()}`)
    : rawDomain;
  const registered = input.registered || null;
  const expiryDate = input.expiryDate || null;
  const billingAmount = Number(input.billingAmount);
  const revenueAmount = Number(input.revenueAmount || 0);
  const billingCycle = partnerType === 'mitra_wo' ? 'yearly' : String(input.billingCycle || 'yearly');
  const billingCurrency = String(input.billingCurrency || 'IDR').toUpperCase();
  const status = String(input.status || 'active');
  const domainOk = partnerType === 'mitra_wo'
    ? /^[a-z0-9][a-z0-9.-]{1,120}$/i.test(sellerDomain)
    : (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(sellerDomain) || /^[a-z0-9][a-z0-9-]{1,78}$/i.test(sellerDomain));
  if (!/^[A-Z0-9][A-Z0-9-]{1,48}$/.test(sellerId) || !sellerName || !/^\S+@\S+\.\S+$/.test(sellerEmail) || !domainOk || !registered || !Number.isFinite(billingAmount) || billingAmount < 0 || !Number.isFinite(revenueAmount) || revenueAmount < 0 || !['monthly', 'yearly'].includes(billingCycle) || !/^[A-Z]{3}$/.test(billingCurrency) || !['active', 'suspended', 'expired'].includes(status)) return null;
  return { sellerId, sellerName, sellerEmail, sellerDomain, partnerType, registered, expiryDate, billingAmount, revenueAmount, billingCycle, billingCurrency, status, notes: String(input.notes || '').trim() || null };
}

async function createLinkedSeller(client, adminId, displayName, email) {
  const sellerCode = `SLR-${String(adminId).padStart(5, '0')}`;
  let domain = normalizeDomain(email.split('@')[1] || '');
  const duplicate = domain ? await client.query('SELECT id FROM sellers WHERE seller_domain = $1', [domain]) : { rowCount: 1 };
  if (duplicate.rowCount) domain = `${sellerCode.toLowerCase()}.local`;
  const { rows } = await client.query(`
    INSERT INTO sellers (admin_id, seller_id, seller_name, seller_email, seller_domain, partner_type, registered_on, billing_amount, revenue_amount, billing_cycle, billing_currency, status, notes)
    VALUES ($1,$2,$3,$4,$5,'reseller',CURRENT_DATE,0,0,'yearly','IDR','active','Created from User Management')
    ON CONFLICT (admin_id) DO UPDATE SET seller_name = EXCLUDED.seller_name, seller_email = EXCLUDED.seller_email, updated_at = NOW()
    RETURNING *
  `, [adminId, sellerCode, displayName, email, domain]);
  return rows[0];
}

app.get('/api/sellers', requireAuth, requirePermission('sellers.view'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT s.id, s.admin_id, s.seller_id, s.seller_name, s.seller_email, s.seller_domain, s.whatsapp_number,
        COALESCE(s.partner_type, 'reseller') AS partner_type,
        s.referred_code_used, s.referral_reward_settled,
        s.registered_on, s.expiry_date, s.billing_amount, s.revenue_amount, s.billing_cycle, s.billing_currency,
        s.status, s.notes, s.created_at, s.updated_at, s.status AS effective_status,
        (SELECT COUNT(*)::int FROM clients c WHERE c.seller_id = s.admin_id) AS client_count,
        (SELECT COUNT(*)::int FROM client_template_workspaces w WHERE w.seller_id = s.admin_id AND w.is_published = TRUE) AS published_count,
        COALESCE((SELECT SUM(c.revenue)::float FROM clients c WHERE c.seller_id = s.admin_id), 0) AS realized_client_revenue,
        (SELECT id FROM seller_invoices i WHERE i.seller_row_id = s.id AND i.status IN ('draft', 'sent', 'overdue') ORDER BY i.issued_at DESC LIMIT 1) AS open_invoice_id
      FROM sellers s ORDER BY s.created_at DESC
    `);
    res.json({ sellers: rows });
  } catch (error) { next(error); }
});

app.get('/api/sellers/:id/overview', requireAuth, requirePermission('sellers.view'), async (req, res, next) => {
  try {
    const sellerId = Number(req.params.id);
    if (!Number.isInteger(sellerId)) return res.status(400).json({ message: 'Invalid seller id.' });
    const sellerResult = await pool.query('SELECT s.*, s.status AS effective_status FROM sellers s WHERE s.id = $1', [sellerId]);
    const seller = sellerResult.rows[0];
    if (!seller) return res.status(404).json({ message: 'Seller not found.' });
    const invoices = await pool.query('SELECT id, invoice_number, amount, currency, expiry_date, days_remaining, issued_at, due_date, status FROM seller_invoices WHERE seller_row_id = $1 ORDER BY issued_at DESC', [sellerId]);
    const invoiceStats = await pool.query(`SELECT COUNT(*)::int AS total, COALESCE(SUM(amount) FILTER (WHERE status = 'paid'), 0)::float AS paid_total, COUNT(*) FILTER (WHERE status IN ('draft', 'sent', 'overdue'))::int AS open_total FROM seller_invoices WHERE seller_row_id = $1`, [sellerId]);
    res.json({ seller, invoices: invoices.rows, invoiceStats: invoiceStats.rows[0] });
  } catch (error) { next(error); }
});

app.get('/api/sellers/:id/dashboard', requireAuth, requirePermission('sellers.view'), async (req, res, next) => {
  try {
    const sellerId = Number(req.params.id);
    if (!Number.isInteger(sellerId)) return res.status(400).json({ message: 'Invalid seller id.' });
    const sellerResult = await pool.query('SELECT s.*, s.status AS effective_status FROM sellers s WHERE s.id = $1', [sellerId]);
    const seller = sellerResult.rows[0];
    if (!seller) return res.status(404).json({ message: 'Seller not found.' });
    const [clientStats, clients, sellerInvoices] = await Promise.all([
      seller.admin_id ? pool.query(`SELECT COUNT(*)::int AS clients, COALESCE(SUM(revenue), 0)::float AS project_revenue, COUNT(*) FILTER (WHERE status = 'active' AND deadline BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '7 days')::int AS upcoming_deadlines FROM clients WHERE seller_id = $1`, [seller.admin_id]) : Promise.resolve({ rows: [{ clients: 0, project_revenue: 0, upcoming_deadlines: 0 }] }),
      seller.admin_id ? pool.query(`SELECT c.company_name, COALESCE(t.name, c.project_name, 'Undangan') AS project_name, c.revenue, c.currency, c.deadline, c.status FROM clients c LEFT JOIN invitation_templates t ON t.id = c.template_id WHERE c.seller_id = $1 ORDER BY c.deadline NULLS LAST, c.created_at DESC LIMIT 8`, [seller.admin_id]) : Promise.resolve({ rows: [] }),
      pool.query('SELECT invoice_number, amount, currency, status, expiry_date, due_date, issued_at FROM seller_invoices WHERE seller_row_id = $1 ORDER BY issued_at DESC LIMIT 6', [sellerId])
    ]);
    res.json({ seller, stats: clientStats.rows[0], clients: clients.rows, invoices: sellerInvoices.rows });
  } catch (error) { next(error); }
});

app.post('/api/sellers', requireAuth, requirePermission('sellers.manage'), async (req, res, next) => {
  const client = await pool.connect();
  try {
    const seller = validateSeller(req.body);
    const loginPassword = String(req.body.loginPassword || '');
    if (!seller || loginPassword.length < 8) return res.status(400).json({ message: 'Seller details and a login password of at least 8 characters are required.' });
    const role = await client.query("SELECT id FROM roles WHERE role_key = 'seller'");
    if (!role.rows[0]) return res.status(500).json({ message: 'Seller role is not configured.' });
    await client.query('BEGIN');
    const passwordHash = await bcrypt.hash(loginPassword, 12);
    const admin = await client.query('INSERT INTO admins (email, display_name, password_hash) VALUES ($1,$2,$3) RETURNING id', [seller.sellerEmail, seller.sellerName, passwordHash]);
    await client.query('INSERT INTO admin_roles (admin_id, role_id) VALUES ($1,$2)', [admin.rows[0].id, role.rows[0].id]);
    const { rows } = await client.query(`
      INSERT INTO sellers (admin_id, seller_id, seller_name, seller_email, seller_domain, partner_type, registered_on, expiry_date, billing_amount, revenue_amount, billing_cycle, billing_currency, status, notes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *
    `, [admin.rows[0].id, seller.sellerId, seller.sellerName, seller.sellerEmail, seller.sellerDomain, seller.partnerType, seller.registered, seller.expiryDate, seller.billingAmount, seller.revenueAmount, seller.billingCycle, seller.billingCurrency, seller.status, seller.notes]);
    await client.query('COMMIT');
    await writeAuditLog(req.admin.id, 'seller_created', { sellerId: rows[0].seller_id, partnerType: seller.partnerType });
    res.status(201).json({ seller: rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') return res.status(409).json({ message: 'Seller ID, email, or domain already exists.' });
    next(error);
  } finally { client.release(); }
});

app.patch('/api/sellers/:id', requireAuth, requirePermission('sellers.manage'), async (req, res, next) => {
  const client = await pool.connect();
  try {
    const id = Number(req.params.id);
    const seller = validateSeller(req.body);
    if (!Number.isInteger(id) || !seller) return res.status(400).json({ message: 'Invalid seller details.' });
    const loginPassword = String(req.body.loginPassword || '');
    await client.query('BEGIN');
    const { rows } = await client.query(`
      UPDATE sellers SET seller_id=$1, seller_name=$2, seller_email=$3, seller_domain=$4, partner_type=$5, registered_on=$6, expiry_date=$7, billing_amount=$8, revenue_amount=$9, billing_cycle=$10, billing_currency=$11, status=$12, notes=$13,
        access_override = CASE WHEN $15::boolean AND $16 = 'active' THEN TRUE WHEN $16 <> 'active' THEN FALSE ELSE access_override END,
        access_reactivated_at = CASE WHEN $15::boolean AND $16 = 'active' THEN NOW() WHEN $16 <> 'active' THEN NULL ELSE access_reactivated_at END, updated_at=NOW()
      WHERE id=$14 RETURNING *
    `, [seller.sellerId, seller.sellerName, seller.sellerEmail, seller.sellerDomain, seller.partnerType, seller.registered, seller.expiryDate, seller.billingAmount, seller.revenueAmount, seller.billingCycle, seller.billingCurrency, seller.status, seller.notes, id, Boolean(req.body.reactivateAccess), seller.status]);
    if (!rows[0]) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Seller not found.' }); }
    if (!rows[0].admin_id) {
      if (loginPassword.length < 8) { await client.query('ROLLBACK'); return res.status(400).json({ message: 'A login password of at least 8 characters is required to link this seller account.' }); }
      const role = await client.query("SELECT id FROM roles WHERE role_key = 'seller'");
      const passwordHash = await bcrypt.hash(loginPassword, 12);
      const admin = await client.query('INSERT INTO admins (email, display_name, password_hash) VALUES ($1,$2,$3) RETURNING id', [seller.sellerEmail, seller.sellerName, passwordHash]);
      await client.query('INSERT INTO admin_roles (admin_id, role_id) VALUES ($1,$2)', [admin.rows[0].id, role.rows[0].id]);
      rows[0] = (await client.query('UPDATE sellers SET admin_id = $1 WHERE id = $2 RETURNING *', [admin.rows[0].id, id])).rows[0];
    } else {
      await client.query('UPDATE admins SET display_name = $1, email = $2 WHERE id = $3', [seller.sellerName, seller.sellerEmail, rows[0].admin_id]);
    }
    await client.query('COMMIT');
    await writeAuditLog(req.admin.id, 'seller_updated', { sellerId: rows[0].seller_id, partnerType: seller.partnerType });
    res.json({ seller: rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') return res.status(409).json({ message: 'Seller ID, email, or domain already exists.' });
    next(error);
  } finally { client.release(); }
});

app.delete('/api/sellers/:id', requireAuth, requirePermission('sellers.manage'), async (req, res, next) => {
  const client = await pool.connect();
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'Invalid seller id.' });
    await client.query('BEGIN');
    const { rows } = await client.query('DELETE FROM sellers WHERE id = $1 RETURNING seller_id, admin_id', [id]);
    if (!rows[0]) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Seller not found.' }); }
    if (rows[0].admin_id) {
      await client.query('UPDATE admins SET is_active = FALSE WHERE id = $1', [rows[0].admin_id]);
    }
    await client.query('COMMIT');
    await writeAuditLog(req.admin.id, 'seller_deleted', { sellerId: rows[0].seller_id });
    res.status(204).end();
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally { client.release(); }
});

function sellerInvoiceMessage(seller, invoiceNumber, daysRemaining) {
  const amount = new Intl.NumberFormat('id-ID', { style: 'currency', currency: seller.billing_currency, maximumFractionDigits: 0 }).format(Number(seller.billing_amount));
  const expiry = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' }).format(new Date(`${toDateOnly(seller.expiry_date)}T00:00:00`));
  const duration = daysRemaining >= 0 ? `${daysRemaining} hari` : `telah melewati ${Math.abs(daysRemaining)} hari`;
  const cycle = seller.billing_cycle === 'monthly' ? 'bulanan' : 'tahunan';
  return `Subjek: Invoice perpanjangan layanan ${seller.seller_name} - ${invoiceNumber}\n\nHalo ${seller.seller_name},\n\nMasa aktif layanan untuk domain ${seller.seller_domain} akan berakhir pada ${expiry} (${duration}).\n\nBerikut tagihan perpanjangan layanan ${cycle}:\nNomor invoice: ${invoiceNumber}\nTotal tagihan: ${amount}\nJatuh tempo: ${expiry}\n\nMohon lakukan pembayaran sebelum tanggal jatuh tempo agar layanan tetap aktif.\n\nTerima kasih,\nTim Asakisah.id`;
}

function toDateOnly(value) {
  if (!value) return null;
  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  const match = String(value).match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : null;
}

app.post('/api/sellers/:id/invoices/generate', requireAuth, requirePermission('seller_invoices.manage'), async (req, res, next) => {
  try {
    const sellerId = Number(req.params.id);
    const sellerResult = await pool.query('SELECT * FROM sellers WHERE id = $1', [sellerId]);
    const seller = sellerResult.rows[0];
    if (!seller) return res.status(404).json({ message: 'Seller not found.' });
    const expiryDate = toDateOnly(seller.expiry_date);
    if (!expiryDate || Number(seller.billing_amount) <= 0) return res.status(400).json({ message: 'Set expiry date and billing amount before generating an invoice.' });
    const daysRemaining = Math.ceil((new Date(`${expiryDate}T00:00:00`).getTime() - Date.now()) / 86400000);
    const placeholder = `TMP-${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
    const inserted = await pool.query(`
      INSERT INTO seller_invoices (seller_row_id, invoice_number, amount, currency, billing_cycle, expiry_date, days_remaining, due_date, email_text)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$6,$8) RETURNING id
    `, [seller.id, placeholder, seller.billing_amount, seller.billing_currency, seller.billing_cycle, expiryDate, daysRemaining, 'Generating invoice']);
    const invoiceNumber = `INV-${seller.seller_id}-${String(inserted.rows[0].id).padStart(5, '0')}`;
    const emailText = sellerInvoiceMessage(seller, invoiceNumber, daysRemaining);
    const { rows } = await pool.query('UPDATE seller_invoices SET invoice_number = $1, email_text = $2 WHERE id = $3 RETURNING *', [invoiceNumber, emailText, inserted.rows[0].id]);
    await writeAuditLog(req.admin.id, 'seller_invoice_generated', { sellerId: seller.seller_id, invoiceNumber });
    res.status(201).json({ invoice: rows[0], seller });
  } catch (error) { next(error); }
});

app.post('/api/seller-invoices/:id/confirm-payment', requireAuth, requirePermission('seller_invoices.manage'), async (req, res, next) => {
  const client = await pool.connect();
  try {
    const invoiceId = Number(req.params.id);
    if (!Number.isInteger(invoiceId)) return res.status(400).json({ message: 'Invalid invoice id.' });
    await client.query('BEGIN');
    const result = await client.query(`
      SELECT i.*, s.id AS seller_row_id, s.seller_id, s.seller_name, s.expiry_date AS seller_expiry_date, s.billing_cycle
      FROM seller_invoices i JOIN sellers s ON s.id = i.seller_row_id
      WHERE i.id = $1 FOR UPDATE OF i, s
    `, [invoiceId]);
    const invoice = result.rows[0];
    if (!invoice) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Seller invoice not found.' }); }
    if (invoice.status === 'paid') { await client.query('ROLLBACK'); return res.status(409).json({ message: 'Invoice ini sudah dikonfirmasi lunas.' }); }
    const sellerUpdate = await client.query(`
      UPDATE sellers
      SET expiry_date = CASE WHEN billing_cycle = 'monthly'
            THEN (GREATEST(COALESCE(expiry_date, CURRENT_DATE), CURRENT_DATE) + INTERVAL '1 month')::date
            ELSE (GREATEST(COALESCE(expiry_date, CURRENT_DATE), CURRENT_DATE) + INTERVAL '1 year')::date END,
          status = 'active', access_override = FALSE, access_reactivated_at = NULL, updated_at = NOW()
      WHERE id = $1 RETURNING *
    `, [invoice.seller_row_id]);
    const paidInvoice = await client.query("UPDATE seller_invoices SET status = 'paid', paid_at = NOW() WHERE id = $1 RETURNING *", [invoiceId]);
    await client.query('COMMIT');
    await writeAuditLog(req.admin.id, 'seller_invoice_paid', { sellerId: invoice.seller_id, invoiceNumber: invoice.invoice_number, billingCycle: invoice.billing_cycle });
    res.json({ invoice: paidInvoice.rows[0], seller: sellerUpdate.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally { client.release(); }
});

app.get('/api/seller-invoices/:id/pdf', requireAuth, requirePermission('seller_invoices.manage'), async (req, res, next) => {
  try {
    const invoiceId = Number(req.params.id);
    if (!Number.isInteger(invoiceId)) return res.status(400).json({ message: 'Invalid invoice id.' });
    const result = await pool.query(`
      SELECT i.*, s.seller_id, s.seller_name, s.seller_email, s.seller_domain
      FROM seller_invoices i JOIN sellers s ON s.id = i.seller_row_id WHERE i.id = $1
    `, [invoiceId]);
    const invoice = result.rows[0];
    if (!invoice) return res.status(404).json({ message: 'Invoice not found.' });
    const amount = new Intl.NumberFormat('id-ID', { style: 'currency', currency: invoice.currency, maximumFractionDigits: 0 }).format(Number(invoice.amount));
    const expiry = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' }).format(new Date(`${toDateOnly(invoice.expiry_date)}T00:00:00`));
    const duration = invoice.days_remaining >= 0 ? `${invoice.days_remaining} hari tersisa` : `${Math.abs(invoice.days_remaining)} hari terlambat`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${invoice.invoice_number}.pdf"`);
    const pdf = new PDFDocument({ size: 'A4', margin: 52 });
    pdf.pipe(res);
    pdf.rect(52, 52, 491, 58).fill('#111827');
    pdf.fillColor('#d4a24c').fontSize(9).text('ASAKISAH.ID', 70, 68, { characterSpacing: 1.8 });
    pdf.fillColor('#ffffff').fontSize(22).text('INVOICE', 70, 83);
    pdf.fillColor('#111827').fontSize(10).text(`Invoice no.  ${invoice.invoice_number}`, 52, 137);
    pdf.text(`Issued        ${new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' }).format(new Date(invoice.issued_at))}`, 52, 154);
    pdf.moveTo(52, 178).lineTo(543, 178).strokeColor('#e7e9ee').stroke();
    pdf.fillColor('#667085').fontSize(9).text('BILL TO', 52, 198); pdf.fillColor('#111827').fontSize(13).text(invoice.seller_name, 52, 214); pdf.fontSize(10).text(invoice.seller_email, 52, 234).text(invoice.seller_domain, 52, 250);
    pdf.fillColor('#667085').fontSize(9).text('SERVICE PERIOD', 345, 198); pdf.fillColor('#111827').fontSize(11).text(invoice.billing_cycle === 'monthly' ? 'Monthly renewal' : 'Yearly renewal', 345, 214).fontSize(10).text(`Expiry: ${expiry}`, 345, 234).text(duration, 345, 250);
    pdf.moveTo(52, 290).lineTo(543, 290).strokeColor('#e7e9ee').stroke();
    pdf.fillColor('#667085').fontSize(9).text('DESCRIPTION', 52, 308); pdf.text('AMOUNT', 448, 308, { width: 95, align: 'right' });
    pdf.fillColor('#111827').fontSize(11).text(`Renewal service for ${invoice.seller_domain}`, 52, 333); pdf.fontSize(12).text(amount, 448, 333, { width: 95, align: 'right' });
    pdf.moveTo(52, 365).lineTo(543, 365).strokeColor('#e7e9ee').stroke();
    pdf.fontSize(11).text('TOTAL DUE', 52, 386); pdf.fontSize(18).text(amount, 418, 381, { width: 125, align: 'right' });
    pdf.fillColor('#667085').fontSize(10).text(`Payment due: ${expiry}`, 52, 425).text('Please complete payment before the expiry date to keep the service active.', 52, 445, { width: 440 });
    pdf.fillColor('#98a1b0').fontSize(8).text('Generated by Asakisah.id', 52, 760, { align: 'center', width: 491 });
    pdf.end();
  } catch (error) { next(error); }
});

// =============================================================================
// SELLER CLIENT MANAGEMENT & CLIENT INVOICING
// =============================================================================
app.get('/api/clients', requireAuth, requireActiveSeller, requirePermission('clients.view'), async (req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT c.*,
        t.name AS template_name, t.slug AS template_slug,
        a.email AS portal_email,
        w.public_slug, COALESCE(w.is_published, FALSE) AS is_published, COALESCE(w.status, 'pending') AS workspace_status,
        COALESCE(SUM(i.amount) FILTER (WHERE i.status = 'paid'), 0)::float AS paid_total,
        COUNT(i.id)::int AS invoice_count,
        (SELECT status FROM invoices li WHERE li.client_id = c.id ORDER BY li.created_at DESC LIMIT 1) AS latest_invoice_status
      FROM clients c
      LEFT JOIN invitation_templates t ON t.id = c.template_id
      LEFT JOIN admins a ON a.id = c.client_admin_id
      LEFT JOIN client_template_workspaces w ON w.client_id = c.id
      LEFT JOIN invoices i ON i.client_id = c.id
      WHERE c.seller_id = $1
      GROUP BY c.id, t.id, a.id, w.client_id
      ORDER BY c.deadline NULLS LAST, c.created_at DESC
    `, [req.admin.id]);
    res.json({ clients: rows });
  } catch (error) { next(error); }
});

function parseClientInput(input, isEdit = false) {
  const clientName = String(input.clientName || '').trim();
  const clientCode = String(input.clientCode || '').trim();
  const paymentMethod = String(input.paymentMethod || '').trim();
  const paymentDueDate = input.paymentDueDate ? String(input.paymentDueDate).trim() : null;
  const deadline = input.deadline ? String(input.deadline).trim() : null;
  const revenue = Number(input.revenue);
  const templateId = Number(input.templateId);
  const status = input.status ? String(input.status).trim() : 'active';
  const portalEmail = String(input.portalEmail || '').trim().toLowerCase();
  const portalPassword = String(input.portalPassword || '');
  const validDate = (value) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value);

  if (!clientName || !clientCode || !['cash', 'tempo'].includes(paymentMethod) || !['active', 'on_hold', 'completed'].includes(status)
    || !validDate(deadline) || !validDate(paymentDueDate) || (paymentMethod === 'tempo' && !paymentDueDate)
    || !Number.isFinite(revenue) || revenue < 0 || !Number.isInteger(templateId) || templateId < 1) {
    return null;
  }
  if (!isEdit && Boolean(portalEmail) !== Boolean(portalPassword)) return null;
  if (portalEmail && !/^\S+@\S+\.\S+$/.test(portalEmail)) return null;
  if (portalPassword && portalPassword.length < 8) return null;

  return { clientName, clientCode, paymentMethod, paymentDueDate: paymentMethod === 'tempo' ? paymentDueDate : null, deadline, revenue, templateId, status, portalEmail, portalPassword };
}

async function publishedTemplateExists(templateId) {
  const result = await pool.query('SELECT id, name FROM invitation_templates WHERE id = $1 AND status = $2', [templateId, 'published']);
  return result.rows[0] || null;
}

app.post('/api/clients', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  const connection = await pool.connect();
  try {
    const client = parseClientInput(req.body, false);
    if (!client) return res.status(400).json({ message: 'Data klien atau akses dashboard client tidak valid.' });
    const tpl = await publishedTemplateExists(client.templateId);
    if (!tpl) return res.status(400).json({ message: 'Template yang dipilih tidak tersedia.' });
    await connection.query('BEGIN');
    let clientAdminId = null;
    if (client.portalEmail) {
      const role = await connection.query("SELECT id FROM roles WHERE role_key = 'client'");
      if (!role.rows[0]) throw new Error('Role client belum dikonfigurasi.');
      const passwordHash = await bcrypt.hash(client.portalPassword, 12);
      const account = await connection.query(
        'INSERT INTO admins (email, display_name, password_hash) VALUES ($1,$2,$3) RETURNING id',
        [client.portalEmail, client.clientName, passwordHash]
      );
      await connection.query('INSERT INTO admin_roles (admin_id, role_id) VALUES ($1,$2)', [account.rows[0].id, role.rows[0].id]);
      clientAdminId = account.rows[0].id;
    }
    const sellerRowId = req.sellerWorkspace?.seller_row_id || null;
    const { rows } = await connection.query(`
      INSERT INTO clients (seller_id, seller_profile_id, client_admin_id, client_code, company_name, project_name, revenue, currency, deadline, status, payment_method, payment_due_date, template_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,'IDR',$8,'active',$9,$10,$11) RETURNING *
    `, [req.admin.id, sellerRowId, clientAdminId, client.clientCode, client.clientName, `Undangan — ${tpl.name}`, client.revenue, client.deadline, client.paymentMethod, client.paymentDueDate, client.templateId]);
    await connection.query('INSERT INTO client_wallets (client_id) VALUES ($1)', [rows[0].id]);
    await connection.query('COMMIT');
    await writeAuditLog(req.admin.id, 'client_created', { clientId: rows[0].id, clientCode: client.clientCode, clientName: client.clientName, hasPortalAccount: Boolean(clientAdminId) });
    res.status(201).json({ client: rows[0] });
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') return res.status(409).json({ message: 'ID klien atau email akses sudah digunakan.' });
    next(error);
  } finally {
    connection.release();
  }
});

app.patch('/api/clients/:id', requireAuth, requireActiveSeller, requirePermission('clients.manage'), async (req, res, next) => {
  const connection = await pool.connect();
  try {
    const clientId = Number(req.params.id);
    const client = parseClientInput(req.body, true);
    if (!Number.isInteger(clientId) || !client) return res.status(400).json({ message: 'Data klien tidak valid.' });
    const tpl = await publishedTemplateExists(client.templateId);
    if (!tpl) return res.status(400).json({ message: 'Template yang dipilih tidak tersedia.' });

    await connection.query('BEGIN');
    const existing = await connection.query(
      'SELECT id, client_admin_id, template_id FROM clients WHERE id = $1 AND seller_id = $2 FOR UPDATE',
      [clientId, req.admin.id]
    );
    if (!existing.rows[0]) { await connection.query('ROLLBACK'); return res.status(404).json({ message: 'Client not found.' }); }

    let clientAdminId = existing.rows[0].client_admin_id;
    if (!clientAdminId && client.portalEmail) {
      if (!client.portalPassword) {
        await connection.query('ROLLBACK');
        return res.status(400).json({ message: 'Isi password minimal 8 karakter untuk membuat akun Client Portal.' });
      }
      const role = await connection.query("SELECT id FROM roles WHERE role_key = 'client'");
      const passwordHash = await bcrypt.hash(client.portalPassword, 12);
      const account = await connection.query(
        'INSERT INTO admins (email, display_name, password_hash) VALUES ($1,$2,$3) RETURNING id',
        [client.portalEmail, client.clientName, passwordHash]
      );
      await connection.query('INSERT INTO admin_roles (admin_id, role_id) VALUES ($1,$2)', [account.rows[0].id, role.rows[0].id]);
      clientAdminId = account.rows[0].id;
    } else if (clientAdminId) {
      if (client.portalPassword) {
        const passwordHash = await bcrypt.hash(client.portalPassword, 12);
        await connection.query('UPDATE admins SET display_name = $1, password_hash = $2 WHERE id = $3', [client.clientName, passwordHash, clientAdminId]);
      } else {
        await connection.query('UPDATE admins SET display_name = $1 WHERE id = $2', [client.clientName, clientAdminId]);
      }
    }

    const { rows } = await connection.query(`
      UPDATE clients
      SET client_admin_id=$1, client_code=$2, company_name=$3, project_name=$4, revenue=$5, currency='IDR',
          deadline=$6, status=$7, payment_method=$8, payment_due_date=$9, template_id=$10, updated_at=NOW()
      WHERE id=$11 AND seller_id=$12 RETURNING *
    `, [clientAdminId, client.clientCode, client.clientName, `Undangan — ${tpl.name}`, client.revenue, client.deadline, client.status, client.paymentMethod, client.paymentDueDate, client.templateId, clientId, req.admin.id]);

    if (existing.rows[0].template_id !== client.templateId) {
      await connection.query(
        'UPDATE client_template_workspaces SET template_id = $1, updated_at = NOW() WHERE client_id = $2 AND seller_id = $3',
        [client.templateId, clientId, req.admin.id]
      );
    }

    await connection.query('COMMIT');
    await writeAuditLog(req.admin.id, 'client_updated', { clientId });
    res.json({ client: rows[0] });
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') return res.status(409).json({ message: 'ID klien atau email akses sudah digunakan.' });
    next(error);
  } finally {
    connection.release();
  }
});

app.get('/api/clients/:id/invoices', requireAuth, requireActiveSeller, requirePermission('invoices.view'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.id);
    const client = await pool.query('SELECT id, company_name, project_name, revenue, currency, payment_method, payment_due_date FROM clients WHERE id = $1 AND seller_id = $2', [clientId, req.admin.id]);
    if (!client.rows[0]) return res.status(404).json({ message: 'Client not found.' });
    const invoices = await pool.query('SELECT * FROM invoices WHERE client_id = $1 ORDER BY created_at DESC', [clientId]);
    res.json({ client: client.rows[0], invoices: invoices.rows });
  } catch (error) { next(error); }
});

app.post('/api/clients/:id/invoices', requireAuth, requireActiveSeller, requirePermission('invoices.manage'), async (req, res, next) => {
  try {
    const clientId = Number(req.params.id);
    const amount = Number(req.body.amount);
    if (!Number.isInteger(clientId) || !Number.isFinite(amount) || amount < 0) return res.status(400).json({ message: 'Nilai invoice harus valid.' });
    const client = await pool.query('SELECT id, currency, payment_method, payment_due_date FROM clients WHERE id = $1 AND seller_id = $2', [clientId, req.admin.id]);
    if (!client.rows[0]) return res.status(404).json({ message: 'Client not found.' });
    const paymentMethod = client.rows[0].payment_method || 'cash';
    const dueDate = paymentMethod === 'tempo' ? client.rows[0].payment_due_date : null;
    if (paymentMethod === 'tempo' && !dueDate) return res.status(400).json({ message: 'Client tempo harus memiliki tanggal jatuh tempo pembayaran.' });
    const status = paymentMethod === 'cash' ? 'paid' : 'draft';
    const sentAt = status === 'paid' ? new Date() : null;
    const paidAt = status === 'paid' ? new Date() : null;
    const { rows } = await pool.query(`
      WITH generated AS (SELECT nextval('invoices_id_seq') AS id)
      INSERT INTO invoices (id, client_id, invoice_number, amount, currency, due_date, status, sent_at, paid_at, notes)
      SELECT generated.id, $1,
        'INV-S' || $9::text || '-' || TO_CHAR(CURRENT_DATE, 'YYYYMMDD') || '-' || LPAD(generated.id::text, 6, '0'),
        $2,$3,$4,$5,$6,$7,$8
      FROM generated
      RETURNING *
    `, [clientId, amount, client.rows[0].currency, dueDate, status, sentAt, paidAt, req.body.notes?.trim() || null, req.admin.id]);
    await writeAuditLog(req.admin.id, 'invoice_created', { invoiceId: rows[0].id, clientId });
    res.status(201).json({ invoice: rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ message: 'Invoice number already exists.' });
    next(error);
  }
});

app.patch('/api/invoices/:id/status', requireAuth, requireActiveSeller, requirePermission('invoices.manage'), async (req, res, next) => {
  try {
    const invoiceId = Number(req.params.id);
    const status = String(req.body.status || '');
    if (!Number.isInteger(invoiceId) || !['draft', 'sent', 'paid', 'overdue'].includes(status)) return res.status(400).json({ message: 'Invalid invoice status.' });
    const { rows } = await pool.query(`
      UPDATE invoices i SET
        status = CASE WHEN c.payment_method = 'cash' THEN 'paid' ELSE $1::varchar END,
        due_date = CASE WHEN c.payment_method = 'tempo' THEN c.payment_due_date ELSE NULL END,
        sent_at = CASE WHEN c.payment_method = 'cash' THEN COALESCE(i.sent_at, NOW()) WHEN $1::varchar IN ('sent', 'paid') AND i.sent_at IS NULL THEN NOW() ELSE i.sent_at END,
        paid_at = CASE WHEN c.payment_method = 'cash' OR $1::varchar = 'paid' THEN COALESCE(i.paid_at, NOW()) ELSE NULL END
      FROM clients c WHERE i.client_id = c.id AND i.id = $2 AND c.seller_id = $3 RETURNING i.*
    `, [status, invoiceId, req.admin.id]);
    if (!rows[0]) return res.status(404).json({ message: 'Invoice not found.' });
    await writeAuditLog(req.admin.id, 'invoice_status_updated', { invoiceId, status: rows[0].status });
    res.json({ invoice: rows[0] });
  } catch (error) { next(error); }
});

app.get('/api/invoices/:id/pdf', requireAuth, requireActiveSeller, requirePermission('invoices.view'), async (req, res, next) => {
  try {
    const invoiceId = Number(req.params.id);
    if (!Number.isInteger(invoiceId)) return res.status(400).json({ message: 'Invalid invoice id.' });
    const { rows } = await pool.query(`
      SELECT i.*, c.company_name, c.client_code, c.payment_method, c.payment_due_date, c.deadline,
        t.name AS template_name, s.seller_name, s.seller_email, s.seller_domain,
        d.business_name, d.primary_color, d.accent_color, d.footer_note
      FROM invoices i
      JOIN clients c ON c.id = i.client_id
      LEFT JOIN invitation_templates t ON t.id = c.template_id
      LEFT JOIN sellers s ON s.admin_id = c.seller_id
      LEFT JOIN seller_invoice_designs d ON d.seller_id = c.seller_id
      WHERE i.id = $1 AND c.seller_id = $2
    `, [invoiceId, req.admin.id]);
    const invoice = rows[0];
    if (!invoice) return res.status(404).json({ message: 'Invoice not found.' });

    const design = {
      businessName: invoice.business_name || invoice.seller_name || req.admin.display_name || 'Asakisah.id',
      primaryColor: invoice.primary_color || '#1f2937',
      accentColor: invoice.accent_color || '#d4a24c',
      footerNote: invoice.footer_note || 'Terima kasih atas kepercayaan Anda.'
    };
    const formatMoney = (value) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: invoice.currency || 'IDR', maximumFractionDigits: 0 }).format(Number(value || 0));
    const formatDate = (value) => {
      if (!value) return '-';
      const date = value instanceof Date ? value : new Date(`${String(value).slice(0, 10)}T00:00:00`);
      return Number.isNaN(date.getTime()) ? '-' : new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' }).format(date);
    };
    const isPaid = invoice.status === 'paid' || invoice.payment_method === 'cash';

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="invoice-${invoice.invoice_number}.pdf"`);
    const pdf = new PDFDocument({ size: 'A4', margin: 52 });
    pdf.on('error', next);
    pdf.pipe(res);
    pdf.rect(0, 0, 595, 156).fill(design.primaryColor);
    pdf.fillColor('#ffffff').fontSize(25).font('Helvetica-Bold').text(design.businessName, 52, 48, { width: 325 });
    pdf.font('Helvetica').fontSize(10).fillColor('#e5e7eb').text(invoice.seller_domain || invoice.seller_email || '', 52, 84);
    pdf.fillColor(design.accentColor).font('Helvetica-Bold').fontSize(26).text('INVOICE', 400, 55, { width: 143, align: 'right' });
    pdf.fillColor('#ffffff').font('Helvetica').fontSize(10).text(invoice.invoice_number, 400, 91, { width: 143, align: 'right' });

    pdf.fillColor('#6b7280').fontSize(9).text('NAMA KLIEN', 52, 194);
    pdf.fillColor('#111827').font('Helvetica-Bold').fontSize(15).text(invoice.company_name || 'Klien', 52, 210);
    pdf.font('Helvetica').fontSize(10).fillColor('#4b5563').text(`ID Klien: ${invoice.client_code || '-'}`, 52, 234);
    if (invoice.template_name) pdf.text(`Template: ${invoice.template_name}`, 52, 250);

    pdf.fillColor('#6b7280').fontSize(9).text('RINCIAN INVOICE', 360, 194);
    pdf.fillColor('#111827').fontSize(10).text(`Tanggal dibuat: ${formatDate(invoice.created_at)}`, 360, 210);
    pdf.text(invoice.payment_method === 'cash' ? 'Metode pembayaran: Cash' : 'Metode pembayaran: Tempo', 360, 226);
    pdf.text(isPaid ? 'Status pembayaran: LUNAS' : `Jatuh tempo: ${formatDate(invoice.due_date)}`, 360, 242);

    pdf.roundedRect(52, 292, 491, 46, 4).fill('#f3f4f6');
    pdf.fillColor('#4b5563').fontSize(9).text('DESKRIPSI', 68, 309);
    pdf.text('TOTAL', 420, 309, { width: 105, align: 'right' });
    pdf.fillColor('#111827').font('Helvetica-Bold').fontSize(11).text(`Layanan undangan digital${invoice.template_name ? ` — ${invoice.template_name}` : ''}`, 68, 357);
    pdf.fontSize(13).text(formatMoney(invoice.amount), 400, 357, { width: 125, align: 'right' });
    pdf.moveTo(52, 388).lineTo(543, 388).strokeColor('#d1d5db').stroke();
    pdf.fontSize(11).text('TOTAL', 68, 408);
    pdf.fontSize(20).fillColor(design.primaryColor).text(formatMoney(invoice.amount), 360, 400, { width: 165, align: 'right' });

    const paymentTitle = isPaid ? 'PEMBAYARAN TELAH LUNAS' : 'PEMBAYARAN TEMPO';
    const paymentText = isPaid ? 'Invoice ini sudah tercatat lunas. Terima kasih atas pembayarannya.' : `Mohon selesaikan pembayaran paling lambat ${formatDate(invoice.due_date)}.`;
    pdf.roundedRect(52, 468, 491, 72, 5).fill(isPaid ? '#ecfdf5' : '#fffbeb');
    pdf.fillColor(isPaid ? '#047857' : '#92400e').font('Helvetica-Bold').fontSize(11).text(paymentTitle, 68, 486);
    pdf.font('Helvetica').fontSize(10).text(paymentText, 68, 506, { width: 440 });
    pdf.fillColor('#6b7280').fontSize(9).text(design.footerNote, 52, 748, { width: 491, align: 'center' });
    pdf.end();
  } catch (error) { next(error); }
});

// =============================================================================
// USERS, ROLES & PERMISSIONS
// =============================================================================
app.get('/api/users', requireAuth, requirePermission('users.view'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT a.id, a.email, a.display_name, a.is_active, a.last_login_at, a.created_at,
        CASE WHEN a.is_active AND EXISTS (SELECT 1 FROM sellers s WHERE s.admin_id = a.id AND s.status IN ('expired', 'suspended')) THEN FALSE ELSE a.is_active END AS effective_is_active,
        CASE WHEN EXISTS (SELECT 1 FROM sellers s WHERE s.admin_id = a.id AND s.status = 'expired') THEN 'seller_expired'
          WHEN EXISTS (SELECT 1 FROM sellers s WHERE s.admin_id = a.id AND s.status = 'suspended') THEN 'seller_suspended' ELSE NULL END AS status_reason,
        COALESCE(array_agg(DISTINCT r.name) FILTER (WHERE r.id IS NOT NULL), '{}') AS roles,
        COALESCE(array_agg(DISTINCT r.role_key) FILTER (WHERE r.id IS NOT NULL), '{}') AS role_keys
      FROM admins a
      LEFT JOIN admin_roles ar ON ar.admin_id = a.id
      LEFT JOIN roles r ON r.id = ar.role_id
      GROUP BY a.id
      ORDER BY a.created_at DESC
    `);
    res.json({ users: rows });
  } catch (error) { next(error); }
});

app.get('/api/roles', requireAuth, requirePermission('roles.view'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT r.id, r.role_key, r.name, r.description, r.is_system,
        COALESCE(array_agg(p.permission_key ORDER BY p.permission_key) FILTER (WHERE p.id IS NOT NULL), '{}') AS permissions
      FROM roles r
      LEFT JOIN role_permissions rp ON rp.role_id = r.id
      LEFT JOIN permissions p ON p.id = rp.permission_id
      GROUP BY r.id
      ORDER BY r.id
    `);
    res.json({ roles: rows });
  } catch (error) { next(error); }
});

app.get('/api/permissions', requireAuth, requirePermission('roles.view'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT id, permission_key, label, area, is_system FROM permissions ORDER BY area, permission_key');
    res.json({ permissions: rows });
  } catch (error) { next(error); }
});

app.patch('/api/roles/:id/permissions', requireAuth, requirePermission('roles.manage'), async (req, res, next) => {
  const client = await pool.connect();
  try {
    const roleId = Number(req.params.id);
    const permissionKeys = Array.isArray(req.body.permissionKeys) ? [...new Set(req.body.permissionKeys.map(String))] : null;
    if (!Number.isInteger(roleId) || !permissionKeys) return res.status(400).json({ message: 'Provide a valid role and permission list.' });
    const role = await client.query('SELECT id, role_key FROM roles WHERE id = $1', [roleId]);
    if (!role.rows[0] || !['master_admin', 'seller', 'client'].includes(role.rows[0].role_key)) return res.status(400).json({ message: 'Only Master Administrator, Seller, and Client roles are available.' });
    const valid = await client.query('SELECT permission_key FROM permissions WHERE permission_key = ANY($1::text[])', [permissionKeys]);
    if (valid.rowCount !== permissionKeys.length) return res.status(400).json({ message: 'One or more permissions do not exist.' });
    await client.query('BEGIN');
    await client.query('DELETE FROM role_permissions WHERE role_id = $1', [roleId]);
    const keys = role.rows[0].role_key === 'master_admin'
      ? (await client.query('SELECT permission_key FROM permissions')).rows.map((item) => item.permission_key)
      : permissionKeys;
    if (keys.length) await client.query('INSERT INTO role_permissions (role_id, permission_id) SELECT $1, id FROM permissions WHERE permission_key = ANY($2::text[])', [roleId, keys]);
    await client.query('COMMIT');
    await writeAuditLog(req.admin.id, 'role_permissions_updated', { role: role.rows[0].role_key });
    res.json({ message: 'Permissions updated.' });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally { client.release(); }
});

app.post('/api/permissions', requireAuth, requirePermission('roles.manage'), async (req, res, next) => {
  try {
    const permissionKey = String(req.body.permissionKey || '').trim().toLowerCase();
    const label = String(req.body.label || '').trim();
    const area = String(req.body.area || '').trim();
    if (!/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(permissionKey) || !label || !area) return res.status(400).json({ message: 'Permission key must use area.action format, with a label and area.' });
    const { rows } = await pool.query('INSERT INTO permissions (permission_key, label, area, is_system) VALUES ($1,$2,$3,FALSE) RETURNING *', [permissionKey, label, area]);
    await writeAuditLog(req.admin.id, 'permission_created', { permissionKey });
    res.status(201).json({ permission: rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ message: 'Permission key already exists.' });
    next(error);
  }
});

app.patch('/api/permissions/:id', requireAuth, requirePermission('roles.manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id); const label = String(req.body.label || '').trim(); const area = String(req.body.area || '').trim();
    if (!Number.isInteger(id) || !label || !area) return res.status(400).json({ message: 'Label and area are required.' });
    const { rows } = await pool.query('UPDATE permissions SET label = $1, area = $2 WHERE id = $3 AND NOT is_system RETURNING *', [label, area, id]);
    if (!rows[0]) return res.status(404).json({ message: 'Custom permission not found.' });
    await writeAuditLog(req.admin.id, 'permission_updated', { permissionKey: rows[0].permission_key });
    res.json({ permission: rows[0] });
  } catch (error) { next(error); }
});

app.delete('/api/permissions/:id', requireAuth, requirePermission('roles.manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id); if (!Number.isInteger(id)) return res.status(400).json({ message: 'Invalid permission id.' });
    const { rows } = await pool.query('DELETE FROM permissions WHERE id = $1 AND NOT is_system RETURNING permission_key', [id]);
    if (!rows[0]) return res.status(404).json({ message: 'Custom permission not found.' });
    await writeAuditLog(req.admin.id, 'permission_deleted', { permissionKey: rows[0].permission_key });
    res.status(204).end();
  } catch (error) { next(error); }
});

app.post('/api/users', requireAuth, requirePermission('users.manage'), async (req, res, next) => {
  const client = await pool.connect();
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const displayName = String(req.body.displayName || '').trim();
    const password = String(req.body.password || '');
    const roleId = Number(req.body.roleId);
    if (!/^\S+@\S+\.\S+$/.test(email) || !displayName || password.length < 8 || !Number.isInteger(roleId)) {
      return res.status(400).json({ message: 'Provide a display name, valid email, password of at least 8 characters, and role.' });
    }
    const role = await client.query('SELECT id, name, role_key FROM roles WHERE id = $1', [roleId]);
    if (!role.rows[0]) return res.status(400).json({ message: 'Selected role does not exist.' });
    await client.query('BEGIN');
    const passwordHash = await bcrypt.hash(password, 12);
    const newUser = await client.query(
      'INSERT INTO admins (email, display_name, password_hash) VALUES ($1, $2, $3) RETURNING id, email, display_name, is_active',
      [email, displayName, passwordHash]
    );
    await client.query('INSERT INTO admin_roles (admin_id, role_id) VALUES ($1, $2)', [newUser.rows[0].id, roleId]);
    if (role.rows[0].role_key === 'seller') await createLinkedSeller(client, newUser.rows[0].id, displayName, email);
    if (role.rows[0].role_key === 'affiliator') await createLinkedAffiliate(client, newUser.rows[0].id, displayName, email);
    await client.query('COMMIT');
    await writeAuditLog(req.admin.id, 'user_created', { userId: newUser.rows[0].id, role: role.rows[0].name });
    return res.status(201).json({ user: newUser.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') return res.status(409).json({ message: 'An account with that email already exists.' });
    return next(error);
  } finally { client.release(); }
});

app.patch('/api/users/:id', requireAuth, requirePermission('users.manage'), async (req, res, next) => {
  const userId = Number(req.params.id);
  const client = await pool.connect();
  try {
    if (!Number.isInteger(userId)) return res.status(400).json({ message: 'Invalid user id.' });
    const target = await client.query(`
      SELECT a.id, a.is_active, a.email, a.display_name, r.role_key
      FROM admins a LEFT JOIN admin_roles ar ON ar.admin_id = a.id LEFT JOIN roles r ON r.id = ar.role_id
      WHERE a.id = $1
    `, [userId]);
    if (!target.rows[0]) return res.status(404).json({ message: 'User not found.' });
    if (userId === req.admin.id && (req.body.isActive === false || req.body.roleId)) {
      return res.status(400).json({ message: 'You cannot disable or change your own access role.' });
    }
    const displayName = typeof req.body.displayName === 'string' ? req.body.displayName.trim() : null;
    const isActive = typeof req.body.isActive === 'boolean' ? req.body.isActive : null;
    const password = typeof req.body.password === 'string' ? req.body.password : null;
    const roleId = req.body.roleId ? Number(req.body.roleId) : null;
    if (displayName !== null && !displayName) return res.status(400).json({ message: 'Display name cannot be empty.' });
    if (password !== null && password.length < 8) return res.status(400).json({ message: 'Password must be at least 8 characters.' });
    let selectedRole = null;
    if (roleId !== null) {
      const role = await client.query('SELECT id, role_key FROM roles WHERE id = $1', [roleId]);
      if (!role.rows[0]) return res.status(400).json({ message: 'Selected role does not exist.' });
      selectedRole = role.rows[0];
      if (target.rows[0].role_key === 'master_admin' && selectedRole.role_key !== 'master_admin') {
        const masters = await client.query("SELECT COUNT(*)::int AS count FROM admins a JOIN admin_roles ar ON ar.admin_id = a.id JOIN roles r ON r.id = ar.role_id WHERE r.role_key = 'master_admin' AND a.is_active");
        if (masters.rows[0].count <= 1) return res.status(400).json({ message: 'At least one active master administrator is required.' });
      }
    }
    await client.query('BEGIN');
    if (displayName !== null) await client.query('UPDATE admins SET display_name = $1 WHERE id = $2', [displayName, userId]);
    if (isActive !== null) {
      await client.query(
        'UPDATE admins SET is_active = $1, token_version = CASE WHEN $1 = FALSE THEN token_version + 1 ELSE token_version END WHERE id = $2',
        [isActive, userId]
      );
    }
    if (password !== null && password) {
      await client.query('UPDATE admins SET password_hash = $1, token_version = token_version + 1 WHERE id = $2', [await bcrypt.hash(password, 12), userId]);
    }
    if (roleId !== null) {
      await client.query('DELETE FROM admin_roles WHERE admin_id = $1', [userId]);
      await client.query('INSERT INTO admin_roles (admin_id, role_id) VALUES ($1, $2)', [userId, selectedRole.id]);
    }
    const finalName = displayName ?? target.rows[0].display_name;
    const finalEmail = target.rows[0].email;
    const finalRoleKey = selectedRole?.role_key ?? target.rows[0].role_key;
    if (finalRoleKey === 'seller') await createLinkedSeller(client, userId, finalName, finalEmail);
    if (finalRoleKey === 'affiliator') await createLinkedAffiliate(client, userId, finalName, finalEmail);
    if (target.rows[0].role_key === 'seller' && finalRoleKey === 'seller' && displayName !== null) {
      await client.query('UPDATE sellers SET seller_name = $1, updated_at = NOW() WHERE admin_id = $2', [finalName, userId]);
    }
    await client.query('COMMIT');
    await writeAuditLog(req.admin.id, 'user_updated', { userId });
    const user = await getAdminAccess(userId);
    return res.json({ user });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return next(error);
  } finally { client.release(); }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  const status = error.message === 'Origin is not allowed by CORS' ? 403 : 500;
  res.status(status).json({ message: status === 403 ? error.message : 'Unexpected server error.' });
});

initializeDatabase()
  .then(async () => {
    const seedInfo = seedMissingTemplatesFromDir(TEMPLATES_SEED_DIR, FRONTEND_TEMPLATES_DIR);
    if (seedInfo.seededSlugs.length > 0 || seedInfo.seededFiles.length > 0) {
      console.log(
        `[TemplateSeed] Seeded ${seedInfo.seededSlugs.length} new template(s) and ${seedInfo.seededFiles.length} shared file(s) into templates volume`
      );
    }
    const syncInfo = await syncTemplatesFromDisk(FRONTEND_TEMPLATES_DIR, { force: true });
    startTemplateFolderWatcher(FRONTEND_TEMPLATES_DIR);
    console.log(
      `[TemplateAutoSync] Ready (${syncInfo.totalOnDisk} templates on disk, ${syncInfo.added.length} newly registered)`
    );
    await cleanupExpiredInvitations();
    setInterval(() => { cleanupExpiredInvitations(); }, 6 * 60 * 60 * 1000).unref();
    app.listen(config.port, () => console.log(`API listening on http://localhost:${config.port}`));
  })
  .catch((error) => {
    console.error('Unable to initialize PostgreSQL:', error.message);
    process.exit(1);
  });

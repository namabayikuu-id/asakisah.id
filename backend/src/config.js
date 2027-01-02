import 'dotenv/config';
import { DEFAULT_ADMIN_GOOGLE_EMAILS, parseAllowedAdminGoogleEmails } from './googleAuth.js';

const required = ['JWT_SECRET', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'];

const WEAK_SECRETS = new Set([
  'replace-this-with-a-long-random-secret',
  'replace-this-with-a-long-random-secret-at-least-32-chars',
  'secret',
  'jwt-secret',
  'changeme',
  'change-me'
]);

const nodeEnv = String(process.env.NODE_ENV || 'development').trim().toLowerCase();
const isProduction = nodeEnv === 'production';

export function validateConfig() {
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (WEAK_SECRETS.has(secret.toLowerCase())) {
    if (isProduction) {
      throw new Error('JWT_SECRET uses an insecure placeholder value. Set a strong random 32+ char secret in backend/.env.');
    }
    console.warn('[Security] WARNING: JWT_SECRET uses a placeholder value. Generate a strong secret before production deploy.');
  } else if (secret.length < 32) {
    console.error('[Security] CRITICAL: JWT_SECRET is shorter than 32 characters. Rotate JWT_SECRET to >= 32 random chars in backend/.env.');
  }
  if (isProduction && !String(process.env.ADMIN_PORTAL_KEY || '').trim()) {
    console.warn('[Security] WARNING: ADMIN_PORTAL_KEY is not set. Set a random 32+ char ADMIN_PORTAL_KEY in .env to lock hidden administrator login.');
  }
}

export const config = {
  nodeEnv,
  isProduction,
  port: Number(process.env.PORT || 4000),
  trustProxy: process.env.TRUST_PROXY === 'false' ? false : (Number(process.env.TRUST_PROXY || 1) || 1),
  jwtSecret: process.env.JWT_SECRET,
  adminEmail: process.env.ADMIN_EMAIL?.toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD,
  databaseUrl: process.env.DATABASE_URL,
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME || 'admin_dashboard',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || (
      process.env.DB_PASSWORD_B64
        ? Buffer.from(process.env.DB_PASSWORD_B64, 'base64').toString('utf8')
        : undefined
    )
  },
  useSsl: process.env.DB_SSL === 'true',
  dbSslRejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false',
  templateSyncSecret: String(process.env.TEMPLATE_SYNC_SECRET || '').trim(),
  paymentGateway: String(process.env.PAYMENT_GATEWAY || 'qris').trim().toLowerCase(),
  enablePaymentSimulation: !isProduction && process.env.ENABLE_PAYMENT_SIMULATION === 'true',
  qris: {
    provider: String(process.env.QRIS_GATEWAY_PROVIDER || 'custom_qris').trim().toLowerCase(),
    createEndpoint: String(process.env.QRIS_CREATE_ENDPOINT || '').trim(),
    statusEndpoint: String(process.env.QRIS_STATUS_ENDPOINT || '').trim(),
    merchantId: String(process.env.QRIS_MERCHANT_ID || '').trim(),
    apiKey: String(process.env.QRIS_API_KEY || '').trim(),
    authScheme: String(process.env.QRIS_API_AUTH_SCHEME || 'bearer').trim().toLowerCase(),
    webhookSecret: String(process.env.QRIS_WEBHOOK_SECRET || '').trim(),
    webhookSignatureHeader: String(process.env.QRIS_WEBHOOK_SIGNATURE_HEADER || 'x-qris-signature').trim().toLowerCase(),
    callbackBaseUrl: String(process.env.QRIS_CALLBACK_BASE_URL || '').trim().replace(/\/+$/, ''),
    expiryMinutes: Math.max(5, Math.min(1440, Number(process.env.QRIS_EXPIRY_MINUTES || 30) || 30)),
    staticPayload: String(process.env.QRIS_STATIC_PAYLOAD || '').trim()
  },
  midtransServerKey: String(process.env.MIDTRANS_SERVER_KEY || '').trim(),
  midtransClientKey: String(process.env.MIDTRANS_CLIENT_KEY || '').trim(),
  midtransIsProduction: process.env.MIDTRANS_IS_PRODUCTION === 'true',
  platformWhatsapp: (() => {
    const raw = String(process.env.PLATFORM_WHATSAPP || '').replace(/\D/g, '').slice(0, 25);
    return raw.startsWith('0') ? `62${raw.slice(1)}` : raw;
  })(),
  googleClientId: String(process.env.GOOGLE_CLIENT_ID || '').trim(),
  googleAdminEmails: parseAllowedAdminGoogleEmails(
    process.env.ADMIN_GOOGLE_EMAILS || process.env.ADMIN_GOOGLE_EMAIL || '',
    DEFAULT_ADMIN_GOOGLE_EMAILS
  ),
  adminPortalKey: String(process.env.ADMIN_PORTAL_KEY || '').trim(),
  adminGoogleOnly: process.env.ADMIN_GOOGLE_ONLY === 'true',
  r2: {
    accountId: String(process.env.R2_ACCOUNT_ID || '').trim(),
    bucketName: String(process.env.R2_BUCKET_NAME || '').trim(),
    accessKeyId: String(process.env.R2_ACCESS_KEY_ID || '').trim(),
    secretAccessKey: String(process.env.R2_SECRET_ACCESS_KEY || '').trim(),
    publicBaseUrl: String(process.env.R2_PUBLIC_BASE_URL || '').trim().replace(/\/+$/, ''),
    enabled: process.env.R2_ENABLED !== 'false'
  },
  frontendOrigins: (process.env.FRONTEND_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)
};

import 'dotenv/config';

const required = ['JWT_SECRET', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'];

export function validateConfig() {
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}

export const config = {
  port: Number(process.env.PORT || 4000),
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
  templateSyncSecret: String(process.env.TEMPLATE_SYNC_SECRET || '').trim(),
  paymentGateway: String(process.env.PAYMENT_GATEWAY || 'direct_pro').trim().toLowerCase(),
  midtransServerKey: String(process.env.MIDTRANS_SERVER_KEY || '').trim(),
  midtransClientKey: String(process.env.MIDTRANS_CLIENT_KEY || '').trim(),
  midtransIsProduction: process.env.MIDTRANS_IS_PRODUCTION === 'true',
  frontendOrigins: (process.env.FRONTEND_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
};


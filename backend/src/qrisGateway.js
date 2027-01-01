import crypto from 'node:crypto';
import { config } from './config.js';

/**
 * =============================================================================
 * ASAKISAH.ID — CENTRALIZED QRIS PAYMENT GATEWAY ADAPTER
 * =============================================================================
 *
 * DI MANA MENGGANTI ENDPOINT QRIS?
 * 1. Untuk Langganan Seller -> Asakisah.id (Platform QRIS):
 *    Cukup isi di file `backend/.env` (lihat `backend/.env.example`):
 *      - QRIS_CREATE_ENDPOINT=https://...   (Endpoint pembuatan transaksi QRIS dinamis)
 *      - QRIS_STATUS_ENDPOINT=https://...   (Endpoint cek status transaksi QRIS)
 *      - QRIS_API_KEY=...                   (API Key / Server Key provider)
 *      - QRIS_MERCHANT_ID=...               (Merchant ID jika diminta provider)
 *      - QRIS_WEBHOOK_SECRET=...            (Secret verifikasi signature webhook)
 *    Atau sesuaikan format body request & response provider di fungsi:
 *      - `buildProviderRequestPayload()` (baris ~140)
 *      - `extractProviderChargeResponse()` (baris ~165)
 *      - `extractProviderStatusResponse()` (baris ~195)
 *
 * 2. Untuk Pembayaran Client -> Seller (Mitra):
 *    Disiapkan per-seller pada kolom `sellers.payment_config` (JSONB) sehingga
 *    nanti bisa diatur bersama masing-masing mitra di Dashboard Seller (atau Master)
 *    tanpa mengubah kode dan TANPA pernah dipajang di halaman umum!
 *
 * 3. URL Webhook yang didaftarkan ke dashboard Payment Gateway QRIS:
 *    - Langganan Seller (Platform): POST https://asakisah.id/api/payments/webhook/qris
 *    - Order Client -> Mitra:       POST https://asakisah.id/api/payments/webhook/qris/partner/:sellerId
 */

export const REFERRAL_DISCOUNT_IDR = 100000;
export const AFFILIATE_COMMISSION_RATE = 0.30;
export const AFFILIATE_MIN_WITHDRAW_IDR = 50000;

export const SELLER_SUBSCRIPTION_PLANS = {
  monthly: {
    code: 'monthly',
    partnerType: 'reseller',
    name: 'Reseller Starter Bulanan',
    amount: 150000,
    currency: 'IDR',
    durationDays: 30,
    billingCycle: 'monthly',
    description: 'Langganan Reseller Asakisah.id (1 Bulan · Subdomain & Landing Page Etalase Gratis)'
  },
  yearly: {
    code: 'yearly',
    partnerType: 'reseller',
    name: 'Reseller Partner Tahunan',
    amount: 1200000,
    currency: 'IDR',
    durationDays: 365,
    billingCycle: 'yearly',
    description: 'Langganan Reseller Asakisah.id (1 Tahun · Hemat 33% + Custom Domain Ready)'
  },
  wo_yearly: {
    code: 'wo_yearly',
    partnerType: 'mitra_wo',
    name: 'Mitra Wedding Organizer (Tahunan)',
    amount: 1000000,
    currency: 'IDR',
    durationDays: 365,
    billingCycle: 'yearly',
    description: 'Langganan Mitra Wedding Organizer Asakisah.id (1 Tahun · Tanpa Landing Page, Fokus Klien & Studio)'
  }
};

const PLACEHOLDER_HOST_RE = /(?:^|\.)example\.(?:com|org|net)$|api-qris-provider-anda|api-qris-mitra/i;

export function isValidExternalHttpsUrl(rawUrl, { allowHttpInDev = !config.isProduction } = {}) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const u = new URL(rawUrl.trim());
    const allowedProtos = allowHttpInDev ? ['https:', 'http:'] : ['https:'];
    if (!allowedProtos.includes(u.protocol)) return false;
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    // Block obvious internal/metadata SSRF targets
    if (
      host === 'localhost'
      || host === '127.0.0.1'
      || host === '0.0.0.0'
      || host === '::1'
      || host.startsWith('fc')
      || host.startsWith('fd')
      || host.startsWith('fe80:')
      || /^127\./.test(host)
      || /^169\.254\./.test(host)
      || host.endsWith('.internal')
      || host.endsWith('.local')
      || /^10\./.test(host)
      || /^192\.168\./.test(host)
      || /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isConfiguredEndpoint(url) {
  if (!url || typeof url !== 'string') return false;
  if (!isValidExternalHttpsUrl(url)) return false;
  try {
    const u = new URL(url.trim());
    if (PLACEHOLDER_HOST_RE.test(u.hostname.toLowerCase())) return false;
    return true;
  } catch {
    return false;
  }
}

// =============================================================================
// EMVCo QRIS CRC-16/CCITT-FALSE & DYNAMIC AMOUNT BUILDER (OPTIONAL FALLBACK)
// =============================================================================
export function computeQrisCrc16(payloadWithoutCrcValue) {
  let crc = 0xffff;
  for (let i = 0; i < payloadWithoutCrcValue.length; i += 1) {
    crc ^= payloadWithoutCrcValue.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Converts a valid static EMVCo QRIS string (starting with "000201") into a
 * dynamic-amount QRIS string (tag 010212 + tag 54 amount + recalculated tag 63 CRC).
 */
export function buildDynamicQrisFromStatic(staticPayload, amount) {
  const raw = String(staticPayload || '').trim();
  const intAmount = Math.round(Number(amount || 0));
  if (!raw || !raw.startsWith('000201') || !Number.isFinite(intAmount) || intAmount <= 0) {
    return null;
  }

  // Strip existing CRC tag (6304XXXX) if present
  const crcIdx = raw.lastIndexOf('6304');
  let body = crcIdx > 0 ? raw.slice(0, crcIdx) : raw;

  // Switch point-of-initiation method from static (010211) to dynamic (010212)
  body = body.replace('010211', '010212');

  // Remove any existing tag 54 before inserting exact amount before tag 5802ID
  const amountStr = String(intAmount);
  const tag54 = `54${String(amountStr.length).padStart(2, '0')}${amountStr}`;
  const countryIdx = body.indexOf('5802ID');
  if (countryIdx === -1) return null;

  const beforeCountry = body.slice(0, countryIdx);
  const afterCountry = body.slice(countryIdx);
  const withCrcPrefix = `${beforeCountry}${tag54}${afterCountry}6304`;
  const crc = computeQrisCrc16(withCrcPrefix);
  return `${withCrcPrefix}${crc}`;
}

// =============================================================================
// PROVIDER ADAPTER (SESUAIKAN BODY REQUEST & RESPONSE PROVIDER DI SINI)
// =============================================================================
function buildAuthHeaders(endpointConfig) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json'
  };
  const apiKey = String(endpointConfig.apiKey || '').trim();
  const scheme = String(endpointConfig.authScheme || 'bearer').trim().toLowerCase();
  if (apiKey) {
    if (scheme === 'basic') {
      headers.Authorization = `Basic ${Buffer.from(`${apiKey}:`).toString('base64')}`;
    } else if (scheme === 'x-api-key') {
      headers['X-API-Key'] = apiKey;
    } else {
      headers.Authorization = `Bearer ${apiKey}`;
    }
  }
  if (endpointConfig.merchantId) {
    headers['X-Merchant-Id'] = String(endpointConfig.merchantId);
  }
  return headers;
}

/**
 * Sesuaikan field body request ke API Payment Gateway QRIS pilihan Anda di sini.
 * Secara default mengirim format JSON standar yang kompatibel dengan gateway QRIS modern.
 */
function buildProviderRequestPayload({
  provider,
  merchantId,
  orderRef,
  amount,
  currency = 'IDR',
  description,
  customerName,
  customerEmail,
  customerPhone,
  expiresAt,
  callbackUrl
}) {
  const grossAmount = Math.round(Number(amount || 0));

  // Built-in preset for Midtrans Core API QRIS (/v2/charge)
  if (provider === 'midtrans_qris') {
    return {
      payment_type: 'qris',
      transaction_details: {
        order_id: orderRef,
        gross_amount: grossAmount
      },
      customer_details: {
        first_name: customerName || 'Pelanggan Asakisah',
        email: customerEmail || undefined,
        phone: customerPhone || undefined
      },
      qris: {
        acquirer: 'gopay'
      }
    };
  }

  // Generic / Custom QRIS Payment Gateway payload
  return {
    merchant_id: merchantId || undefined,
    reference_id: orderRef,
    order_id: orderRef,
    payment_method: 'QRIS',
    amount: grossAmount,
    currency,
    description: String(description || `Pembayaran ${orderRef}`).slice(0, 200),
    customer: {
      name: customerName || 'Pelanggan',
      email: customerEmail || undefined,
      phone: customerPhone || undefined
    },
    expires_at: expiresAt,
    callback_url: callbackUrl || undefined
  };
}

/**
 * Mengekstrak QRIS string / gambar QR / reference dari response JSON berbagai provider QRIS.
 */
function extractProviderChargeResponse(rawData, fallbackRef, fallbackExpiresAt) {
  const root = rawData?.data && typeof rawData.data === 'object' ? rawData.data : (rawData || {});
  const actions = Array.isArray(rawData?.actions) ? rawData.actions : (Array.isArray(root?.actions) ? root.actions : []);
  const qrAction = actions.find((a) => /qr/i.test(String(a?.name || '')) && a?.url);

  const qrisPayload = String(
    root.qr_string
    || root.qris_string
    || root.qris_payload
    || root.qr_code
    || root.qr_content
    || rawData?.qr_string
    || ''
  ).trim() || null;

  const rawQrImgUrl = String(
    root.qr_image_url
    || root.qris_image_url
    || root.qr_url
    || qrAction?.url
    || rawData?.qr_image_url
    || ''
  ).trim();
  const qrisImageUrl = isValidExternalHttpsUrl(rawQrImgUrl) ? rawQrImgUrl : null;

  const rawCheckoutUrl = String(
    root.checkout_url
    || root.payment_url
    || root.redirect_url
    || rawData?.checkout_url
    || ''
  ).trim();
  const checkoutUrl = isValidExternalHttpsUrl(rawCheckoutUrl) ? rawCheckoutUrl : null;

  const gatewayReference = String(
    root.reference
    || root.reference_id
    || root.transaction_id
    || root.id
    || rawData?.transaction_id
    || fallbackRef
  ).trim();

  const expiresAt = root.expires_at || root.expiry_time || fallbackExpiresAt;

  return {
    gatewayReference,
    qrisPayload,
    qrisImageUrl,
    checkoutUrl,
    expiresAt
  };
}

function normalizeGatewayStatus(rawStatus) {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (['paid', 'settled', 'settlement', 'succeeded', 'success', 'completed', 'capture'].includes(s)) return 'paid';
  if (['expired', 'expire'].includes(s)) return 'expired';
  if (['failed', 'deny', 'denied', 'rejected'].includes(s)) return 'failed';
  if (['cancelled', 'canceled', 'cancel', 'void'].includes(s)) return 'cancelled';
  return 'pending';
}

function extractProviderStatusResponse(rawData) {
  const root = rawData?.data && typeof rawData.data === 'object' ? rawData.data : (rawData || {});
  const rawStatus = root.status || root.transaction_status || root.payment_status || rawData?.status || rawData?.transaction_status || 'pending';
  const paidAmount = Number(root.paid_amount ?? root.gross_amount ?? root.amount ?? rawData?.gross_amount ?? 0);
  return {
    status: normalizeGatewayStatus(rawStatus),
    rawStatus: String(rawStatus),
    paidAmount: Number.isFinite(paidAmount) ? paidAmount : 0
  };
}

// =============================================================================
// CORE CHARGE & STATUS FUNCTIONS
// =============================================================================
async function executeQrisCreateCharge(endpointConfig, chargeInput) {
  const expiryMinutes = endpointConfig.expiryMinutes || config.qris.expiryMinutes || 30;
  const fallbackExpiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000).toISOString();

  // 1. Live QRIS Payment Gateway API (when endpoint is configured)
  if (isConfiguredEndpoint(endpointConfig.createEndpoint)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const reqBody = buildProviderRequestPayload({
        provider: endpointConfig.provider || 'custom_qris',
        merchantId: endpointConfig.merchantId,
        ...chargeInput,
        expiresAt: fallbackExpiresAt
      });
      const response = await fetch(endpointConfig.createEndpoint, {
        method: 'POST',
        headers: buildAuthHeaders(endpointConfig),
        body: JSON.stringify(reqBody),
        signal: controller.signal
      });
      const rawData = await response.json().catch(() => ({}));
      if (response.ok) {
        const parsed = extractProviderChargeResponse(rawData, chargeInput.orderRef, fallbackExpiresAt);
        if (parsed.qrisPayload || parsed.qrisImageUrl || parsed.checkoutUrl) {
          return {
            mode: 'gateway_live',
            provider: endpointConfig.provider || 'custom_qris',
            gatewayReference: parsed.gatewayReference,
            qrisPayload: parsed.qrisPayload,
            qrisImageUrl: parsed.qrisImageUrl,
            checkoutUrl: parsed.checkoutUrl,
            expiresAt: parsed.expiresAt || fallbackExpiresAt,
            rawResponse: rawData
          };
        }
      }
      console.error(`[QRIS Gateway] Create charge failed (${response.status}):`, rawData?.message || rawData?.status_message || 'No QR payload returned');
    } catch (err) {
      console.error('[QRIS Gateway] Network/timeout error calling QRIS endpoint:', err.message);
    } finally {
      clearTimeout(timer);
    }
  }

  // 2. Dynamic-amount EMVCo QRIS generated from configured static QRIS string
  if (endpointConfig.staticPayload) {
    const dynamicPayload = buildDynamicQrisFromStatic(endpointConfig.staticPayload, chargeInput.amount);
    if (dynamicPayload) {
      return {
        mode: 'static_dynamic_qris',
        provider: 'qris_static_emvco',
        gatewayReference: chargeInput.orderRef,
        qrisPayload: dynamicPayload,
        qrisImageUrl: null,
        checkoutUrl: null,
        expiresAt: fallbackExpiresAt,
        rawResponse: { mode: 'static_dynamic_qris' }
      };
    }
  }

  // 3. Static / manual QRIS image (uploaded asset preferred, legacy HTTPS URL fallback; private only on payment.html)
  if (endpointConfig.hasUploadedQrisImage && endpointConfig.uploadedQrisPath) {
    return {
      mode: 'static_image_qris',
      provider: 'qris_image_upload',
      gatewayReference: chargeInput.orderRef,
      qrisPayload: null,
      qrisImageUrl: endpointConfig.uploadedQrisPath,
      checkoutUrl: null,
      expiresAt: fallbackExpiresAt,
      rawResponse: { mode: 'static_image_qris', source: 'uploaded' }
    };
  }
  if (endpointConfig.qrisImageUrl && isValidExternalHttpsUrl(endpointConfig.qrisImageUrl)) {
    return {
      mode: 'static_image_qris',
      provider: 'qris_image',
      gatewayReference: chargeInput.orderRef,
      qrisPayload: null,
      qrisImageUrl: endpointConfig.qrisImageUrl,
      checkoutUrl: null,
      expiresAt: fallbackExpiresAt,
      rawResponse: { mode: 'static_image_qris' }
    };
  }

  // 4. Endpoint not yet replaced by owner / partner setup pending
  return {
    mode: 'awaiting_gateway_config',
    provider: endpointConfig.provider || 'custom_qris',
    gatewayReference: chargeInput.orderRef,
    qrisPayload: null,
    qrisImageUrl: null,
    checkoutUrl: null,
    expiresAt: fallbackExpiresAt,
    rawResponse: {
      mode: 'awaiting_gateway_config',
      hint: 'Set QRIS_CREATE_ENDPOINT di backend/.env (untuk platform) atau setup QRIS mitra di dashboard seller.'
    }
  };
}

export async function createPlatformQrisCharge(chargeInput) {
  const callbackUrl = config.qris.callbackBaseUrl
    ? `${config.qris.callbackBaseUrl}/api/payments/webhook/qris`
    : undefined;
  return executeQrisCreateCharge(
    {
      provider: config.qris.provider,
      createEndpoint: config.qris.createEndpoint,
      merchantId: config.qris.merchantId,
      apiKey: config.qris.apiKey,
      authScheme: config.qris.authScheme,
      staticPayload: config.qris.staticPayload,
      expiryMinutes: config.qris.expiryMinutes
    },
    { ...chargeInput, callbackUrl }
  );
}

export async function checkPlatformQrisStatus(gatewayReference) {
  if (!isConfiguredEndpoint(config.qris.statusEndpoint) || !gatewayReference) {
    return null;
  }
  const url = config.qris.statusEndpoint.replace(/\{reference\}/gi, encodeURIComponent(gatewayReference));
  if (!isValidExternalHttpsUrl(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: buildAuthHeaders(config.qris),
      signal: controller.signal
    });
    const rawData = await response.json().catch(() => ({}));
    if (!response.ok) return null;
    return extractProviderStatusResponse(rawData);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// =============================================================================
// PARTNER (CLIENT -> SELLER) QRIS CONFIG & CHARGE HELPERS
// =============================================================================
export function resolvePartnerQrisConfig(sellerRow) {
  const cfg = sellerRow?.payment_config && typeof sellerRow.payment_config === 'object'
    ? sellerRow.payment_config
    : {};
  const hasUploadedQrisImage = Boolean(cfg.qris_image_uploaded);
  const qrisMode = ['partner_gateway', 'partner_qris_static', 'pending_setup'].includes(cfg.qris_mode)
    ? cfg.qris_mode
    : (isConfiguredEndpoint(cfg.qris_create_endpoint)
      ? 'partner_gateway'
      : ((cfg.qris_static_payload || hasUploadedQrisImage || cfg.qris_image_url) ? 'partner_qris_static' : 'pending_setup'));

  return {
    qris_mode: qrisMode,
    provider: String(cfg.qris_provider || 'custom_qris').trim().toLowerCase(),
    createEndpoint: String(cfg.qris_create_endpoint || '').trim(),
    statusEndpoint: String(cfg.qris_status_endpoint || '').trim(),
    merchantId: String(cfg.qris_merchant_id || '').trim(),
    apiKey: String(cfg.qris_api_key || '').trim(),
    authScheme: String(cfg.qris_auth_scheme || 'bearer').trim().toLowerCase(),
    webhookSecret: String(cfg.qris_webhook_secret || '').trim(),
    staticPayload: String(cfg.qris_static_payload || '').trim(),
    hasUploadedQrisImage,
    qrisImageByteSize: Number(cfg.qris_image_byte_size || 0),
    qrisImageUpdatedAt: String(cfg.qris_image_updated_at || '').trim(),
    qrisImageUrl: String(cfg.qris_image_url || '').trim(),
    bankName: String(cfg.bank_name || '').trim(),
    bankAccountNo: String(cfg.bank_account_no || '').trim(),
    bankAccountName: String(cfg.bank_account_name || '').trim(),
    paymentNote: String(cfg.payment_note || '').trim()
  };
}

export async function createPartnerQrisCharge(sellerRow, chargeInput) {
  const partnerCfg = resolvePartnerQrisConfig(sellerRow);
  const callbackUrl = config.qris.callbackBaseUrl && sellerRow?.seller_id
    ? `${config.qris.callbackBaseUrl}/api/payments/webhook/qris/partner/${encodeURIComponent(sellerRow.seller_id)}`
    : undefined;

  if (partnerCfg.qris_mode === 'pending_setup') {
    return {
      mode: 'partner_pending_setup',
      provider: partnerCfg.provider,
      gatewayReference: chargeInput.orderRef,
      qrisPayload: null,
      qrisImageUrl: null,
      checkoutUrl: null,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      rawResponse: { mode: 'partner_pending_setup' }
    };
  }

  return executeQrisCreateCharge(
    {
      provider: partnerCfg.provider,
      createEndpoint: partnerCfg.qris_mode === 'partner_gateway' ? partnerCfg.createEndpoint : '',
      merchantId: partnerCfg.merchantId,
      apiKey: partnerCfg.apiKey,
      authScheme: partnerCfg.authScheme,
      staticPayload: partnerCfg.staticPayload,
      hasUploadedQrisImage: partnerCfg.hasUploadedQrisImage,
      uploadedQrisPath: chargeInput?.orderRef
        ? `/api/public/checkout/${encodeURIComponent(chargeInput.orderRef)}/qris-image`
        : '',
      qrisImageUrl: partnerCfg.qrisImageUrl,
      expiryMinutes: 60
    },
    { ...chargeInput, callbackUrl }
  );
}

export async function checkPartnerQrisStatus(sellerRow, gatewayReference) {
  const partnerCfg = resolvePartnerQrisConfig(sellerRow);
  if (partnerCfg.qris_mode !== 'partner_gateway' || !isConfiguredEndpoint(partnerCfg.statusEndpoint) || !gatewayReference) {
    return null;
  }
  const url = partnerCfg.statusEndpoint.replace(/\{reference\}/gi, encodeURIComponent(gatewayReference));
  if (!isValidExternalHttpsUrl(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: buildAuthHeaders(partnerCfg),
      signal: controller.signal
    });
    const rawData = await response.json().catch(() => ({}));
    if (!response.ok) return null;
    return extractProviderStatusResponse(rawData);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function maskSecret(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.length <= 4) return '••••';
  return `••••••••${s.slice(-4)}`;
}

/**
 * Returns a safe view of seller.payment_config for the Seller Dashboard
 * (API keys & webhook secrets are NEVER echoed back in plain text).
 */
export function sanitizePartnerPaymentConfigForDashboard(rawCfg = {}) {
  const cfg = rawCfg && typeof rawCfg === 'object' ? rawCfg : {};
  const qrisImageUploaded = Boolean(cfg.qris_image_uploaded);
  return {
    qris_mode: cfg.qris_mode || 'pending_setup',
    qris_provider: cfg.qris_provider || 'custom_qris',
    qris_create_endpoint: cfg.qris_create_endpoint || '',
    qris_status_endpoint: cfg.qris_status_endpoint || '',
    qris_merchant_id: cfg.qris_merchant_id || '',
    qris_auth_scheme: cfg.qris_auth_scheme || 'bearer',
    has_qris_api_key: Boolean(cfg.qris_api_key),
    qris_api_key_masked: maskSecret(cfg.qris_api_key),
    has_qris_webhook_secret: Boolean(cfg.qris_webhook_secret),
    qris_webhook_secret_masked: maskSecret(cfg.qris_webhook_secret),
    has_qris_static_payload: Boolean(cfg.qris_static_payload),
    has_qris_image: Boolean(qrisImageUploaded || cfg.qris_image_url),
    qris_image_uploaded: qrisImageUploaded,
    qris_image_byte_size: Number(cfg.qris_image_byte_size || 0),
    qris_image_updated_at: cfg.qris_image_updated_at || '',
    qris_image_url: cfg.qris_image_url || '',
    bank_name: cfg.bank_name || '',
    bank_account_no: cfg.bank_account_no || '',
    bank_account_name: cfg.bank_account_name || '',
    payment_note: cfg.payment_note || ''
  };
}

// =============================================================================
// WEBHOOK SIGNATURE VERIFICATION (CONSTANT-TIME HMAC-SHA256)
// =============================================================================
export function constantTimeEqualHex(provided, expected) {
  const a = Buffer.from(String(provided || '').trim().toLowerCase(), 'utf8');
  const b = Buffer.from(String(expected || '').trim().toLowerCase(), 'utf8');
  if (!a.length || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Verifies HMAC-SHA256 webhook signature (supports raw hex or "sha256=<hex>" prefix).
 */
export function verifyQrisWebhookSignature(rawBodyBuffer, signatureHeaderValue, secret) {
  if (!secret || !signatureHeaderValue || !rawBodyBuffer) return false;
  const cleanSig = String(signatureHeaderValue).trim().replace(/^sha256=/i, '');
  const expectedHex = crypto.createHmac('sha256', secret).update(rawBodyBuffer).digest('hex');
  return constantTimeEqualHex(cleanSig, expectedHex);
}

export function extractQrisWebhookEvent(body = {}) {
  const root = body?.data && typeof body.data === 'object' ? body.data : body;
  const orderRef = String(
    root?.order_id
    || root?.reference_id
    || root?.merchant_ref
    || root?.external_id
    || body?.order_id
    || body?.reference_id
    || ''
  ).trim().toUpperCase();

  const gatewayReference = String(
    root?.transaction_id
    || root?.reference
    || root?.id
    || body?.transaction_id
    || ''
  ).trim();

  const rawStatus = root?.status || root?.transaction_status || root?.payment_status || body?.status || body?.transaction_status || '';
  const status = normalizeGatewayStatus(rawStatus);
  const amount = Number(root?.paid_amount ?? root?.gross_amount ?? root?.amount ?? body?.gross_amount ?? body?.amount ?? 0);

  return {
    orderRef,
    gatewayReference,
    rawStatus: String(rawStatus),
    status,
    amount: Number.isFinite(amount) ? amount : 0
  };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SELLER_MEDIA_LIMITS,
  SellerMediaError,
  buildCheckoutQrisImagePath,
  buildSellerLogoPublicUrl,
  detectSellerImageMime,
  isInternalSellerLogoUrl,
  parseSellerMediaUpload
} from './sellerMedia.js';
import {
  createPartnerQrisCharge,
  resolvePartnerQrisConfig,
  sanitizePartnerPaymentConfigForDashboard
} from './qrisGateway.js';

function makeWebpBuffer(sizeBytes = 64) {
  const buf = Buffer.alloc(Math.max(16, sizeBytes), 0x20);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(buf.length - 8, 4);
  buf.write('WEBP', 8, 'ascii');
  return buf;
}

function makePngBuffer(sizeBytes = 64) {
  const buf = Buffer.alloc(Math.max(16, sizeBytes), 0x00);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  return buf;
}

function makeJpegBuffer(sizeBytes = 64) {
  const buf = Buffer.alloc(Math.max(16, sizeBytes), 0x11);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  return buf;
}

test('detectSellerImageMime identifies valid WebP/PNG/JPEG and rejects SVG/HTML/text', () => {
  assert.equal(detectSellerImageMime(makeWebpBuffer()), 'image/webp');
  assert.equal(detectSellerImageMime(makePngBuffer()), 'image/png');
  assert.equal(detectSellerImageMime(makeJpegBuffer()), 'image/jpeg');
  assert.equal(detectSellerImageMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(detectSellerImageMime(Buffer.from('<html><script>alert(1)</script></html>')), null);
  assert.equal(detectSellerImageMime(Buffer.from('short')), null);
});

test('parseSellerMediaUpload enforces compression size caps and magic bytes for logo & qris_manual', () => {
  const logoBuf = makeWebpBuffer(18 * 1024);
  const parsedLogo = parseSellerMediaUpload('logo', {
    originalName: '../brand/my-logo.png',
    contentBase64: logoBuf.toString('base64')
  });
  assert.equal(parsedLogo.mimeType, 'image/webp');
  assert.equal(parsedLogo.byteSize, logoBuf.length);
  assert.equal(parsedLogo.originalName.endsWith('.webp'), true);
  assert.equal(parsedLogo.originalName.includes('/'), false);

  // Oversized logo (> 120 KB) rejected with 413
  const bigLogo = makePngBuffer(SELLER_MEDIA_LIMITS.logo.maxBytes + 1024);
  assert.throws(
    () => parseSellerMediaUpload('logo', { contentBase64: bigLogo.toString('base64') }),
    (err) => err instanceof SellerMediaError && err.status === 413
  );

  // Valid manual QRIS (180 KB <= 250 KB) via dataUrl
  const qrisBuf = makeJpegBuffer(180 * 1024);
  const parsedQris = parseSellerMediaUpload('qris_manual', {
    originalName: 'qris-toko.jpg',
    dataUrl: `data:image/jpeg;base64,${qrisBuf.toString('base64')}`
  });
  assert.equal(parsedQris.mimeType, 'image/jpeg');
  assert.equal(parsedQris.byteSize, qrisBuf.length);

  // Oversized manual QRIS (> 250 KB) rejected with 413
  const bigQris = makeWebpBuffer(SELLER_MEDIA_LIMITS.qris_manual.maxBytes + 2048);
  assert.throws(
    () => parseSellerMediaUpload('qris_manual', { contentBase64: bigQris.toString('base64') }),
    (err) => err instanceof SellerMediaError && err.status === 413
  );

  // SVG disguised as base64 rejected with 400
  const svgBuf = Buffer.from('<svg onload="alert(1)"></svg>');
  assert.throws(
    () => parseSellerMediaUpload('logo', { contentBase64: svgBuf.toString('base64') }),
    (err) => err instanceof SellerMediaError && err.status === 400
  );
});

test('seller logo and checkout QRIS URL helpers validate strictly', () => {
  const url = buildSellerLogoPublicUrl('SLR-1001', 1735572000000);
  assert.equal(url, '/api/public/sellers/SLR-1001/logo?v=1735572000000');
  assert.equal(isInternalSellerLogoUrl(url, 'SLR-1001'), true);
  assert.equal(isInternalSellerLogoUrl(url, 'SLR-9999'), false);
  assert.equal(isInternalSellerLogoUrl('https://evil.example/logo.png', 'SLR-1001'), false);
  assert.equal(buildCheckoutQrisImagePath('PAY-20261230-ABC123'), '/api/public/checkout/PAY-20261230-ABC123/qris-image');
});

test('qrisGateway resolves uploaded manual QRIS image into authenticated checkout image path', async () => {
  const sellerRow = {
    seller_id: 'SLR-42',
    payment_config: {
      qris_mode: 'partner_qris_static',
      qris_image_uploaded: true,
      qris_image_byte_size: 74200,
      qris_image_updated_at: '2026-12-30T15:00:00.000Z',
      qris_image_url: ''
    }
  };

  const resolved = resolvePartnerQrisConfig(sellerRow);
  assert.equal(resolved.qris_mode, 'partner_qris_static');
  assert.equal(resolved.hasUploadedQrisImage, true);

  const charge = await createPartnerQrisCharge(sellerRow, {
    orderRef: 'PAY-20261230-XYZ999',
    amount: 150221
  });
  assert.equal(charge.mode, 'static_image_qris');
  assert.equal(charge.provider, 'qris_image_upload');
  assert.equal(charge.qrisImageUrl, '/api/public/checkout/PAY-20261230-XYZ999/qris-image');

  const safeDashboard = sanitizePartnerPaymentConfigForDashboard(sellerRow.payment_config);
  assert.equal(safeDashboard.has_qris_image, true);
  assert.equal(safeDashboard.qris_image_uploaded, true);
  assert.equal(safeDashboard.qris_image_byte_size, 74200);
});

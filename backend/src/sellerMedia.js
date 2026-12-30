export const SELLER_MEDIA_LIMITS = {
  logo: {
    maxBytes: 120 * 1024,
    label: 'Logo Studio',
    defaultExt: '.webp'
  },
  qris_manual: {
    maxBytes: 250 * 1024,
    label: 'QRIS Manual',
    defaultExt: '.webp'
  }
};

export class SellerMediaError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'SellerMediaError';
    this.status = status;
  }
}

export function detectSellerImageMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89
    && buffer[1] === 0x50
    && buffer[2] === 0x4e
    && buffer[3] === 0x47
    && buffer[4] === 0x0d
    && buffer[5] === 0x0a
    && buffer[6] === 0x1a
    && buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF'
    && buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function parseSellerMediaUpload(assetKind, body = {}) {
  const spec = SELLER_MEDIA_LIMITS[assetKind];
  if (!spec) {
    throw new SellerMediaError('Jenis aset seller tidak dikenali.', 400);
  }

  let rawBase64 = String(body?.contentBase64 || '').trim();
  const dataUrl = String(body?.dataUrl || '').trim();
  if (!rawBase64 && dataUrl) {
    const match = dataUrl.match(/^data:image\/(?:webp|png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      throw new SellerMediaError(`Format ${spec.label} harus berupa gambar WebP, PNG, atau JPG.`, 400);
    }
    rawBase64 = match[1];
  }
  rawBase64 = rawBase64.replace(/\s+/g, '');

  if (!rawBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(rawBase64)) {
    throw new SellerMediaError(`Data gambar ${spec.label} tidak valid.`, 400);
  }

  // Guard before Buffer allocation (base64 expands binary by 4/3)
  const maxBase64Chars = Math.ceil((spec.maxBytes * 4) / 3) + 16;
  if (rawBase64.length > maxBase64Chars) {
    const maxKb = Math.round(spec.maxBytes / 1024);
    throw new SellerMediaError(
      `Ukuran ${spec.label} terlalu besar setelah kompresi (maksimum ${maxKb} KB agar tidak membebani server).`,
      413
    );
  }

  const fileData = Buffer.from(rawBase64, 'base64');
  if (!fileData.length) {
    throw new SellerMediaError(`File ${spec.label} kosong.`, 400);
  }
  if (fileData.length > spec.maxBytes) {
    const maxKb = Math.round(spec.maxBytes / 1024);
    throw new SellerMediaError(
      `Ukuran ${spec.label} melebihi batas maksimum ${maxKb} KB.`,
      413
    );
  }

  const detectedMime = detectSellerImageMime(fileData);
  if (!detectedMime) {
    throw new SellerMediaError(
      `File ${spec.label} bukan gambar WebP, PNG, atau JPG yang valid.`,
      400
    );
  }

  const ext = detectedMime === 'image/webp' ? '.webp' : detectedMime === 'image/png' ? '.png' : '.jpg';
  const rawName = String(body?.originalName || `${assetKind}${ext}`)
    .trim()
    .replace(/[\r\n\\/"<>|?*]/g, '_')
    .slice(0, 160);
  const baseName = rawName.replace(/\.[^.]+$/, '') || assetKind;
  const originalName = `${baseName}${ext}`;

  return {
    assetKind,
    mimeType: detectedMime,
    originalName,
    byteSize: fileData.length,
    fileData
  };
}

export function buildSellerLogoPublicUrl(sellerId, versionMs = Date.now()) {
  const cleanId = encodeURIComponent(String(sellerId || '').trim());
  const ver = Math.max(1, Math.floor(Number(versionMs) || Date.now()));
  return `/api/public/sellers/${cleanId}/logo?v=${ver}`;
}

export function isInternalSellerLogoUrl(url, sellerId) {
  const raw = String(url || '').trim();
  if (!raw || !sellerId) return false;
  const cleanId = String(sellerId).trim();
  const escaped = cleanId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const encodedEscaped = encodeURIComponent(cleanId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^/api/public/sellers/(?:${escaped}|${encodedEscaped})/logo(?:\\?v=\\d+)?$`, 'i');
  return pattern.test(raw);
}

export function buildCheckoutQrisImagePath(orderRef) {
  return `/api/public/checkout/${encodeURIComponent(String(orderRef || '').trim())}/qris-image`;
}

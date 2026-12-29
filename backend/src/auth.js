import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { expireDueSellers, getAdminAccess, getAffiliateProfile, getSellerWorkspaceStatus } from './db.js';

export function createToken(admin) {
  return jwt.sign(
    {
      sub: admin.id,
      email: admin.email,
      name: admin.display_name,
      tv: Number(admin.token_version || 1)
    },
    config.jwtSecret,
    { expiresIn: '8h', algorithm: 'HS256' }
  );
}

export async function requireAuth(req, res, next) {
  const token = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : null;

  if (!token) return res.status(401).json({ message: 'Authentication required.' });

  try {
    const claims = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    await expireDueSellers();
    const admin = await getAdminAccess(claims.sub);
    if (!admin || !admin.is_active) return res.status(401).json({ message: 'Your account is no longer active.' });
    // Revoke tokens issued prior to logout, password change, or admin disable
    const currentTv = Number(admin.token_version || 1);
    const tokenTv = claims.tv === undefined ? 1 : Number(claims.tv);
    if (tokenTv !== currentTv) {
      return res.status(401).json({ message: 'Your session has been revoked. Please sign in again.' });
    }
    req.admin = { ...claims, ...admin };
    req.sellerWorkspace = await getSellerWorkspaceStatus(admin.id);
    req.affiliateProfile = await getAffiliateProfile(admin.id);
    return next();
  } catch {
    return res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
  }
}

export function requireActiveSeller(req, res, next) {
  if (!req.sellerWorkspace || !req.sellerWorkspace.is_locked) return next();
  const seller = req.sellerWorkspace;
  const expiry = seller.expiry_date || 'masa aktif';
  return res.status(423).json({
    message: `Akses seller dinonaktifkan. Masa aktif berakhir pada ${expiry}; selesaikan pembayaran langganan via QRIS untuk mengaktifkan kembali layanan.`,
    seller
  });
}

export function requireResellerStorefront(req, res, next) {
  if (req.sellerWorkspace && req.sellerWorkspace.partner_type === 'mitra_wo') {
    return res.status(403).json({
      message: 'Fitur Landing Page & Etalase publik khusus untuk kategori Reseller. Akun Mitra Wedding Organizer berfokus langsung pada pengelolaan klien & Design Studio.'
    });
  }
  return next();
}

export function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.admin?.permissions?.includes(permission)) {
      return res.status(403).json({ message: 'You do not have permission to perform this action.' });
    }
    return next();
  };
}

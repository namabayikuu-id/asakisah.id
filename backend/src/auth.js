import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { expireDueSellers, getAdminAccess, getSellerWorkspaceStatus } from './db.js';

export function createToken(admin) {
  return jwt.sign(
    { sub: admin.id, email: admin.email, name: admin.display_name },
    config.jwtSecret,
    { expiresIn: '8h' }
  );
}

export async function requireAuth(req, res, next) {
  const token = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7)
    : null;

  if (!token) return res.status(401).json({ message: 'Authentication required.' });

  try {
    const claims = jwt.verify(token, config.jwtSecret);
    await expireDueSellers();
    const admin = await getAdminAccess(claims.sub);
    if (!admin || !admin.is_active) return res.status(401).json({ message: 'Your account is no longer active.' });
    req.admin = { ...claims, ...admin };
    req.sellerWorkspace = await getSellerWorkspaceStatus(admin.id);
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
    message: `Akses seller dinonaktifkan. Masa aktif berakhir pada ${expiry}; selesaikan pembayaran untuk mengaktifkan kembali layanan.`,
    seller
  });
}

export function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.admin?.permissions?.includes(permission)) {
      return res.status(403).json({ message: 'You do not have permission to perform this action.' });
    }
    return next();
  };
}


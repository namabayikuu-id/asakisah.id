import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import { pool } from './db.js';

async function main() {
  const raw = fs.readFileSync(0, 'utf8').trim();
  if (!raw) {
    throw new Error('Missing JSON payload on stdin.');
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new Error('Invalid JSON payload on stdin.');
  }

  const email = String(payload?.email || '').trim().toLowerCase();
  const password = String(payload?.password || '');

  if (!/^\S+@\S+\.\S+$/.test(email)) {
    throw new Error('ADMIN_RESET_EMAIL must be a valid email address.');
  }
  if (password.length < 8) {
    throw new Error('ADMIN_RESET_PASSWORD must be at least 8 characters long.');
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const roleRes = await client.query(
      "SELECT id FROM roles WHERE role_key = 'master_admin' LIMIT 1"
    );
    if (!roleRes.rows[0]) {
      throw new Error('master_admin role not found in database.');
    }

    const adminRes = await client.query(
      `INSERT INTO admins (email, display_name, password_hash, is_active)
       VALUES ($1, 'Master Admin', $2, TRUE)
       ON CONFLICT (email) DO UPDATE
         SET password_hash = EXCLUDED.password_hash,
             is_active = TRUE,
             token_version = admins.token_version + 1
       RETURNING id`,
      [email, passwordHash]
    );
    const adminId = adminRes.rows[0].id;

    await client.query(
      `INSERT INTO admin_roles (admin_id, role_id)
       VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [adminId, roleRes.rows[0].id]
    );

    await client.query('COMMIT');
    console.log(`Master admin account ready (admin_id=${adminId}).`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Admin reset failed.');
  process.exitCode = 1;
} finally {
  await pool.end().catch(() => {});
}

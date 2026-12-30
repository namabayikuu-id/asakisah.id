import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import {
  DEFAULT_ADMIN_GOOGLE_EMAILS,
  GoogleAuthError,
  createGoogleIdTokenVerifier,
  decryptPortalKey,
  encryptPortalKey,
  generateAdminPortalKey,
  hashPortalKey,
  isAllowedAdminGoogleEmail,
  parseAllowedAdminGoogleEmails,
  verifyAdminPortalGate
} from './googleAuth.js';

function createRsaFixture(kid) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  jwk.kid = kid;
  jwk.use = 'sig';
  jwk.alg = 'RS256';
  return { kid, jwk, privateKey };
}

function makeMockJwksFetch(getKeys, { maxAge = 3600 } = {}) {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return {
      ok: true,
      headers: {
        get: (name) => (String(name).toLowerCase() === 'cache-control' ? `public, max-age=${maxAge}` : null)
      },
      json: async () => ({ keys: getKeys() })
    };
  };
  return { fetchImpl, getCalls: () => calls };
}

const CLIENT_ID = '1234567890-testclient.apps.googleusercontent.com';

test('parseAllowedAdminGoogleEmails defaults strictly to samuelandi1403@gmail.com', () => {
  assert.deepEqual(DEFAULT_ADMIN_GOOGLE_EMAILS, ['samuelandi1403@gmail.com']);
  assert.deepEqual(parseAllowedAdminGoogleEmails(''), ['samuelandi1403@gmail.com']);
  assert.deepEqual(parseAllowedAdminGoogleEmails('  SamuelAndi1403@GMAIL.COM  '), ['samuelandi1403@gmail.com']);
  assert.deepEqual(
    parseAllowedAdminGoogleEmails('invalid, samuelandi1403@gmail.com, SAMUELANDI1403@gmail.com'),
    ['samuelandi1403@gmail.com']
  );
});

test('isAllowedAdminGoogleEmail permits only exact allowlisted administrator email', () => {
  assert.equal(isAllowedAdminGoogleEmail('samuelandi1403@gmail.com'), true);
  assert.equal(isAllowedAdminGoogleEmail('  SamuelAndi1403@Gmail.com '), true);
  assert.equal(isAllowedAdminGoogleEmail('other@gmail.com'), false);
  assert.equal(isAllowedAdminGoogleEmail('samuelandi1403+alias@gmail.com'), false);
  assert.equal(isAllowedAdminGoogleEmail('samuelandi1403@googlemail.com'), false);
  assert.equal(isAllowedAdminGoogleEmail('admin@asakisah.id'), false);
  assert.equal(isAllowedAdminGoogleEmail(''), false);
});

test('verifyGoogleIdToken accepts valid RS256 Google ID token and caches JWKS', async () => {
  const key1 = createRsaFixture('kid-1');
  const mock = makeMockJwksFetch(() => [key1.jwk]);
  const verify = createGoogleIdTokenVerifier({ fetchImpl: mock.fetchImpl });

  const token = jwt.sign(
    {
      sub: 'google-sub-001',
      email: 'SamuelAndi1403@gmail.com',
      email_verified: true,
      name: 'Samuel Andi',
      azp: CLIENT_ID
    },
    key1.privateKey,
    {
      algorithm: 'RS256',
      keyid: key1.kid,
      audience: CLIENT_ID,
      issuer: 'https://accounts.google.com',
      expiresIn: '10m'
    }
  );

  const user = await verify(token, { clientId: CLIENT_ID });
  assert.deepEqual(user, {
    sub: 'google-sub-001',
    email: 'samuelandi1403@gmail.com',
    emailVerified: true,
    name: 'Samuel Andi',
    picture: ''
  });
  assert.equal(isAllowedAdminGoogleEmail(user.email), true);

  // Second verification reuses cached JWKS without another network fetch
  await verify(token, { clientId: CLIENT_ID });
  assert.equal(mock.getCalls(), 1);
});

test('verifyGoogleIdToken rejects unverified email, wrong audience, wrong azp, wrong issuer, expired, and non-RS256 tokens', async () => {
  const key1 = createRsaFixture('kid-1');
  const mock = makeMockJwksFetch(() => [key1.jwk]);
  const verify = createGoogleIdTokenVerifier({ fetchImpl: mock.fetchImpl, minRefreshIntervalMs: 0 });

  const signToken = (payload, options = {}) => jwt.sign(
    {
      sub: 'google-sub-001',
      email: 'samuelandi1403@gmail.com',
      email_verified: true,
      azp: CLIENT_ID,
      ...payload
    },
    key1.privateKey,
    {
      algorithm: 'RS256',
      keyid: key1.kid,
      audience: CLIENT_ID,
      issuer: 'https://accounts.google.com',
      expiresIn: '10m',
      ...options
    }
  );

  await assert.rejects(
    verify(signToken({ email_verified: false }), { clientId: CLIENT_ID }),
    (err) => err instanceof GoogleAuthError && err.status === 401
  );

  await assert.rejects(
    verify(signToken({}, { audience: 'other-client.apps.googleusercontent.com' }), { clientId: CLIENT_ID }),
    (err) => err instanceof GoogleAuthError && err.status === 401
  );

  await assert.rejects(
    verify(signToken({ azp: 'wrong-azp.apps.googleusercontent.com' }), { clientId: CLIENT_ID }),
    (err) => err instanceof GoogleAuthError && err.status === 401
  );

  await assert.rejects(
    verify(signToken({}, { issuer: 'https://evil.example.com' }), { clientId: CLIENT_ID }),
    (err) => err instanceof GoogleAuthError && err.status === 401
  );

  await assert.rejects(
    verify(signToken({}, { expiresIn: -60 }), { clientId: CLIENT_ID }),
    (err) => err instanceof GoogleAuthError && err.status === 401
  );

  const hs256Token = jwt.sign(
    { sub: '123', email: 'samuelandi1403@gmail.com', email_verified: true },
    'fake-secret',
    { algorithm: 'HS256', keyid: key1.kid, audience: CLIENT_ID, issuer: 'https://accounts.google.com' }
  );
  await assert.rejects(
    verify(hs256Token, { clientId: CLIENT_ID }),
    (err) => err instanceof GoogleAuthError && err.status === 401
  );

  await assert.rejects(
    verify(signToken({}), { clientId: '' }),
    (err) => err instanceof GoogleAuthError && err.status === 503
  );
});

test('verifyGoogleIdToken refreshes JWKS on key rotation and rejects unknown keys', async () => {
  const key1 = createRsaFixture('kid-old');
  const key2 = createRsaFixture('kid-new');
  let activeKeys = [key1.jwk];
  const mock = makeMockJwksFetch(() => activeKeys);
  const verify = createGoogleIdTokenVerifier({ fetchImpl: mock.fetchImpl, minRefreshIntervalMs: 0 });

  const token1 = jwt.sign(
    { sub: 'sub-1', email: 'samuelandi1403@gmail.com', email_verified: true },
    key1.privateKey,
    { algorithm: 'RS256', keyid: key1.kid, audience: CLIENT_ID, issuer: 'accounts.google.com', expiresIn: '5m' }
  );
  const res1 = await verify(token1, { clientId: CLIENT_ID });
  assert.equal(res1.email, 'samuelandi1403@gmail.com');
  assert.equal(mock.getCalls(), 1);

  // Rotate to key2
  activeKeys = [key2.jwk];
  const token2 = jwt.sign(
    { sub: 'sub-1', email: 'samuelandi1403@gmail.com', email_verified: true },
    key2.privateKey,
    { algorithm: 'RS256', keyid: key2.kid, audience: CLIENT_ID, issuer: 'https://accounts.google.com', expiresIn: '5m' }
  );
  const res2 = await verify(token2, { clientId: CLIENT_ID });
  assert.equal(res2.email, 'samuelandi1403@gmail.com');
  assert.equal(mock.getCalls(), 2);

  // Unknown key fails cleanly
  const rogue = createRsaFixture('kid-rogue');
  const rogueToken = jwt.sign(
    { sub: 'sub-1', email: 'samuelandi1403@gmail.com', email_verified: true },
    rogue.privateKey,
    { algorithm: 'RS256', keyid: rogue.kid, audience: CLIENT_ID, issuer: 'https://accounts.google.com', expiresIn: '5m' }
  );
  await assert.rejects(
    verify(rogueToken, { clientId: CLIENT_ID }),
    (err) => err instanceof GoogleAuthError && err.status === 401
  );
});

test('verifyAdminPortalGate enforces secret key in constant time when configured and intent fallback otherwise', () => {
  const secret = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08';
  assert.equal(verifyAdminPortalGate({ configuredKey: secret, providedKey: secret }), true);
  assert.equal(verifyAdminPortalGate({ configuredKey: secret, providedKey: `${secret}x` }), false);
  assert.equal(verifyAdminPortalGate({ configuredKey: secret, providedKey: 'wrong-key' }), false);
  assert.equal(verifyAdminPortalGate({ configuredKey: secret, providedKey: '', providedIntent: '1' }), false);
  assert.equal(verifyAdminPortalGate({ configuredKey: '', providedKey: '', providedIntent: '1' }), true);
  assert.equal(verifyAdminPortalGate({ configuredKey: '', providedKey: '', providedIntent: '' }), false);
});

test('DB-backed portal key generation, AES-256-GCM encryption, and SHA-256 hash verification', () => {
  const jwtSecret = 'test-super-secret-jwt-key-at-least-32-chars-long';
  const generated = generateAdminPortalKey();
  assert.equal(generated.length, 32);

  const hash = hashPortalKey(generated);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(verifyAdminPortalGate({ configuredKeyHash: hash, providedKey: generated }), true);
  assert.equal(verifyAdminPortalGate({ configuredKeyHash: hash, providedKey: 'wrong-key' }), false);
  assert.equal(verifyAdminPortalGate({ configuredKeyHash: hash, providedKey: '', providedIntent: '1' }), false);

  const encrypted = encryptPortalKey(generated, jwtSecret);
  assert.equal(decryptPortalKey(encrypted, jwtSecret), generated);
  assert.equal(decryptPortalKey(encrypted, 'different-jwt-secret'), '');
  assert.equal(decryptPortalKey({ ...encrypted, tag: Buffer.alloc(16).toString('base64') }, jwtSecret), '');
});



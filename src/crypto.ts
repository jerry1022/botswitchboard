import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** HMAC-SHA256 for high-entropy opaque OAuth codes, CSRF values, and refresh tokens. */
export function hashOpaqueToken(token: string, hmacKey: string): string {
  return createHmac('sha256', hmacKey).update(token, 'utf8').digest('hex');
}

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 32;

/** Store an OAuth client secret with scrypt and a random salt. */
export function hashClientSecret(secret: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(secret, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function verifyClientSecret(secret: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (n !== SCRYPT_N || r !== SCRYPT_R || p !== SCRYPT_P) return false;
  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(parts[4] ?? '', 'base64url');
    expected = Buffer.from(parts[5] ?? '', 'base64url');
  } catch {
    return false;
  }
  if (salt.length < 16 || expected.length !== SCRYPT_KEYLEN) return false;
  const actual = scryptSync(secret, salt, expected.length, { N: n, r, p });
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

/** Constant-time string compare. Hashes both sides so length cannot short-circuit. */
export function safeEqual(left: string, right: string): boolean {
  const a = createHash('sha256').update(left, 'utf8').digest();
  const b = createHash('sha256').update(right, 'utf8').digest();
  return timingSafeEqual(a, b);
}

/** Constant-time compare for already-encoded hex digests of equal expected length. */
export function safeEqualHex(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

const DUMMY_TOKEN_HASH = hashToken('botswitchboard-dummy-token');

export function dummyTokenHash(): string {
  return DUMMY_TOKEN_HASH;
}

export function createToken(): string {
  return `bsb_${randomBytes(32).toString('base64url')}`;
}

export function createSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function createId(prefix: string): string {
  return `${prefix}_${randomBytes(9).toString('base64url')}`;
}

export function signBody(body: string, secret: string): string {
  const hex = createHmac('sha256', secret).update(body, 'utf8').digest('hex');
  return `sha256=${hex}`;
}

export function verifySignature(body: string, secret: string, header: string): boolean {
  return safeEqual(signBody(body, secret), header);
}

/** HMAC-SHA256 over `${timestamp}.${body}` for replay-aware webhook signatures. */
export function signTimestampedBody(body: string, secret: string, timestamp: string): string {
  const hex = createHmac('sha256', secret).update(`${timestamp}.${body}`, 'utf8').digest('hex');
  return `sha256=${hex}`;
}

export function verifyTimestampedSignature(body: string, secret: string, timestamp: string, header: string): boolean {
  return safeEqual(signTimestampedBody(body, secret, timestamp), header);
}

export function redactSecrets(value: string): string {
  return value
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/([?&]token=)[^&\s#]+/gi, '$1[redacted]')
    .replace(/sha256=[a-f0-9]+/gi, 'sha256=[redacted]')
    .replace(/\bbsb_[A-Za-z0-9_-]+\b/g, 'bsb_[redacted]')
    .replace(/("(?:token|adminToken|wakeSecret|wakeAuthorization)"\s*:\s*")[^"]*(")/g, '$1[redacted]$2');
}

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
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

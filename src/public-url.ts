import { isIP } from 'node:net';
import { isLoopbackIp, stripIpBrackets } from './ssrf.js';

export const PUBLIC_URL_ENV = 'BOTSWITCHBOARD_PUBLIC_URL';

export class PublicUrlError extends Error {
  readonly code: 'public_url_invalid' | 'public_url_https_required';

  constructor(code: PublicUrlError['code'], message: string) {
    super(message);
    this.name = 'PublicUrlError';
    this.code = code;
  }
}

function hostnameIsLoopback(hostname: string): boolean {
  const host = stripIpBrackets(hostname.trim().toLowerCase());
  if (host === 'localhost' || host === 'localhost.localdomain') return true;
  if (host === '0.0.0.0' || host === '::' || host === '::0') return true;
  if (isIP(host) !== 0) return isLoopbackIp(host);
  return false;
}

/**
 * Normalize a public base URL. Loopback origins may stay on http.
 * Any other host must use https.
 */
export function validatePublicUrl(raw: string): string {
  if (typeof raw !== 'string') {
    throw new PublicUrlError('public_url_invalid', 'Public URL is invalid');
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new PublicUrlError('public_url_invalid', 'Public URL is invalid');
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new PublicUrlError('public_url_invalid', 'Public URL is invalid');
  }
  if (url.username || url.password) {
    throw new PublicUrlError('public_url_invalid', 'Public URL must not include credentials');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new PublicUrlError('public_url_invalid', 'Public URL must be http or https');
  }
  if (url.search || url.hash) {
    throw new PublicUrlError('public_url_invalid', 'Public URL must not include a query or fragment');
  }
  const loopback = hostnameIsLoopback(url.hostname);
  if (!loopback && url.protocol !== 'https:') {
    throw new PublicUrlError('public_url_https_required', 'Non-loopback public URLs must use https://');
  }
  const path = url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '');
  return `${url.protocol}//${url.host}${path}`;
}

export function resolveConfiguredPublicUrl(input: {
  fileUrl?: string | null;
  fallback: string;
  env?: NodeJS.ProcessEnv;
}): string {
  const env = input.env ?? process.env;
  const fromEnv = env[PUBLIC_URL_ENV]?.trim();
  const candidate = fromEnv || input.fileUrl?.trim() || input.fallback;
  return validatePublicUrl(candidate);
}

export function isLoopbackPublicUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return hostnameIsLoopback(url.hostname);
  } catch {
    return false;
  }
}

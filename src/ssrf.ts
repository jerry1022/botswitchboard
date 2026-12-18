import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const blockV4 = new BlockList();
blockV4.addSubnet('0.0.0.0', 8, 'ipv4');
blockV4.addSubnet('10.0.0.0', 8, 'ipv4');
blockV4.addSubnet('100.64.0.0', 10, 'ipv4');
blockV4.addSubnet('127.0.0.0', 8, 'ipv4');
blockV4.addSubnet('169.254.0.0', 16, 'ipv4');
blockV4.addSubnet('172.16.0.0', 12, 'ipv4');
blockV4.addSubnet('192.0.0.0', 24, 'ipv4');
blockV4.addSubnet('192.0.2.0', 24, 'ipv4');
blockV4.addSubnet('192.168.0.0', 16, 'ipv4');
blockV4.addSubnet('198.51.100.0', 24, 'ipv4');
blockV4.addSubnet('203.0.113.0', 24, 'ipv4');
blockV4.addSubnet('224.0.0.0', 4, 'ipv4');
blockV4.addSubnet('240.0.0.0', 4, 'ipv4');
blockV4.addAddress('255.255.255.255', 'ipv4');

const blockV6 = new BlockList();
blockV6.addAddress('::', 'ipv6');
blockV6.addAddress('::1', 'ipv6');
blockV6.addSubnet('fc00::', 7, 'ipv6');
blockV6.addSubnet('fe80::', 10, 'ipv6');
blockV6.addSubnet('ff00::', 8, 'ipv6');

const BLOCKED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.internal',
]);

export type LookupAddresses = (hostname: string) => Promise<string[]>;

export class WebhookUrlError extends Error {
  readonly code: 'webhook_url_invalid' | 'webhook_url_blocked' | 'webhook_dns_failed';

  constructor(code: WebhookUrlError['code']) {
    super(code);
    this.name = 'WebhookUrlError';
    this.code = code;
  }
}

export interface ResolvedWebhook {
  url: URL;
  addresses: string[];
}

export function stripIpBrackets(host: string): string {
  if (host.startsWith('[') && host.endsWith(']')) return host.slice(1, -1);
  return host;
}

function mappedIpv4(ip: string): string | null {
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (dotted?.[1]) return dotted[1];
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
  if (!hex?.[1] || !hex[2]) return null;
  const hi = Number.parseInt(hex[1], 16);
  const lo = Number.parseInt(hex[2], 16);
  if (!Number.isFinite(hi) || !Number.isFinite(lo)) return null;
  return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
}

/** True for loopback, private, link-local, multicast, reserved, and cloud-metadata addresses. */
export function isBlockedIp(raw: string): boolean {
  const ip = stripIpBrackets(raw.trim().toLowerCase());
  const family = isIP(ip);
  if (family === 4) return blockV4.check(ip, 'ipv4');
  if (family === 6) {
    if (blockV6.check(ip, 'ipv6')) return true;
    const mapped = mappedIpv4(ip);
    if (mapped) return blockV4.check(mapped, 'ipv4');
    return false;
  }
  return true;
}

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return true;
  if (BLOCKED_HOSTS.has(host)) return true;
  if (host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host.includes('%')) return true;
  return false;
}

export async function defaultLookup(hostname: string): Promise<string[]> {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => record.address);
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error('dns timeout')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Validate an outbound webhook URL.
 * Private, loopback, link-local, and metadata targets are rejected unless
 * `allowPrivate` is set (local dev and tests only).
 * DNS answers are pinned by the caller so a later rebinding lookup is not used.
 */
export async function resolveWebhook(
  raw: string,
  options: { allowPrivate: boolean; lookupImpl?: LookupAddresses; dnsTimeoutMs?: number },
): Promise<ResolvedWebhook> {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048) {
    throw new WebhookUrlError('webhook_url_invalid');
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new WebhookUrlError('webhook_url_invalid');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new WebhookUrlError('webhook_url_invalid');
  }
  if (url.username || url.password) {
    throw new WebhookUrlError('webhook_url_invalid');
  }
  const host = stripIpBrackets(url.hostname);
  if (!host) throw new WebhookUrlError('webhook_url_invalid');

  const family = isIP(host);
  if (!options.allowPrivate && isBlockedHostname(host)) {
    throw new WebhookUrlError('webhook_url_blocked');
  }

  let addresses: string[];
  if (family !== 0) {
    addresses = [host];
  } else {
    try {
      const lookupImpl = options.lookupImpl ?? defaultLookup;
      addresses = await withTimeout(lookupImpl(host), options.dnsTimeoutMs ?? 2000);
    } catch {
      throw new WebhookUrlError('webhook_dns_failed');
    }
  }

  if (addresses.length === 0) throw new WebhookUrlError('webhook_dns_failed');
  if (!options.allowPrivate) {
    for (const address of addresses) {
      if (isBlockedIp(address)) throw new WebhookUrlError('webhook_url_blocked');
    }
  } else {
    for (const address of addresses) {
      if (isIP(stripIpBrackets(address)) === 0) throw new WebhookUrlError('webhook_dns_failed');
    }
  }

  return { url, addresses };
}

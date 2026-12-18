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
blockV6.addSubnet('::', 96, 'ipv6');
blockV6.addSubnet('fc00::', 7, 'ipv6');
blockV6.addSubnet('fe80::', 10, 'ipv6');
blockV6.addSubnet('ff00::', 8, 'ipv6');
blockV6.addSubnet('64:ff9b::', 96, 'ipv6');
blockV6.addSubnet('64:ff9b:1::', 48, 'ipv6');
blockV6.addSubnet('2002::', 16, 'ipv6');
blockV6.addSubnet('2001:0::', 32, 'ipv6');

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

function ipv4FromHextets(hi: number, lo: number): string | null {
  if (!Number.isInteger(hi) || !Number.isInteger(lo) || hi < 0 || lo < 0 || hi > 0xffff || lo > 0xffff) return null;
  return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
}

function expandIpv6(ip: string): number[] | null {
  const dotted = /^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  let normalized = ip;
  if (dotted?.[1] && dotted[2] && dotted[3] && dotted[4] && dotted[5]) {
    const octets = [dotted[2], dotted[3], dotted[4], dotted[5]].map((part) => Number(part));
    if (octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
    const hi = ((octets[0] ?? 0) << 8) | (octets[1] ?? 0);
    const lo = ((octets[2] ?? 0) << 8) | (octets[3] ?? 0);
    normalized = `${dotted[1]}${hi.toString(16)}:${lo.toString(16)}`;
  }
  const halves = normalized.split('::');
  if (halves.length > 2) return null;
  const parseSide = (side: string | undefined): number[] | null => {
    if (!side) return [];
    const parts = side.split(':');
    const numbers = parts.map((part) => Number.parseInt(part, 16));
    if (numbers.some((part) => !Number.isInteger(part) || part < 0 || part > 0xffff)) return null;
    return numbers;
  };
  const left = parseSide(halves[0]);
  const right = halves.length === 2 ? parseSide(halves[1]) : [];
  if (!left || !right) return null;
  if (halves.length === 1) return left.length === 8 ? left : null;
  const missing = 8 - left.length - right.length;
  if (missing < 0) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

/** Pull an IPv4 address out of mapped, compatible, NAT64, 6to4, or Teredo forms. */
export function embeddedIpv4(ip: string): string | null {
  const lower = ip.toLowerCase();
  const mappedDotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(lower);
  if (mappedDotted?.[1]) return mappedDotted[1];
  const parts = expandIpv6(lower);
  if (!parts || parts.length !== 8) return null;
  const [p0, p1, p2, p3, p4, p5, p6, p7] = parts;
  if (p0 === undefined || p1 === undefined || p2 === undefined || p6 === undefined || p7 === undefined) return null;
  if (p0 === 0 && p1 === 0 && p2 === 0 && p3 === 0 && p4 === 0 && p5 === 0xffff) return ipv4FromHextets(p6, p7);
  if (p0 === 0 && p1 === 0 && p2 === 0 && p3 === 0 && p4 === 0 && p5 === 0) return ipv4FromHextets(p6, p7);
  if (p0 === 0x64 && p1 === 0xff9b && p2 === 0 && p3 === 0 && p4 === 0 && p5 === 0) return ipv4FromHextets(p6, p7);
  if (p0 === 0x64 && p1 === 0xff9b && p2 === 1) return ipv4FromHextets(p6, p7);
  if (p0 === 0x2002) return ipv4FromHextets(p1, p2);
  if (p0 === 0x2001 && p1 === 0) return ipv4FromHextets(p6 ^ 0xffff, p7 ^ 0xffff);
  return null;
}

/** True for loopback, private, link-local, multicast, reserved, metadata, and IPv4-embedding ranges. */
export function isBlockedIp(raw: string): boolean {
  const ip = stripIpBrackets(raw.trim().toLowerCase());
  const family = isIP(ip);
  if (family === 4) return blockV4.check(ip, 'ipv4');
  if (family === 6) {
    if (blockV6.check(ip, 'ipv6')) return true;
    const embedded = embeddedIpv4(ip);
    if (embedded && isIP(embedded) === 4) return blockV4.check(embedded, 'ipv4');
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

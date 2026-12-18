/**
 * Default external https hosts the menu-bar shell may open in the OS browser.
 * Empty on purpose: add a hostname only after review. Matching is exact.
 */
export const EXTERNAL_HTTPS_ALLOWLIST: readonly string[] = [];

export interface NavigationPolicy {
  port: number;
  externalHttpsHosts?: readonly string[];
}

export type WindowOpenDecision = { action: 'deny'; openExternal?: string };

function parseHttpUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

/** True only for the local dashboard origin: http://127.0.0.1:<port> with no credentials. */
export function isDashboardUrl(raw: string, port: number): boolean {
  if (!Number.isInteger(port) || port < 0 || port > 65535) return false;
  const url = parseHttpUrl(raw);
  if (!url) return false;
  if (url.protocol !== 'http:') return false;
  if (url.hostname !== '127.0.0.1') return false;
  if (url.port !== String(port)) return false;
  if (url.username !== '' || url.password !== '') return false;
  return true;
}

/** In-window navigation. Anything except the dashboard origin is denied. */
export function classifyNavigation(raw: string, policy: NavigationPolicy): 'allow' | 'deny' {
  return isDashboardUrl(raw, policy.port) ? 'allow' : 'deny';
}

function allowListedHttps(raw: string, hosts: readonly string[]): string | null {
  const url = parseHttpUrl(raw);
  if (!url) return null;
  if (url.protocol !== 'https:') return null;
  if (url.username !== '' || url.password !== '') return null;
  const host = url.hostname.toLowerCase();
  if (host.length === 0 || !hosts.includes(host)) return null;
  url.hostname = host;
  return url.toString();
}

/**
 * New windows are always denied. An allow-listed https URL may be handed to the OS browser.
 */
export function classifyWindowOpen(raw: string, policy: NavigationPolicy): WindowOpenDecision {
  const hosts = policy.externalHttpsHosts ?? EXTERNAL_HTTPS_ALLOWLIST;
  const external = allowListedHttps(raw, hosts);
  if (external) return { action: 'deny', openExternal: external };
  return { action: 'deny' };
}

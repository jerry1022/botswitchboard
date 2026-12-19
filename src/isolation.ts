import type { NextFunction, Request, Response } from 'express';
import { isLoopbackIp } from './ssrf.js';

const PROXY_HEADERS = ['x-forwarded-for', 'x-forwarded-host', 'cf-connecting-ip', 'forwarded'] as const;

export function hasProxyHeaders(req: Request): boolean {
  for (const name of PROXY_HEADERS) {
    const value = req.get(name);
    if (typeof value === 'string' && value.trim()) return true;
  }
  return false;
}

export function remoteAddressIsLoopback(req: Request): boolean {
  const raw = req.socket.remoteAddress;
  if (!raw) return false;
  return isLoopbackIp(raw);
}

/** Direct loopback with no reverse-proxy headers. Admin and dashboard stay on this path. */
export function isAdminLocalRequest(req: Request): boolean {
  return remoteAddressIsLoopback(req) && !hasProxyHeaders(req);
}

export function isPublicOauthPath(path: string): boolean {
  if (path === '/.well-known/oauth-protected-resource') return true;
  if (path === '/.well-known/oauth-protected-resource/mcp') return true;
  if (path === '/.well-known/oauth-authorization-server') return true;
  if (path === '/oauth/register' || path === '/oauth/authorize' || path === '/oauth/token') return true;
  if (path === '/oauth/consent.css') return true;
  return false;
}

export function isPublicBridgePath(req: Request): boolean {
  const path = req.path || '';
  if (path === '/health') return true;
  if (path === '/mcp' || path.startsWith('/mcp/')) return true;
  if (req.method === 'OPTIONS' && (path === '/mcp' || path.startsWith('/mcp/'))) return true;
  if (path.startsWith('/api/webhooks/inbound/')) return true;
  if (isPublicOauthPath(path)) return true;
  return false;
}

export function adminLocalIsolation(req: Request, res: Response, next: NextFunction): void {
  if (isAdminLocalRequest(req) || isPublicBridgePath(req)) {
    next();
    return;
  }
  res.setHeader('cache-control', 'no-store');
  if (req.path.startsWith('/api/')) {
    res.status(403).json({ error: 'forbidden', message: 'Admin and dashboard routes are loopback-only' });
    return;
  }
  res.status(403).type('text/plain').send('Forbidden');
}

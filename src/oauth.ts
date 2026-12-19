import { createHash, randomBytes } from 'node:crypto';
import { safeEqual } from './crypto.js';

export const OAUTH_SCOPE = 'mcp';
export const AUTH_CODE_TTL_MS = 120_000;
export const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000;
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const CSRF_TTL_MS = 10 * 60 * 1000;
export const MAX_OAUTH_CLIENTS = 50;
export const MAX_REDIRECT_URIS = 8;

const PKCE_VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;
const PKCE_CHALLENGE = /^[A-Za-z0-9\-._~]{43,128}$/;

export type TokenEndpointAuthMethod = 'none' | 'client_secret_post';

export interface OauthClient {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  tokenEndpointAuthMethod: TokenEndpointAuthMethod;
  clientSecretHash: string | null;
  createdAt: string;
}

export interface OauthAuthCode {
  codeHash: string;
  clientId: string;
  redirectUri: string;
  botId: string;
  codeChallenge: string;
  resource: string;
  expiresAt: string;
  consumed: boolean;
}

export interface OauthGrant {
  id: string;
  clientId: string;
  botId: string;
  accessTokenHash: string;
  refreshTokenHash: string;
  accessExpiresAt: string;
  refreshExpiresAt: string;
  revoked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OauthGrantPublic {
  id: string;
  clientId: string;
  clientName: string | null;
  botId: string;
  accessExpiresAt: string;
  refreshExpiresAt: string;
  revoked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthorizeRequest {
  clientId: string;
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  resource: string;
  scope: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function oauthIssuer(publicUrl: string, fallbackHost: string, fallbackPort: number): string {
  const trimmed = publicUrl.trim().replace(/\/$/, '');
  if (trimmed) return trimmed;
  const host = fallbackHost === '0.0.0.0' || fallbackHost === '::' ? '127.0.0.1' : fallbackHost || '127.0.0.1';
  const port = Number.isInteger(fallbackPort) && fallbackPort > 0 ? fallbackPort : 3737;
  return `http://${host}:${port}`;
}

export function mcpResource(issuer: string): string {
  return `${issuer.replace(/\/$/, '')}/mcp`;
}

export function protectedResourceMetadata(issuer: string): Record<string, unknown> {
  return {
    resource: mcpResource(issuer),
    authorization_servers: [issuer],
    bearer_methods_supported: ['header'],
  };
}

export function authorizationServerMetadata(issuer: string): Record<string, unknown> {
  const base = issuer.replace(/\/$/, '');
  return {
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [OAUTH_SCOPE],
  };
}

export function wwwAuthenticateHeader(issuer: string): string {
  return `Bearer resource_metadata="${issuer.replace(/\/$/, '')}/.well-known/oauth-protected-resource"`;
}

export function createOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

export function createAuthCode(): string {
  return randomBytes(32).toString('base64url');
}

export function createClientSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function pkceS256Challenge(verifier: string): string {
  return createHash('sha256').update(verifier, 'utf8').digest('base64url');
}

export function verifyPkceS256(verifier: string, challenge: string): boolean {
  if (!PKCE_VERIFIER.test(verifier) || !PKCE_CHALLENGE.test(challenge)) return false;
  return safeEqual(pkceS256Challenge(verifier), challenge);
}

export function isPkceChallenge(value: string): boolean {
  return PKCE_CHALLENGE.test(value);
}

export function isAllowedRedirectUri(raw: string): boolean {
  if (typeof raw !== 'string') return false;
  const value = raw.trim();
  if (!value || value.length > 2048) return false;
  if (value.includes('*') || value.includes('\\') || /\s/.test(value)) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash) return false;
  if (url.username || url.password) return false;
  if (!url.hostname) return false;
  const host = url.hostname.toLowerCase();
  if (url.protocol === 'https:') return true;
  if (url.protocol === 'http:') {
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
  }
  return false;
}

export function parseRedirectUris(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_REDIRECT_URIS) return null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !isAllowedRedirectUri(item)) return null;
    const trimmed = item.trim();
    if (!out.includes(trimmed)) out.push(trimmed);
  }
  return out.length > 0 ? out : null;
}

export function parseAuthMethod(value: unknown): TokenEndpointAuthMethod | null {
  if (value === undefined || value === null || value === '') return 'none';
  if (value === 'none' || value === 'client_secret_post') return value;
  return null;
}

export function redirectHost(redirectUri: string): string {
  try {
    return new URL(redirectUri).host;
  } catch {
    return '';
  }
}

export function appendRedirectParams(redirectUri: string, params: Record<string, string | null | undefined>): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    url.searchParams.set(key, value);
  }
  return url.toString();
}

export function resourceMatches(resource: string | null | undefined, issuer: string): boolean {
  if (!resource) return true;
  const expected = mcpResource(issuer);
  const trimmed = resource.trim().replace(/\/$/, '');
  return trimmed === expected || trimmed === issuer.replace(/\/$/, '');
}

export const CONSENT_CSS = `body{margin:0;font-family:ui-sans-serif,system-ui,sans-serif;background:#10141c;color:#e8edf5}
main{max-width:40rem;margin:2.5rem auto;padding:1.5rem;background:#1a2130;border:1px solid #2c3648;border-radius:12px}
h1{font-size:1.35rem;margin:0 0 .75rem}
p,li,label{line-height:1.45}
.muted{color:#9aa8bd;font-size:.95rem}
.pair{margin:.35rem 0}
label{display:block;margin:.85rem 0 .3rem}
select,input[type=password]{width:100%;box-sizing:border-box;padding:.55rem .65rem;border-radius:8px;border:1px solid #3a465c;background:#10141c;color:#e8edf5}
.actions{display:flex;gap:.75rem;margin-top:1.25rem}
button{padding:.55rem 1rem;border-radius:8px;border:0;cursor:pointer;font-weight:600}
.approve{background:#3d8bfd;color:#fff}
.deny{background:#3a465c;color:#e8edf5}
.error{color:#ff8d8d}
`;

export function renderConsentPage(input: {
  clientName: string;
  redirectUri: string;
  bots: { id: string; name: string }[];
  csrf: string;
  hidden: Record<string, string>;
  error?: string | null;
}): string {
  const host = redirectHost(input.redirectUri);
  const options = input.bots
    .map((bot) => `<option value="${escapeHtml(bot.id)}">${escapeHtml(bot.name)} (${escapeHtml(bot.id)})</option>`)
    .join('');
  const hidden = Object.entries(input.hidden)
    .map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}" />`)
    .join('');
  const error = input.error ? `<p class="error">${escapeHtml(input.error)}</p>` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex" />
  <title>BotSwitchboard OAuth consent</title>
  <link rel="stylesheet" href="/oauth/consent.css" />
</head>
<body>
  <main>
    <h1>Authorize MCP access / 授權 MCP 存取</h1>
    <p>An OAuth client is requesting access to BotSwitchboard. Approval requires the owner admin token. This page never auto-approves.</p>
    <p class="muted">有一個 OAuth 用戶端正在要求存取 BotSwitchboard。必須由擁有者輸入管理員權杖才能核准，本頁不會自動核准。</p>
    ${error}
    <p class="pair"><strong>Client / 用戶端：</strong> ${escapeHtml(input.clientName)}</p>
    <p class="pair"><strong>Redirect host / 重新導向主機：</strong> ${escapeHtml(host)}</p>
    <p class="pair"><strong>Redirect URI：</strong> ${escapeHtml(input.redirectUri)}</p>
    <form method="post" action="/oauth/authorize" autocomplete="off">
      ${hidden}
      <input type="hidden" name="csrf" value="${escapeHtml(input.csrf)}" />
      <label for="bot_id">Bot identity / 綁定的機器人身分</label>
      <select id="bot_id" name="bot_id" required>${options}</select>
      <label for="admin_token">Admin token / 管理員權杖</label>
      <input id="admin_token" name="admin_token" type="password" required minlength="8" maxlength="512" />
      <div class="actions">
        <button class="approve" type="submit" name="decision" value="approve">Approve / 核准</button>
        <button class="deny" type="submit" name="decision" value="deny">Deny / 拒絕</button>
      </div>
    </form>
  </main>
</body>
</html>`;
}

export function renderOauthErrorPage(message: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex" />
  <title>BotSwitchboard OAuth error</title>
  <link rel="stylesheet" href="/oauth/consent.css" />
</head>
<body>
  <main>
    <h1>Authorization error / 授權錯誤</h1>
    <p class="error">${escapeHtml(message)}</p>
    <p class="muted">The request was rejected. No token was issued. / 此請求已被拒絕，沒有核發權杖。</p>
  </main>
</body>
</html>`;
}

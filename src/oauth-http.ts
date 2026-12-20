import type { Request, Response } from 'express';
import { recordAuditSafe } from './audit.js';
import { createId, createToken, hashClientSecret, hashToken, safeEqual, verifyClientSecret } from './crypto.js';
import {
  ACCESS_TOKEN_TTL_MS,
  AUTH_CODE_TTL_MS,
  CONSENT_CSS,
  CSRF_TTL_MS,
  MAX_OAUTH_CLIENTS,
  OAUTH_SCOPE,
  REFRESH_TOKEN_TTL_MS,
  appendRedirectParams,
  authorizationServerMetadata,
  createAuthCode,
  createClientSecret,
  createOpaqueToken,
  isAllowedRedirectUri,
  isPkceChallenge,
  mcpResource,
  oauthIssuer,
  parseAuthMethod,
  parseRedirectUris,
  protectedResourceMetadata,
  renderConsentPage,
  renderOauthErrorPage,
  resourceMatches,
  verifyPkceS256,
  wwwAuthenticateHeader,
  type AuthorizeRequest,
} from './oauth.js';
import type { Store } from './store.js';

export interface OauthRuntime {
  adminToken: string | null;
  host: string;
  port: number;
}

function noStore(res: Response): void {
  res.setHeader('cache-control', 'no-store');
}

function oauthCors(res: Response): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
}

function queryString(req: Request, key: string): string {
  const value = req.query[key];
  return typeof value === 'string' ? value : '';
}

function bodyString(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  return typeof value === 'string' ? value : '';
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function isoAfter(ms: number, now = Date.now()): string {
  return new Date(now + ms).toISOString();
}

export function issuerFrom(publicUrl: string, runtime: OauthRuntime): string {
  return oauthIssuer(publicUrl, runtime.host, runtime.port);
}

export function sendUnauthorizedMcp(res: Response, issuer: string): void {
  res.setHeader('WWW-Authenticate', wwwAuthenticateHeader(issuer));
  res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Unauthorized' }, id: null });
}

export function sendProtectedResourceMetadata(issuer: string, res: Response): void {
  noStore(res);
  oauthCors(res);
  res.status(200).json(protectedResourceMetadata(issuer));
}

export function sendAuthorizationServerMetadata(issuer: string, res: Response): void {
  noStore(res);
  oauthCors(res);
  res.status(200).json(authorizationServerMetadata(issuer));
}

export function sendConsentCss(res: Response): void {
  noStore(res);
  res.setHeader('content-type', 'text/css; charset=utf-8');
  res.status(200).send(CONSENT_CSS);
}

export function handleOauthOptions(_req: Request, res: Response): void {
  oauthCors(res);
  res.status(204).end();
}

export function handleRegister(store: Store, req: Request, res: Response): void {
  noStore(res);
  oauthCors(res);
  const body = asRecord(req.body);
  const clientName = typeof body.client_name === 'string' ? body.client_name.trim() : '';
  const redirectUris = parseRedirectUris(body.redirect_uris);
  const method = parseAuthMethod(body.token_endpoint_auth_method);
  if (!clientName || clientName.length > 120 || !redirectUris || !method) {
    res.status(400).json({ error: 'invalid_client_metadata' });
    return;
  }
  if (store.countOauthClients() >= MAX_OAUTH_CLIENTS) {
    res.status(429).json({ error: 'temporarily_unavailable', error_description: 'client registration limit reached' });
    return;
  }
  const clientId = createId('cli');
  const clientSecret = method === 'client_secret_post' ? createClientSecret() : null;
  const createdAt = new Date().toISOString();
  store.insertOauthClient({
    clientId,
    clientName,
    redirectUris,
    tokenEndpointAuthMethod: method,
    clientSecretHash: clientSecret ? hashClientSecret(clientSecret) : null,
    createdAt,
  });
  recordAuditSafe(store, {
    eventType: 'oauth_client_register',
    actorKind: 'oauth',
    actorId: clientId,
    botId: null,
    outcome: 'ok',
    detail: { clientId, authMethod: method },
  });
  res.status(201).json({
    client_id: clientId,
    client_name: clientName,
    redirect_uris: redirectUris,
    token_endpoint_auth_method: method,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    client_id_issued_at: Math.floor(Date.now() / 1000),
    ...(clientSecret ? { client_secret: clientSecret, client_secret_expires_at: 0 } : {}),
  });
}

function parseAuthorizeRequest(
  store: Store,
  issuer: string,
  source: Record<string, unknown>,
): { ok: true; request: AuthorizeRequest; clientName: string } | { ok: false; status: number; redirect?: string; message: string } {
  const responseType = typeof source.response_type === 'string' ? source.response_type : '';
  const clientId = typeof source.client_id === 'string' ? source.client_id : '';
  const redirectUri = typeof source.redirect_uri === 'string' ? source.redirect_uri : '';
  const state = typeof source.state === 'string' ? source.state : null;
  const codeChallenge = typeof source.code_challenge === 'string' ? source.code_challenge : '';
  const method = typeof source.code_challenge_method === 'string' ? source.code_challenge_method : '';
  const resource = typeof source.resource === 'string' ? source.resource : mcpResource(issuer);
  const scope = typeof source.scope === 'string' && source.scope.trim() ? source.scope.trim() : OAUTH_SCOPE;

  const client = clientId ? store.getOauthClient(clientId) : null;
  const redirectOk = Boolean(client && isAllowedRedirectUri(redirectUri) && client.redirectUris.includes(redirectUri));

  const fail = (message: string, error = 'invalid_request') => {
    if (redirectOk) {
      return {
        ok: false as const,
        status: 302,
        redirect: appendRedirectParams(redirectUri, { error, error_description: message, state }),
        message,
      };
    }
    return { ok: false as const, status: 400, message };
  };

  if (!client) return fail('unknown client_id', 'invalid_client');
  if (!redirectOk) return { ok: false, status: 400, message: 'redirect_uri is not registered for this client' };
  if (responseType !== 'code') return fail('response_type must be code', 'unsupported_response_type');
  if (method !== 'S256') return fail('code_challenge_method must be S256');
  if (!isPkceChallenge(codeChallenge)) return fail('code_challenge is required');
  if (scope !== OAUTH_SCOPE && !scope.split(/\s+/).includes(OAUTH_SCOPE)) return fail('scope must include mcp', 'invalid_scope');
  if (!resourceMatches(resource, issuer)) return fail('resource does not match this server', 'invalid_target');
  return {
    ok: true,
    request: { clientId, redirectUri, state, codeChallenge, resource: mcpResource(issuer), scope: OAUTH_SCOPE },
    clientName: client.clientName,
  };
}

function consentHtml(
  store: Store,
  parsed: { request: AuthorizeRequest; clientName: string },
  error?: string | null,
): string {
  const csrf = createOpaqueToken();
  store.insertOauthCsrf(store.hashOauthOpaque(csrf), JSON.stringify(parsed.request), isoAfter(CSRF_TTL_MS));
  const bots = store.listBots().filter((bot) => bot.enabled).map((bot) => ({ id: bot.id, name: bot.name }));
  return renderConsentPage({
    clientName: parsed.clientName,
    redirectUri: parsed.request.redirectUri,
    bots,
    csrf,
    hidden: {
      response_type: 'code',
      client_id: parsed.request.clientId,
      redirect_uri: parsed.request.redirectUri,
      state: parsed.request.state ?? '',
      code_challenge: parsed.request.codeChallenge,
      code_challenge_method: 'S256',
      resource: parsed.request.resource,
      scope: parsed.request.scope,
    },
    error: error ?? null,
  });
}

export function handleAuthorizeGet(store: Store, issuer: string, req: Request, res: Response): void {
  noStore(res);
  const source = {
    response_type: queryString(req, 'response_type'),
    client_id: queryString(req, 'client_id'),
    redirect_uri: queryString(req, 'redirect_uri'),
    state: queryString(req, 'state') || undefined,
    code_challenge: queryString(req, 'code_challenge'),
    code_challenge_method: queryString(req, 'code_challenge_method'),
    resource: queryString(req, 'resource') || undefined,
    scope: queryString(req, 'scope') || undefined,
  };
  const parsed = parseAuthorizeRequest(store, issuer, source);
  if (!parsed.ok) {
    if (parsed.redirect) {
      res.redirect(302, parsed.redirect);
      return;
    }
    res.status(parsed.status).type('html').send(renderOauthErrorPage(parsed.message));
    return;
  }
  if (store.listBots().filter((bot) => bot.enabled).length === 0) {
    res.status(400).type('html').send(renderOauthErrorPage('No enabled bots are available to bind.'));
    return;
  }
  res.status(200).type('html').send(consentHtml(store, parsed));
}

export function handleAuthorizePost(
  store: Store,
  issuer: string,
  runtime: OauthRuntime,
  req: Request,
  res: Response,
): void {
  noStore(res);
  const body = asRecord(req.body);
  const csrf = bodyString(body, 'csrf');
  const payload = csrf ? store.takeOauthCsrf(store.hashOauthOpaque(csrf), new Date().toISOString()) : null;
  if (!payload) {
    res.status(400).type('html').send(renderOauthErrorPage('CSRF token is missing or expired.'));
    return;
  }
  let stored: AuthorizeRequest;
  try {
    stored = JSON.parse(payload) as AuthorizeRequest;
  } catch {
    res.status(400).type('html').send(renderOauthErrorPage('CSRF token is invalid.'));
    return;
  }
  const parsed = parseAuthorizeRequest(store, issuer, {
    response_type: bodyString(body, 'response_type') || 'code',
    client_id: bodyString(body, 'client_id'),
    redirect_uri: bodyString(body, 'redirect_uri'),
    state: bodyString(body, 'state') || stored.state || undefined,
    code_challenge: bodyString(body, 'code_challenge'),
    code_challenge_method: bodyString(body, 'code_challenge_method') || 'S256',
    resource: bodyString(body, 'resource') || stored.resource,
    scope: bodyString(body, 'scope') || stored.scope,
  });
  if (!parsed.ok) {
    if (parsed.redirect) {
      res.redirect(302, parsed.redirect);
      return;
    }
    res.status(400).type('html').send(renderOauthErrorPage(parsed.message));
    return;
  }
  if (
    parsed.request.clientId !== stored.clientId ||
    parsed.request.redirectUri !== stored.redirectUri ||
    parsed.request.codeChallenge !== stored.codeChallenge
  ) {
    res.status(400).type('html').send(renderOauthErrorPage('Authorization request does not match the consent session.'));
    return;
  }

  const decision = bodyString(body, 'decision');
  if (decision === 'deny') {
    res.redirect(302, appendRedirectParams(parsed.request.redirectUri, { error: 'access_denied', state: parsed.request.state }));
    return;
  }
  if (decision !== 'approve') {
    res.status(200).type('html').send(consentHtml(store, parsed, 'Choose Approve or Deny. / 請選擇核准或拒絕。'));
    return;
  }
  if (!runtime.adminToken) {
    res.status(200).type('html').send(consentHtml(store, parsed, 'Admin token is disabled. / 管理員權杖未啟用。'));
    return;
  }
  const presented = bodyString(body, 'admin_token');
  if (!safeEqual(presented, runtime.adminToken)) {
    res.status(200).type('html').send(consentHtml(store, parsed, 'Admin token was rejected. / 管理員權杖不正確。'));
    return;
  }
  const botId = bodyString(body, 'bot_id');
  const bot = store.getBot(botId);
  if (!bot || !bot.enabled) {
    res.status(200).type('html').send(consentHtml(store, parsed, 'Select an enabled bot. / 請選擇已啟用的機器人。'));
    return;
  }
  const code = createAuthCode();
  store.insertOauthCode({
    codeHash: store.hashOauthOpaque(code),
    clientId: parsed.request.clientId,
    redirectUri: parsed.request.redirectUri,
    botId: bot.id,
    codeChallenge: parsed.request.codeChallenge,
    resource: parsed.request.resource,
    expiresAt: isoAfter(AUTH_CODE_TTL_MS),
  });
  res.redirect(
    302,
    appendRedirectParams(parsed.request.redirectUri, {
      code,
      state: parsed.request.state,
    }),
  );
}

function clientAuthOk(store: Store, clientId: string, clientSecret: string): boolean {
  const client = store.getOauthClient(clientId);
  if (!client) return false;
  if (client.tokenEndpointAuthMethod === 'none') return true;
  if (!client.clientSecretHash || !clientSecret) return false;
  return verifyClientSecret(clientSecret, client.clientSecretHash);
}

function issueTokens(store: Store, clientId: string, botId: string): {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope: string;
} {
  const now = Date.now();
  const access = createToken();
  const refresh = createOpaqueToken();
  const grantId = createId('ogr');
  store.insertOauthGrant({
    id: grantId,
    clientId,
    botId,
    accessTokenHash: hashToken(access),
    refreshTokenHash: store.hashOauthOpaque(refresh),
    accessExpiresAt: isoAfter(ACCESS_TOKEN_TTL_MS, now),
    refreshExpiresAt: isoAfter(REFRESH_TOKEN_TTL_MS, now),
    createdAt: new Date(now).toISOString(),
  });
  recordAuditSafe(store, {
    eventType: 'oauth_token_issue',
    actorKind: 'oauth',
    actorId: clientId,
    botId,
    outcome: 'ok',
    detail: { clientId, grantId, grant: 'authorization_code' },
  });
  return {
    access_token: access,
    token_type: 'Bearer',
    expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
    refresh_token: refresh,
    scope: OAUTH_SCOPE,
  };
}

export function handleToken(store: Store, issuer: string, req: Request, res: Response): void {
  noStore(res);
  oauthCors(res);
  const body = asRecord(req.body);
  const grantType = bodyString(body, 'grant_type');
  const clientId = bodyString(body, 'client_id');
  const clientSecret = bodyString(body, 'client_secret');
  if (!clientId || !clientAuthOk(store, clientId, clientSecret)) {
    recordAuditSafe(store, {
      eventType: 'auth_failure',
      actorKind: 'oauth',
      actorId: clientId || null,
      botId: null,
      outcome: 'denied',
      detail: { path: '/oauth/token', reason: 'invalid_client' },
    });
    res.status(401).json({ error: 'invalid_client' });
    return;
  }

  if (grantType === 'authorization_code') {
    const code = bodyString(body, 'code');
    const redirectUri = bodyString(body, 'redirect_uri');
    const verifier = bodyString(body, 'code_verifier');
    const resource = bodyString(body, 'resource');
    if (!code || !redirectUri || !verifier) {
      res.status(400).json({ error: 'invalid_request' });
      return;
    }
    if (resource && !resourceMatches(resource, issuer)) {
      res.status(400).json({ error: 'invalid_target' });
      return;
    }
    const consumed = store.consumeOauthCode(store.hashOauthOpaque(code), new Date().toISOString());
    if (!consumed || consumed.clientId !== clientId || consumed.redirectUri !== redirectUri) {
      res.status(400).json({ error: 'invalid_grant' });
      return;
    }
    if (!verifyPkceS256(verifier, consumed.codeChallenge)) {
      res.status(400).json({ error: 'invalid_grant' });
      return;
    }
    const bot = store.getBot(consumed.botId);
    if (!bot || !bot.enabled) {
      res.status(400).json({ error: 'invalid_grant' });
      return;
    }
    res.status(200).json(issueTokens(store, clientId, bot.id));
    return;
  }

  if (grantType === 'refresh_token') {
    const refresh = bodyString(body, 'refresh_token');
    if (!refresh) {
      res.status(400).json({ error: 'invalid_request' });
      return;
    }
    const grant = store.findOauthGrantByRefreshHash(store.hashOauthOpaque(refresh));
    const nowIso = new Date().toISOString();
    if (!grant || grant.clientId !== clientId || grant.revoked || grant.refreshExpiresAt <= nowIso) {
      res.status(400).json({ error: 'invalid_grant' });
      return;
    }
    const bot = store.getBot(grant.botId);
    if (!bot || !bot.enabled) {
      res.status(400).json({ error: 'invalid_grant' });
      return;
    }
    const access = createToken();
    const nextRefresh = createOpaqueToken();
    const rotated = store.rotateOauthGrant({
      id: grant.id,
      previousRefreshHash: grant.refreshTokenHash,
      accessTokenHash: hashToken(access),
      refreshTokenHash: store.hashOauthOpaque(nextRefresh),
      accessExpiresAt: isoAfter(ACCESS_TOKEN_TTL_MS),
      refreshExpiresAt: isoAfter(REFRESH_TOKEN_TTL_MS),
      updatedAt: nowIso,
      nowIso,
    });
    if (!rotated) {
      res.status(400).json({ error: 'invalid_grant' });
      return;
    }
    const issued = store.getOauthGrantPublic(grant.id);
    recordAuditSafe(store, {
      eventType: 'oauth_token_issue',
      actorKind: 'oauth',
      actorId: clientId,
      botId: issued?.botId ?? null,
      outcome: 'ok',
      detail: { clientId, grantId: issued?.id ?? grant.id, grant: 'refresh_token' },
    });
    res.status(200).json({
      access_token: access,
      token_type: 'Bearer',
      expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
      refresh_token: nextRefresh,
      scope: OAUTH_SCOPE,
    });
    return;
  }

  res.status(400).json({ error: 'unsupported_grant_type' });
}

export function handleListOauthTokens(store: Store, res: Response): void {
  noStore(res);
  res.status(200).json({ tokens: store.listOauthGrants() });
}

export function handleRevokeOauthToken(store: Store, id: string, res: Response): void {
  noStore(res);
  if (!id) {
    res.status(400).json({ error: 'invalid_input' });
    return;
  }
  const existing = store.getOauthGrantPublic(id);
  if (!existing) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  store.revokeOauthGrant(id, new Date().toISOString());
  recordAuditSafe(store, {
    eventType: 'oauth_token_revoke',
    actorKind: 'admin',
    actorId: 'admin',
    botId: existing.botId,
    outcome: 'ok',
    detail: { grantId: existing.id, clientId: existing.clientId },
  });
  res.status(200).json({ revoked: true, id });
}

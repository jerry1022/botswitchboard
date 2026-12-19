import { createHash, randomBytes } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/crypto.js';
import { pkceS256Challenge } from '../src/oauth.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';

const handles: AppHandle[] = [];
const stores: Store[] = [];
const clients: Client[] = [];

afterEach(async () => {
  while (clients.length) {
    const client = clients.pop();
    if (client) await client.close().catch(() => undefined);
  }
  while (handles.length) await handles.pop()?.close().catch(() => undefined);
  while (stores.length) stores.pop()?.close();
});

async function boot() {
  const store = new Store(':memory:');
  stores.push(store);
  store.upsertBot({
    id: 'oauth-bot',
    name: 'OAuth Bot',
    vendor: 'openai',
    tokenHash: hashToken('token-oauth-bot'),
    wakeMode: 'poll',
    wakeUrl: null,
    wakeSecret: null,
    wakeAuthorization: null,
    email: null,
  });
  const publicUrl = 'http://127.0.0.1';
  const board = new Switchboard({
    store,
    circuit: { ...DEFAULT_CIRCUIT, cooldownSeconds: 0 },
    allowPrivateWebhooks: false,
    publicUrl,
    demo: false,
  });
  const handle = createApp(board, store, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-oauth',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-oauth',
    demo: false,
  });
  return { store, base: `http://127.0.0.1:${port}`, publicUrl, adminToken: 'admin-token-oauth' };
}

function pkcePair() {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: pkceS256Challenge(verifier) };
}

function hiddenValue(html: string, name: string): string {
  const match = new RegExp(`name="${name}" value="([^"]*)"`).exec(html);
  return match?.[1] ?? '';
}

async function registerClient(base: string, redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect') {
  const response = await fetch(`${base}/oauth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: 'ChatGPT Connector',
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: 'none',
    }),
  });
  const body = (await response.json()) as { client_id: string; redirect_uris: string[] };
  return { response, body, redirectUri };
}

async function authorize(input: {
  base: string;
  clientId: string;
  redirectUri: string;
  challenge: string;
  adminToken: string;
  botId?: string;
  state?: string;
  decision?: 'approve' | 'deny';
}) {
  const state = input.state ?? 'state-oauth-1';
  const authorizeUrl = new URL(`${input.base}/oauth/authorize`);
  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('client_id', input.clientId);
  authorizeUrl.searchParams.set('redirect_uri', input.redirectUri);
  authorizeUrl.searchParams.set('code_challenge', input.challenge);
  authorizeUrl.searchParams.set('code_challenge_method', 'S256');
  authorizeUrl.searchParams.set('state', state);
  authorizeUrl.searchParams.set('resource', 'http://127.0.0.1/mcp');
  const page = await fetch(authorizeUrl);
  const html = await page.text();
  const form = new URLSearchParams({
    response_type: 'code',
    client_id: hiddenValue(html, 'client_id') || input.clientId,
    redirect_uri: hiddenValue(html, 'redirect_uri') || input.redirectUri,
    state: hiddenValue(html, 'state') || state,
    code_challenge: hiddenValue(html, 'code_challenge') || input.challenge,
    code_challenge_method: 'S256',
    resource: hiddenValue(html, 'resource') || 'http://127.0.0.1/mcp',
    scope: 'mcp',
    csrf: hiddenValue(html, 'csrf'),
    bot_id: input.botId ?? 'oauth-bot',
    admin_token: input.adminToken,
    decision: input.decision ?? 'approve',
  });
  const posted = await fetch(`${input.base}/oauth/authorize`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form,
    redirect: 'manual',
  });
  return { page, html, posted, state };
}

async function exchange(base: string, params: Record<string, string>) {
  return fetch(`${base}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
}

describe('oauth 2.1 discovery and mcp challenge', () => {
  it('serves protected resource and authorization server metadata with no-store', async () => {
    const { base, publicUrl } = await boot();
    const resource = await fetch(`${base}/.well-known/oauth-protected-resource`);
    expect(resource.status).toBe(200);
    expect(resource.headers.get('cache-control')).toBe('no-store');
    expect(await resource.json()).toEqual({
      resource: `${publicUrl}/mcp`,
      authorization_servers: [publicUrl],
      bearer_methods_supported: ['header'],
    });

    const nested = await fetch(`${base}/.well-known/oauth-protected-resource/mcp`);
    expect(nested.status).toBe(200);
    expect(await nested.json()).toMatchObject({ resource: `${publicUrl}/mcp` });

    const as = await fetch(`${base}/.well-known/oauth-authorization-server`);
    expect(as.status).toBe(200);
    expect(as.headers.get('cache-control')).toBe('no-store');
    expect(await as.json()).toEqual({
      issuer: publicUrl,
      authorization_endpoint: `${publicUrl}/oauth/authorize`,
      token_endpoint: `${publicUrl}/oauth/token`,
      registration_endpoint: `${publicUrl}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
      code_challenge_methods_supported: ['S256'],
      scopes_supported: ['mcp'],
    });
  });

  it('returns WWW-Authenticate resource_metadata on unauthenticated /mcp', async () => {
    const { base, publicUrl } = await boot();
    const missing = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    expect(missing.status).toBe(401);
    expect(missing.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="${publicUrl}/.well-known/oauth-protected-resource"`,
    );
  });
});

describe('dynamic client registration', () => {
  it('accepts https and localhost redirect URIs and rejects dangerous ones', async () => {
    const { base } = await boot();
    const https = await registerClient(base, 'https://chatgpt.com/connector_platform_oauth_redirect');
    expect(https.response.status).toBe(201);
    expect(https.body.client_id).toBeTruthy();
    expect(https.body.redirect_uris).toEqual(['https://chatgpt.com/connector_platform_oauth_redirect']);

    const local = await registerClient(base, 'http://127.0.0.1:9876/callback');
    expect(local.response.status).toBe(201);
    const localhost = await registerClient(base, 'http://localhost:9876/callback');
    expect(localhost.response.status).toBe(201);

    for (const redirect of [
      'javascript:alert(1)',
      'http://evil.example/callback',
      'https://chatgpt.com/callback#frag',
      'https://chatgpt.com/*',
      'data:text/html,hi',
    ]) {
      const rejected = await fetch(`${base}/oauth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ client_name: 'Bad', redirect_uris: [redirect] }),
      });
      expect(rejected.status, redirect).toBe(400);
    }
  });
});

describe('oauth 2.1 pkce flow', () => {
  it('registers, consents, exchanges, calls /mcp, rotates refresh, and revoke blocks access', async () => {
    const { base, adminToken } = await boot();
    const { body: client, redirectUri } = await registerClient(base);
    const { verifier, challenge } = pkcePair();
    const { page, html, posted, state } = await authorize({
      base,
      clientId: client.client_id,
      redirectUri,
      challenge,
      adminToken,
    });
    expect(page.status).toBe(200);
    expect(page.headers.get('cache-control')).toBe('no-store');
    expect(page.headers.get('x-frame-options')).toBe('DENY');
    expect(page.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(html).toContain('ChatGPT Connector');
    expect(html).toContain('chatgpt.com');
    expect(html).toContain('授權 MCP 存取');
    expect(html).toContain('oauth-bot');
    expect(html).not.toContain(adminToken);
    expect(html).not.toContain('<script>');
    expect(posted.status).toBe(302);
    const location = posted.headers.get('location') ?? '';
    const redirected = new URL(location);
    expect(redirected.origin + redirected.pathname).toBe(redirectUri);
    expect(redirected.searchParams.get('state')).toBe(state);
    const code = redirected.searchParams.get('code');
    expect(code).toBeTruthy();

    const tokenRes = await exchange(base, {
      grant_type: 'authorization_code',
      code: code!,
      redirect_uri: redirectUri,
      client_id: client.client_id,
      code_verifier: verifier,
    });
    expect(tokenRes.status).toBe(200);
    expect(tokenRes.headers.get('cache-control')).toBe('no-store');
    const tokens = (await tokenRes.json()) as {
      access_token: string;
      refresh_token: string;
      token_type: string;
      expires_in: number;
    };
    expect(tokens.token_type).toBe('Bearer');
    expect(tokens.expires_in).toBe(3600);
    expect(tokens.access_token).toBeTruthy();
    expect(tokens.refresh_token).toBeTruthy();

    const mcp = new Client({ name: 'oauth-test', version: '0.0.1' });
    const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${tokens.access_token}` } },
    });
    await mcp.connect(transport);
    clients.push(mcp);
    const roster = await mcp.callTool({ name: 'bot_roster', arguments: {} });
    const text = ((roster as { content?: { text?: string }[] }).content ?? []).map((block) => block.text ?? '').join('\n');
    expect(text).toContain('oauth-bot');
    expect(text).not.toContain(tokens.access_token);

    const replay = await exchange(base, {
      grant_type: 'authorization_code',
      code: code!,
      redirect_uri: redirectUri,
      client_id: client.client_id,
      code_verifier: verifier,
    });
    expect(replay.status).toBe(400);

    const refreshed = await exchange(base, {
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token,
      client_id: client.client_id,
    });
    expect(refreshed.status).toBe(200);
    const rotated = (await refreshed.json()) as { access_token: string; refresh_token: string };
    expect(rotated.access_token).not.toBe(tokens.access_token);
    expect(rotated.refresh_token).not.toBe(tokens.refresh_token);

    const reuseOldRefresh = await exchange(base, {
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token,
      client_id: client.client_id,
    });
    expect(reuseOldRefresh.status).toBe(400);

    const listed = await fetch(`${base}/api/admin/oauth/tokens`, {
      headers: { 'x-admin-token': adminToken },
    });
    expect(listed.status).toBe(200);
    expect(listed.headers.get('cache-control')).toBe('no-store');
    const listedBody = (await listed.json()) as { tokens: { id: string; botId: string; revoked: boolean }[] };
    expect(listedBody.tokens[0]?.botId).toBe('oauth-bot');
    expect(JSON.stringify(listedBody)).not.toContain(rotated.access_token);
    expect(JSON.stringify(listedBody)).not.toContain(hashToken(rotated.access_token));

    const revoked = await fetch(`${base}/api/admin/oauth/tokens/${listedBody.tokens[0]?.id}`, {
      method: 'DELETE',
      headers: { 'x-admin-token': adminToken },
    });
    expect(revoked.status).toBe(200);

    const blocked = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        authorization: `Bearer ${rotated.access_token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'oauth-test', version: '0.0.1' } },
      }),
    });
    expect(blocked.status).toBe(401);
  });

  it('still accepts the bot static bearer token on /mcp', async () => {
    const { base } = await boot();
    const mcp = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: 'Bearer token-oauth-bot',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'static', version: '0.0.1' } },
      }),
    });
    expect(mcp.status).toBe(200);
  });
});

describe('oauth security negatives', () => {
  it('rejects a wrong admin token, missing or plain PKCE, bad verifier, and mismatched redirect', async () => {
    const { base, adminToken } = await boot();
    const { body: client, redirectUri } = await registerClient(base);
    const { verifier, challenge } = pkcePair();

    const wrongAdmin = await authorize({
      base,
      clientId: client.client_id,
      redirectUri,
      challenge,
      adminToken: 'wrong-admin-token',
    });
    expect(wrongAdmin.posted.status).toBe(200);
    expect(await wrongAdmin.posted.text()).toContain('Admin token was rejected');

    const missingPkce = await fetch(
      `${base}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(client.client_id)}&redirect_uri=${encodeURIComponent(redirectUri)}&state=s`,
      { redirect: 'manual' },
    );
    expect(missingPkce.status).toBe(302);
    expect(missingPkce.headers.get('location') ?? '').toContain('error=invalid_request');

    const plain = await fetch(
      `${base}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(client.client_id)}&redirect_uri=${encodeURIComponent(redirectUri)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=plain&state=s`,
      { redirect: 'manual' },
    );
    expect(plain.status).toBe(302);
    expect(plain.headers.get('location') ?? '').toContain('error=invalid_request');

    const approved = await authorize({
      base,
      clientId: client.client_id,
      redirectUri,
      challenge,
      adminToken,
    });
    const code = new URL(approved.posted.headers.get('location') ?? '').searchParams.get('code');
    expect(code).toBeTruthy();

    const badVerifier = await exchange(base, {
      grant_type: 'authorization_code',
      code: code!,
      redirect_uri: redirectUri,
      client_id: client.client_id,
      code_verifier: randomBytes(32).toString('base64url'),
    });
    expect(badVerifier.status).toBe(400);

    const second = await authorize({
      base,
      clientId: client.client_id,
      redirectUri,
      challenge,
      adminToken,
    });
    const secondCode = new URL(second.posted.headers.get('location') ?? '').searchParams.get('code');
    expect(secondCode).toBeTruthy();
    const mismatch = await exchange(base, {
      grant_type: 'authorization_code',
      code: secondCode!,
      redirect_uri: 'https://evil.example/callback',
      client_id: client.client_id,
      code_verifier: verifier,
    });
    expect(mismatch.status).toBe(400);
  });

  it('keeps proxied admin routes at 403 while proxied oauth discovery and token endpoints work', async () => {
    const { base, publicUrl } = await boot();
    const proxy = { 'x-forwarded-for': '203.0.113.10', 'x-forwarded-host': 'tunnel.example' };
    const admin = await fetch(`${base}/api/admin/oauth/tokens`, {
      headers: { ...proxy, 'x-admin-token': 'admin-token-oauth' },
    });
    expect(admin.status).toBe(403);
    const dashboard = await fetch(`${base}/`, { headers: proxy });
    expect(dashboard.status).toBe(403);

    const resource = await fetch(`${base}/.well-known/oauth-protected-resource`, { headers: proxy });
    expect(resource.status).toBe(200);
    expect(await resource.json()).toMatchObject({ resource: `${publicUrl}/mcp` });
    const as = await fetch(`${base}/.well-known/oauth-authorization-server`, { headers: proxy });
    expect(as.status).toBe(200);

    const registered = await fetch(`${base}/oauth/register`, {
      method: 'POST',
      headers: { ...proxy, 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Tunnel Client',
        redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
      }),
    });
    expect(registered.status).toBe(201);

    const token = await fetch(`${base}/oauth/token`, {
      method: 'POST',
      headers: { ...proxy, 'content-type': 'application/json' },
      body: JSON.stringify({ grant_type: 'authorization_code', client_id: 'missing' }),
    });
    expect(token.status).toBe(401);
  });

  it('rate-limits OAuth registration attempts', async () => {
    const { base } = await boot();
    let lastStatus = 0;
    for (let i = 0; i < 61; i += 1) {
      const response = await fetch(`${base}/oauth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ client_name: 'Probe', redirect_uris: ['javascript:alert(1)'] }),
      });
      lastStatus = response.status;
      if (response.status === 429) {
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(await response.json()).toMatchObject({ error: 'rate_limited' });
        break;
      }
    }
    expect(lastStatus).toBe(429);
  });

  it('escapes consent HTML and keeps oauth sources free of DOM XSS sinks', async () => {
    const { base } = await boot();
    const registered = await fetch(`${base}/oauth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: '<img src=x onerror=alert(1)>',
        redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
      }),
    });
    const client = (await registered.json()) as { client_id: string };
    const { challenge } = pkcePair();
    const page = await fetch(
      `${base}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(client.client_id)}&redirect_uri=${encodeURIComponent('https://chatgpt.com/connector_platform_oauth_redirect')}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256`,
    );
    const html = await page.text();
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img src=x onerror=alert(1)>');
    const { readFileSync } = await import('node:fs');
    for (const file of ['../src/oauth.ts', '../src/oauth-http.ts']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(']) {
        expect(source.includes(banned), `${file} ${banned}`).toBe(false);
      }
    }
    expect(createHash('sha256').update('x').digest('hex')).toHaveLength(64);
  });
});

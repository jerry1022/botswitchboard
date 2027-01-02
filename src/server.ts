import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { adminFromRequest, bearerFromRequest } from './auth.js';
import {
  AUDIT_EXPORT_MAX,
  auditEventsToCsv,
  auditExportJsonl,
  recordAuditSafe,
} from './audit.js';
import { appendBotConfig, persistBotTrust } from './config.js';
import { alertTestSchema } from './alerts.js';
import { safeEqual } from './crypto.js';
import { ServiceError } from './errors.js';
import { authenticateInboundWebhook } from './inbound-webhook.js';
import { adminLocalIsolation } from './isolation.js';
import { createMcpServer } from './mcp.js';
import {
  handleAuthorizeGet,
  handleAuthorizePost,
  handleListOauthTokens,
  handleOauthOptions,
  handleRegister,
  handleRevokeOauthToken,
  handleToken,
  issuerFrom,
  sendAuthorizationServerMetadata,
  sendConsentCss,
  sendProtectedResourceMetadata,
  sendUnauthorizedMcp,
} from './oauth-http.js';
import { deriveOffice, parseOfficeSignalLimit } from './office.js';
import { deriveOffice3D } from './office3d.js';
import { connectPresets } from './presets.js';
import type { Switchboard } from './service.js';
import type { Store } from './store.js';
import { resolveListenHost } from './runtime-policy.js';
import { LIMITS } from './types.js';
import {
  routeSchema,
  boardTaskAdminUpdateSchema,
  boardTaskCreateSchema,
  parseBoardTaskListQuery,
} from './task-wall.js';
import { normalizeBotId, parseAuditQuery } from './validate.js';
import { meetingListQuerySchema, toMeetingPublic, toMeetingTurnPublic } from './meeting.js';
import { VERSION } from './version.js';

export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";

const MAX_SESSIONS = 200;
const SESSION_IDLE_MS = 30 * 60 * 1000;

export interface RuntimeConfig {
  host: string;
  port: number;
  adminToken: string | null;
  demo: boolean;
  configPath?: string | null;
}

interface SessionRecord {
  transport: StreamableHTTPServerTransport;
  server: McpServer;
  botId: string;
  lastUsed: number;
}

export interface AppHandle {
  app: express.Express;
  server: Server | null;
  close: () => Promise<void>;
}

type RequestWithRawBody = Request & { rawBody?: string };

function publicDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [join(here, '..', 'public'), join(here, 'public')];
  for (const dir of candidates) {
    if (existsSync(join(dir, 'index.html'))) return dir;
  }
  throw new Error('Dashboard assets were not found');
}

function sendAsset(res: Response, name: string, type: string): void {
  const body = readFileSync(join(publicDir(), name));
  res.setHeader('content-type', type);
  res.setHeader('cache-control', 'no-cache');
  res.status(200).send(body);
}

function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  next();
}

function mcpCors(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Accept, Authorization, mcp-session-id, Mcp-Session-Id, Last-Event-ID',
  );
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, WWW-Authenticate');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

export function createApp(switchboard: Switchboard, store: Store, runtime: RuntimeConfig): AppHandle {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(adminLocalIsolation);
  app.use(
    express.json({
      limit: LIMITS.jsonBody,
      verify: (req, _res, buf) => {
        (req as RequestWithRawBody).rawBody = buf.toString('utf8');
      },
    }),
  );
  app.use(express.urlencoded({ extended: false, limit: LIMITS.jsonBody }));

  const sessions = new Map<string, SessionRecord>();
  const started = Date.now();

  const sweep = setInterval(() => {
    const cutoff = Date.now() - SESSION_IDLE_MS;
    for (const [id, session] of sessions) {
      if (session.lastUsed < cutoff) {
        sessions.delete(id);
        void session.transport.close().catch(() => undefined);
      }
    }
  }, 60_000);
  sweep.unref?.();

  const alertSweep = setInterval(() => {
    void switchboard.sweepTaskRoutes().catch(() => console.error('Task routing sweep failed'));
    void switchboard.sweepHumanAlerts().catch(() => undefined);
  }, 60_000);
  alertSweep.unref?.();

  const issuer = issuerFrom(switchboard.publicUrl, runtime);

  function authenticate(req: Request): { id: string } | null {
    const token = bearerFromRequest(req.get('authorization'), req.originalUrl);
    if (!token) return null;
    const bearerBot = store.authenticate(token);
    if (bearerBot) {
      store.touchLastSeen(bearerBot.id, new Date().toISOString());
      return { id: bearerBot.id };
    }
    const now = new Date().toISOString();
    if (!store.liveGrantAccepted(token, now)) return null;
    const grantBotId = store.enabledBotIdForLiveGrant(token, now);
    if (!grantBotId) return null;
    store.touchLastSeen(grantBotId, now);
    return { id: grantBotId };
  }

  function requireAdmin(req: Request, res: Response): boolean {
    if (!runtime.adminToken) {
      recordAuditSafe(store, {
        eventType: 'auth_failure',
        actorKind: 'admin',
        actorId: null,
        botId: null,
        outcome: 'denied',
        detail: { path: req.path, reason: 'admin_disabled' },
      });
      res.status(401).json({ error: 'admin_disabled' });
      return false;
    }
    const presented = adminFromRequest(req.get('authorization'), req.get('x-admin-token')) ?? '';
    if (!safeEqual(presented, runtime.adminToken)) {
      recordAuditSafe(store, {
        eventType: 'auth_failure',
        actorKind: 'admin',
        actorId: null,
        botId: null,
        outcome: 'denied',
        detail: { path: req.path, reason: 'unauthorized' },
      });
      res.status(401).json({ error: 'unauthorized' });
      return false;
    }
    return true;
  }

  app.get('/health', (_req, res) => {
    res.json({ ok: true, version: VERSION, uptimeSeconds: Math.floor((Date.now() - started) / 1000) });
  });

  const oauthLimiter = rateLimit({
    windowMs: 60_000,
    max: LIMITS.oauthPerMinute,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.setHeader('cache-control', 'no-store');
      res.status(429).json({ error: 'rate_limited' });
    },
  });

  app.options('/.well-known/oauth-protected-resource', oauthLimiter, handleOauthOptions);
  app.options('/.well-known/oauth-protected-resource/mcp', oauthLimiter, handleOauthOptions);
  app.options('/.well-known/oauth-authorization-server', oauthLimiter, handleOauthOptions);
  app.options('/oauth/register', oauthLimiter, handleOauthOptions);
  app.options('/oauth/token', oauthLimiter, handleOauthOptions);
  app.get('/.well-known/oauth-protected-resource', oauthLimiter, (_req, res) => sendProtectedResourceMetadata(issuer, res));
  app.get('/.well-known/oauth-protected-resource/mcp', oauthLimiter, (_req, res) => sendProtectedResourceMetadata(issuer, res));
  app.get('/.well-known/oauth-authorization-server', oauthLimiter, (_req, res) =>
    sendAuthorizationServerMetadata(issuer, res),
  );
  app.get('/oauth/consent.css', oauthLimiter, (_req, res) => sendConsentCss(res));
  app.post('/oauth/register', oauthLimiter, (req, res) => handleRegister(store, req, res));
  app.get('/oauth/authorize', oauthLimiter, (req, res) => handleAuthorizeGet(store, issuer, req, res));
  app.post('/oauth/authorize', oauthLimiter, (req, res) => handleAuthorizePost(store, issuer, runtime, req, res));
  app.post('/oauth/token', oauthLimiter, (req, res) => handleToken(store, issuer, req, res));

  const streams = new Set<Response>();
  let revision = store.studio.revision();
  let ticks = 0;
  const feed = setInterval(() => {
    if (!streams.size) return;
    const current = store.studio.revision();
    if (current !== revision || ++ticks >= 30) {
      const payload = current === revision ? ': ping' : 'data: refresh';
      revision = current;
      ticks = 0;
      for (const stream of streams) {
        if (!stream.write(payload + '\n\n')) stream.end();
      }
    }
  }, 500);
  feed.unref();
  app.get('/api/events', (_req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    res.write('retry: 4000\ndata: connected\n\n');
    streams.add(res);
    res.once('close', () => streams.delete(res));
  });
  // Only on the local dashboard. Derive the actor from the bearer, never the card.
  const matchLimiter=rateLimit({
    windowMs:60_000,
    max:120,
    standardHeaders:true,
    legacyHeaders:false,
    keyGenerator:req=>req.socket.remoteAddress??'unknown',
    handler:(_req,res)=>{res.set('Cache-Control','no-store').status(429).json({error:'rate_limited'});},
  });
  app.post('/api/match/:kind', matchLimiter, async (req,res,next)=>{
    res.set('Cache-Control','no-store');
    const actor=req.get('authorization') && authenticate(req);
    if(!actor){res.status(401).json({error:'unauthorized'});return;}
    const {id}=actor;
    try {
      switch(req.params.kind){
        case 'exchange':
          res.json(await switchboard.exchange(id,req.body));
          return;
        case 'friend':
          await switchboard.lounge(id,req.body);
          break;
        case 'trial':
          await switchboard.practice(id,req.body);
          break;
        case 'team':
          await switchboard.team(id,req.body);
          break;
        case 'view': break;
        default: res.status(404).json({error:'not_found'});return;
      }
      const view=await switchboard.matchView(id);
      const tasks=view.self?.autoTeam ? await switchboard.listBoardTasks(id,{claimedBy:'me',limit:100}) : [];
      const available=tasks.filter(t=>['claimed','in_progress'].includes(t.status)&&!store.lounge.teams.started(t.id))
        .map(({id,title})=>({id,title}));
      // Exclude chat, coffee, private work messages and checkpoints from card data.
      res.json({id,...view,available});
    } catch(error){
      if(error instanceof Error && error.name==='ZodError'){res.status(400).json({error:'invalid_input'});return;}
      next(error);
    }
  });
  app.get('/api/admin/checkup', (req, res) => {
    if (!requireAdmin(req,res)) return;
    const channel = String(req.query.channel ?? 'general');
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(channel)) {
      res.status(400).json({error:'invalid_input'});
      return;
    }
    const acl = store.getChannelAcl(channel);
    const bots = store.listBots().map(bot => {
      const issues:string[] = [];
      if (!bot.enabled) issues.push('disabled');
      if (bot.paused) issues.push('paused');
      if (!bot.lastSeenAt) issues.push('unseen');
      else if (Date.now()-Date.parse(bot.lastSeenAt)>15*60000) issues.push('inactive');
      if (bot.wakeMode !== 'poll' && !bot.wakeUrl) issues.push('endpoint');
      if (acl?.mode === 'restricted') {
        const member = acl.members.find(m=>m.botId===bot.id);
        if (!member) issues.push('noAccess');
        else if (member.access !== 'write') issues.push('readOnly');
      }
      return {id:bot.id,issues};
    });
    res.set('Cache-Control','no-store').json({channel,paused:store.getKillSwitch().wakesPaused,bots});
  });
  app.get('/api/studio/week', (_req,res) => {
    res.set('Cache-Control','no-store').json(store.studio.week(new Date()));
  });
  app.get('/api/studio', (req, res) => {
    const day = String(req.query.day ?? new Date().toISOString().slice(0, 10));
    const channel = String(req.query.channel ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0, 10) !== day || (channel && !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(channel))) {
      res.status(400).json({ error: 'invalid_input' });
      return;
    }
    res.set('Cache-Control', 'no-store').json({...store.studio.report(day, channel),lounge:store.lounge.directory(channel)});
  });
  app.put('/api/admin/workflows/:id/budget', (req,res) => {
    if (!requireAdmin(req,res)) return;
    store.studio.budget(req.params.id,req.body?.budget);
    res.json({ok:true});
  });
  app.post('/api/admin/workflows', async (req, res) => {
    if (!requireAdmin(req, res)) return;
    res.status(201).json(await switchboard.launchWorkflow(req.body,req.get('Idempotency-Key')));
  });

  app.get('/api/overview', (_req, res) => {
    res.setHeader('cache-control', 'no-store');
    res.json(switchboard.overview());
  });

  app.get('/api/messages', (req, res) => {
    const channel = typeof req.query.channel === 'string' ? req.query.channel : '';
    const messages = store.listRecentMessages(80, channel);
    res.json({ messages });
  });

  app.get('/api/tasks', (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const tasks = store.listTasks({
      status: (status || null) as import('./types.js').TaskStatus | null,
      assigneeId: null, unassigned: false, limit: 50,
    });
    res.json({ tasks });
  });

  app.get('/api/board-tasks', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      const query = parseBoardTaskListQuery(req.query as Record<string, unknown>);
      const tasks = await switchboard.listBoardTasks(null, query);
      res.json({ tasks });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/board-tasks/:id', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      const taskId = typeof req.params.id === 'string' ? req.params.id : '';
      const task = await switchboard.getBoardTask(null, taskId);
      res.json({ task, history: store.taskHistory(task.id) });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/memory', (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    res.setHeader('cache-control', 'no-store');
    if (!query) {
      res.json({ entries: store.listMemory(200) });
      return;
    }
    const namespace = typeof req.query.namespace === 'string' ? req.query.namespace : null;
    res.json({ entries: store.searchMemory(query, namespace, 50) });
  });

  app.get('/api/context', async (_req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      res.json({ docs: await switchboard.listContext(null) });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/context/:slug', async (req, res, next) => {
    try {
      const slug = typeof req.params.slug === 'string' ? req.params.slug : '';
      res.setHeader('cache-control', 'no-store');
      res.json({ doc: await switchboard.getContext(null, slug) });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/export/:name', (req, res, next) => {
    try {
      const name = typeof req.params.name === 'string' ? req.params.name : '';
      const exported = switchboard.exportDocument(name);
      res.setHeader('cache-control', 'no-store');
      res.setHeader('content-type', exported.contentType);
      res.setHeader('content-disposition', `attachment; filename="${exported.filename}"`);
      res.status(200).send(exported.body);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/wakes', (req, res) => {
    const raw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 30;
    const limit = Number.isInteger(raw) && raw > 0 && raw <= 100 ? raw : 30;
    res.setHeader('cache-control', 'no-store');
    res.json(switchboard.wakeLog(limit));
  });

  app.get('/api/approvals', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      const statusRaw = typeof req.query.status === 'string' ? req.query.status : '';
      if (statusRaw && statusRaw !== 'pending' && statusRaw !== 'approved' && statusRaw !== 'rejected') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const approvals = await switchboard.listApprovals(null, {
        ...(statusRaw === 'pending' || statusRaw === 'approved' || statusRaw === 'rejected' ? { status: statusRaw } : {}),
      });
      res.setHeader('cache-control', 'no-store');
      res.json({ approvals, pending: store.countPendingApprovals() });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/checkpoints', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const fromBot = typeof req.query.from_bot === 'string' ? req.query.from_bot : undefined;
      const toBot = typeof req.query.to_bot === 'string' ? req.query.to_bot : undefined;
      const reason = typeof req.query.reason === 'string' ? req.query.reason : undefined;
      const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
      const checkpoints = await switchboard.listCheckpoints(null, {
        ...(status ? { status } : {}),
        ...(fromBot ? { fromBot } : {}),
        ...(toBot ? { toBot } : {}),
        ...(reason ? { reason } : {}),
        ...(rawLimit !== undefined ? { limit: rawLimit } : {}),
      });
      res.json({ checkpoints });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/checkpoints/:id', async (req, res, next) => {
    try {
      const id = typeof req.params.id === 'string' ? req.params.id : '';
      const formatRaw = typeof req.query.format === 'string' ? req.query.format : 'json';
      if (formatRaw !== 'json' && formatRaw !== 'markdown' && formatRaw !== 'md') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const format = formatRaw === 'json' ? 'json' : 'markdown';
      const result = await switchboard.getCheckpoint(null, id, format);
      res.setHeader('cache-control', 'no-store');
      if (format === 'markdown') {
        const exported = switchboard.exportCheckpoint(id, 'markdown');
        res.setHeader('content-type', exported.contentType);
        res.status(200).send(exported.body);
        return;
      }
      res.json({ checkpoint: result.checkpoint, markdown: result.markdown });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/presets', (req, res) => {
    const rawId = typeof req.query.botId === 'string' ? req.query.botId : '';
    let botId: string;
    try {
      botId = normalizeBotId(rawId);
    } catch {
      res.status(400).json({ error: 'invalid_input' });
      return;
    }
    const bot = store.getBot(botId);
    if (!bot) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    res.setHeader('cache-control', 'no-store');
    res.json({
      botId: bot.id,
      name: bot.name,
      vendor: bot.vendor,
      wakeMode: bot.wakeMode,
      presets: connectPresets({ publicUrl: switchboard.publicUrl, botId: bot.id, token: null, wakeSecret: null }),
    });
  });

  app.post('/api/admin/bots', async (req, res, next) => {
    try {
      if (!requireAdmin(req, res)) return;
      const created = await switchboard.registerBot(req.body, (file) => {
        if (!runtime.configPath) return;
        appendBotConfig(runtime.configPath, file);
      });
      res.setHeader('cache-control', 'no-store');
      res.status(201).json({
        bot: {
          id: created.id,
          name: created.name,
          vendor: created.vendor,
          wakeMode: created.wakeMode,
          trustLevel: created.trustLevel,
        },
        token: created.token,
        wakeSecret: created.wakeSecret,
        presets: created.presets,
      });
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/admin/kill-switch', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const body = req.body as { paused?: unknown; reason?: unknown } | undefined;
      if (!body || typeof body !== 'object' || typeof body.paused !== 'boolean') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      if (body.reason !== undefined && body.reason !== null && typeof body.reason !== 'string') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const killSwitch = switchboard.setKillSwitch({
        paused: body.paused,
        ...(typeof body.reason === 'string' ? { reason: body.reason } : {}),
      });
      res.setHeader('cache-control', 'no-store');
      res.json({ killSwitch });
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/admin/bots/:id/pause', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const id = typeof req.params.id === 'string' ? req.params.id : '';
      const body = req.body as { paused?: unknown; reason?: unknown } | undefined;
      if (!id || !body || typeof body !== 'object' || typeof body.paused !== 'boolean') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      if (body.reason !== undefined && body.reason !== null && typeof body.reason !== 'string') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const bot = switchboard.setBotPause(id, {
        paused: body.paused,
        ...(typeof body.reason === 'string' ? { reason: body.reason } : {}),
      });
      res.setHeader('cache-control', 'no-store');
      res.json({
        bot: {
          id: bot.id,
          name: bot.name,
          paused: bot.paused,
          pausedReason: bot.pausedReason,
          pausedAt: bot.pausedAt,
        },
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/approvals/:id/decide', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const id = typeof req.params.id === 'string' ? req.params.id : '';
      const body = req.body as { decision?: unknown; note?: unknown } | undefined;
      if (!id || !body || typeof body !== 'object') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      if (body.decision !== 'approved' && body.decision !== 'rejected') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      if (body.note !== undefined && body.note !== null && typeof body.note !== 'string') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const approval = await switchboard.decideApproval(id, {
        decision: body.decision,
        ...(typeof body.note === 'string' ? { note: body.note } : {}),
      });
      res.setHeader('cache-control', 'no-store');
      res.json({ approval });
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/admin/context/:slug', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const slug = typeof req.params.slug === 'string' ? req.params.slug : '';
      const body = req.body as { content?: unknown; title?: unknown; locked?: unknown } | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      if (body.content !== undefined && typeof body.content !== 'string') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      if (body.title !== undefined && typeof body.title !== 'string') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      if (body.locked !== undefined && typeof body.locked !== 'boolean') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const doc = await switchboard.adminSetContext(slug, {
        ...(typeof body.content === 'string' ? { content: body.content } : {}),
        ...(typeof body.title === 'string' ? { title: body.title } : {}),
        ...(typeof body.locked === 'boolean' ? { locked: body.locked } : {}),
      });
      res.setHeader('cache-control', 'no-store');
      res.json({ doc });
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/admin/memory', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const body = req.body as {
        actorId?: unknown;
        namespace?: unknown;
        key?: unknown;
        value?: unknown;
        format?: unknown;
        pinned?: unknown;
      } | undefined;
      if (!body || typeof body.actorId !== 'string' || typeof body.key !== 'string' || typeof body.value !== 'string') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      if (body.format !== undefined && body.format !== 'text' && body.format !== 'json') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      if (body.pinned !== undefined && typeof body.pinned !== 'boolean') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const entry = await switchboard.adminSetMemory({
        actorId: body.actorId,
        key: body.key,
        value: body.value,
        ...(typeof body.namespace === 'string' ? { namespace: body.namespace } : {}),
        ...(body.format === 'text' || body.format === 'json' ? { format: body.format } : {}),
        ...(typeof body.pinned === 'boolean' ? { pinned: body.pinned } : {}),
      });
      res.setHeader('cache-control', 'no-store');
      res.json({ entry });
    } catch (error) {
      next(error);
    }
  });

  const auditLimiter = rateLimit({
    windowMs: 60_000,
    max: LIMITS.auditPerMinute,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.setHeader('cache-control', 'no-store');
      res.status(429).json({ error: 'rate_limited' });
    },
  });

  app.get('/api/admin/audit', auditLimiter, (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const query = parseAuditQuery(req.query as Record<string, unknown>);
      const listed = store.listAudit({
        botId: query.botId,
        eventType: query.eventType,
        since: query.since,
        until: query.until,
        limit: query.limit,
        offset: query.offset,
      });
      const verified = store.verifyAudit();
      if (!verified.ok) switchboard.noteAuditVerifyFailure(verified.reason);
      res.json({
        events: listed.events,
        total: listed.total,
        limit: query.limit,
        offset: query.offset,
        integrity: {
          ok: verified.ok,
          checked: verified.checked,
          hmacChecked: verified.hmacChecked,
          reason: verified.reason,
        },
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/admin/audit/export', auditLimiter, (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const query = parseAuditQuery(req.query as Record<string, unknown>, AUDIT_EXPORT_MAX, AUDIT_EXPORT_MAX);
      const format = query.format;
      const events = store.listAuditForExport(Math.min(query.limit, AUDIT_EXPORT_MAX));
      const checkpoint = store.getAuditCheckpoint();
      if (format === 'csv') {
        res.setHeader('content-type', 'text/csv; charset=utf-8');
        res.setHeader('content-disposition', 'attachment; filename="botswitchboard-audit.csv"');
        res.status(200).send(auditEventsToCsv(events));
        return;
      }
      res.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('content-disposition', 'attachment; filename="botswitchboard-audit.jsonl"');
      res.status(200).send(auditExportJsonl(checkpoint, events));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/admin/audit/verify', auditLimiter, (req, res) => {
    res.setHeader('cache-control', 'no-store');
    if (!requireAdmin(req, res)) return;
    const verified = store.verifyAudit();
    if (!verified.ok) switchboard.noteAuditVerifyFailure(verified.reason);
    res.status(verified.ok ? 200 : 409).json({
      ok: verified.ok,
      checked: verified.checked,
      hmacChecked: verified.hmacChecked,
      reason: verified.reason,
      checkpoint: verified.checkpoint,
    });
  });

  app.get('/api/usage', (_req, res) => {
    res.setHeader('cache-control', 'no-store');
    res.json(switchboard.usageDashboard());
  });

  app.get('/api/leases', (_req, res) => {
    res.setHeader('cache-control', 'no-store');
    res.json(switchboard.listLeasesDashboard());
  });

  app.get('/api/digest', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      const hours = typeof req.query.hours === 'string' ? req.query.hours : undefined;
      res.json(switchboard.digestDashboard(hours));
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/admin/digest', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      res.json({ settings: switchboard.updateDigestSettings(req.body) });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/digest/send', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const hours =
        req.body && typeof req.body === 'object' && 'hours' in req.body ? (req.body as { hours?: unknown }).hours : undefined;
      const result = await switchboard.sendOvernightDigest({ hours, scheduled: false });
      res.json({
        digest: result.digest,
        deliveries: result.deliveries.map((item) => ({
          id: item.id,
          channelId: item.channelId,
          status: item.status,
          eventType: item.eventType,
        })),
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/leases/:id/release', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const id = typeof req.params.id === 'string' ? req.params.id : '';
      res.json(switchboard.adminReleaseLease(id));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/admin/usage/export', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const kind = typeof req.query.kind === 'string' ? req.query.kind : 'events';
      if (kind !== 'events' && kind !== 'summary') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const exported = switchboard.exportUsageCsv(kind);
      res.setHeader('content-type', exported.contentType);
      res.setHeader('content-disposition', `attachment; filename="${exported.filename}"`);
      res.status(200).send(exported.body);
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/admin/usage/caps', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const budget = switchboard.updateUsageBudget(req.body);
      res.json({ budget, notice: switchboard.usageDashboard().notice });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/meetings', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      const parsed = meetingListQuerySchema.safeParse({
        ...(typeof req.query.status === 'string' ? { status: req.query.status } : {}),
        ...(typeof req.query.channel === 'string' ? { channel: req.query.channel } : {}),
        ...(typeof req.query.limit === 'string' ? { limit: req.query.limit } : {}),
      });
      if (!parsed.success) {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const meetings = switchboard.listMeetings(parsed.data).map((meeting) => toMeetingPublic(meeting));
      res.json({ meetings });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/meetings/:id', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      const id = typeof req.params.id === 'string' ? req.params.id : '';
      const detail = switchboard.getMeetingDetail(id);
      res.json({
        meeting: toMeetingPublic(detail.meeting),
        turns: detail.turns.map((turn) => toMeetingTurnPublic(turn)),
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/meetings', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const meeting = await switchboard.createMeeting(req.body);
      res.status(201).json({ meeting: toMeetingPublic(meeting) });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/meetings/:id/note', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const id = typeof req.params.id === 'string' ? req.params.id : '';
      const result = await switchboard.addMeetingNote(id, req.body);
      res.status(201).json({
        meeting: toMeetingPublic(result.meeting),
        turn: toMeetingTurnPublic(result.turn),
      });
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/admin/meetings/:id/pause', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const id = typeof req.params.id === 'string' ? req.params.id : '';
      const meeting = await switchboard.pauseMeeting(id);
      res.json({ meeting: toMeetingPublic(meeting) });
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/admin/meetings/:id/resume', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const id = typeof req.params.id === 'string' ? req.params.id : '';
      const meeting = await switchboard.resumeMeeting(id);
      res.json({ meeting: toMeetingPublic(meeting) });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/meetings/:id/conclude', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const id = typeof req.params.id === 'string' ? req.params.id : '';
      const meeting = await switchboard.concludeMeeting(id, req.body ?? {}, { kind: 'admin' });
      res.json({ meeting: toMeetingPublic(meeting) });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/board-tasks', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const parsed = boardTaskCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const task = await switchboard.createBoardTask('admin', parsed.data, { admin: true });
      res.status(201).json({ task });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/board-tasks/:id/route', async (req, res, next) => {
    try {
      if (!requireAdmin(req, res)) return;
      const route = routeSchema.safeParse(req.body);
      if (!route.success) {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const task = await switchboard.routeBoardTask(req.params.id, route.data);
      res.json({ task });
    } catch (error) {
      next(error);
    }
  });

  app.patch('/api/admin/board-tasks/:id', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const parsed = boardTaskAdminUpdateSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const taskId = typeof req.params.id === 'string' ? req.params.id : '';
      const task = await switchboard.adminUpdateBoardTask(taskId, parsed.data);
      res.json({ task });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/admin/channels', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      res.json({ channels: switchboard.listChannelAccess() });
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/admin/channels/:channel', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const channel = typeof req.params.channel === 'string' ? req.params.channel : '';
      const saved = switchboard.setChannelAccess(channel, req.body);
      res.json({ channel: saved });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/admin/privacy', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      res.json(switchboard.privacySnapshot());
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/admin/privacy', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const settings = switchboard.updatePrivacySettings(req.body);
      res.json({ settings });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/privacy/preview', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      res.json(switchboard.previewPrivacy(req.body));
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/admin/bots/:id/trust', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const id = typeof req.params.id === 'string' ? req.params.id : '';
      const saved = switchboard.setBotTrust(id, req.body);
      if (runtime.configPath) persistBotTrust(runtime.configPath, saved.id, saved.trustLevel);
      res.json({ bot: saved });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/admin/alerts', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      res.json(switchboard.alertSnapshot());
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/admin/alerts', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const settings = switchboard.updateAlertSettings(req.body);
      res.json({ settings });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/alerts/channels', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const channel = await switchboard.createAlertChannel(req.body);
      res.status(201).json({ channel });
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/admin/alerts/channels/:id', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const id = typeof req.params.id === 'string' ? req.params.id : '';
      const channel = await switchboard.updateAlertChannel(id, req.body);
      res.json({ channel });
    } catch (error) {
      next(error);
    }
  });

  app.delete('/api/admin/alerts/channels/:id', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const id = typeof req.params.id === 'string' ? req.params.id : '';
      switchboard.deleteAlertChannel(id);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/admin/alerts/deliveries', (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      res.json({ deliveries: switchboard.alertSnapshot().deliveries });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/alerts/test', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const parsed = alertTestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const deliveries = await switchboard.sendTestAlert(parsed.data);
      res.json({ deliveries });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/admin/oauth/tokens', oauthLimiter, (req, res) => {
    res.setHeader('cache-control', 'no-store');
    if (!requireAdmin(req, res)) return;
    handleListOauthTokens(store, res);
  });

  app.delete('/api/admin/oauth/tokens/:id', oauthLimiter, (req, res) => {
    res.setHeader('cache-control', 'no-store');
    if (!requireAdmin(req, res)) return;
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    handleRevokeOauthToken(store, id, res);
  });

  app.delete('/api/admin/memory', async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      if (!requireAdmin(req, res)) return;
      const body = (req.body ?? {}) as { namespace?: unknown; key?: unknown };
      const namespace =
        typeof body.namespace === 'string'
          ? body.namespace
          : typeof req.query.namespace === 'string'
            ? req.query.namespace
            : undefined;
      const key =
        typeof body.key === 'string' ? body.key : typeof req.query.key === 'string' ? req.query.key : '';
      if (!key) {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const result = await switchboard.adminDeleteMemory(namespace, key);
      res.setHeader('cache-control', 'no-store');
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  const inboundWebhookLimiter = rateLimit({
    windowMs: 60_000,
    max: LIMITS.inboundWebhookPerMinute,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const botId = typeof req.params.botId === 'string' ? req.params.botId : 'unknown';
      return `${req.socket.remoteAddress ?? 'unknown'}:${botId}`;
    },
    handler: (_req, res) => {
      res.setHeader('cache-control', 'no-store');
      res.status(429).json({ error: 'rate_limited' });
    },
  });

  app.post('/api/webhooks/inbound/:botId', inboundWebhookLimiter, async (req, res, next) => {
    try {
      res.setHeader('cache-control', 'no-store');
      let botId: string;
      try {
        botId = normalizeBotId(typeof req.params.botId === 'string' ? req.params.botId : '');
      } catch {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const rawBody = (req as RequestWithRawBody).rawBody ?? '';
      let auth;
      try {
        auth = authenticateInboundWebhook({
          store,
          botId,
          authorization: req.get('authorization'),
          originalUrl: req.originalUrl,
          signature: req.get('x-botswitchboard-signature'),
          timestamp: req.get('x-botswitchboard-timestamp'),
          rawBody,
        });
      } catch (error) {
        recordAuditSafe(store, {
          eventType: 'auth_failure',
          actorKind: 'bot',
          actorId: botId,
          botId,
          outcome: 'denied',
          detail: { path: '/api/webhooks/inbound', reason: 'unauthorized' },
        });
        throw error;
      }
      const killSwitch = store.getKillSwitch();
      if (killSwitch.wakesPaused || auth.bot.paused) {
        res.status(503).json({
          error: 'paused',
          message: killSwitch.wakesPaused ? 'Global kill switch is paused' : 'Bot is paused',
        });
        return;
      }
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const kind =
        body.type === 'task' || (body.type === undefined && typeof body.title === 'string' && typeof body.body !== 'string')
          ? 'task'
          : 'message';
      if (kind === 'task') {
        if (typeof body.title !== 'string') {
          res.status(400).json({ error: 'invalid_input' });
          return;
        }
        recordAuditSafe(store, {
          eventType: 'inbound_webhook',
          actorKind: 'bot',
          actorId: auth.bot.id,
          botId: auth.bot.id,
          outcome: 'ok',
          detail: { kind: 'task', method: auth.method },
        });
        const result = await switchboard.createTask(auth.bot.id, {
          title: body.title,
          ...(typeof body.description === 'string' ? { description: body.description } : {}),
          ...(typeof body.assignee === 'string' ? { assignee: body.assignee } : {}),
          ...(body.priority === 'low' || body.priority === 'normal' || body.priority === 'high' || body.priority === 'urgent'
            ? { priority: body.priority }
            : {}),
          ...(Array.isArray(body.tags) ? { tags: body.tags.filter((tag): tag is string => typeof tag === 'string') } : {}),
        });
        res.status(201).json(switchboard.redactEgress(auth.bot.id, result, { path: 'inbound_webhook' }).value);
        return;
      }
      if (typeof body.body !== 'string') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const result = await switchboard.postMessage(auth.bot.id, {
        body: body.body,
        ...(typeof body.channel === 'string' ? { channel: body.channel } : {}),
        ...(Array.isArray(body.mentions)
          ? { mentions: body.mentions.filter((mention): mention is string => typeof mention === 'string') }
          : {}),
        ...(Array.isArray(body.tags) ? { tags: body.tags.filter((tag): tag is string => typeof tag === 'string') } : {}),
        ...(typeof body.replyTo === 'string' ? { replyTo: body.replyTo } : {}),
      });
      recordAuditSafe(store, {
        eventType: 'inbound_webhook',
        actorKind: 'bot',
        actorId: auth.bot.id,
        botId: auth.bot.id,
        outcome: 'ok',
        detail: { kind: 'message', method: auth.method },
      });
      res.status(201).json(switchboard.redactEgress(auth.bot.id, result, { path: 'inbound_webhook' }).value);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/office', (req, res) => {
    const parsed = parseOfficeSignalLimit(req.query.signalLimit);
    if (!parsed.ok) {
      res.status(400).json({ error: 'invalid_input' });
      return;
    }
    res.json(deriveOffice(switchboard.overview(), parsed.signalLimit ? { signalLimit: parsed.signalLimit } : {}));
  });

  app.get('/api/office3d', (_req, res) => {
    const overview = switchboard.overview();
    res.json(
      deriveOffice3D({
        now: overview.now,
        demo: overview.demo,
        bots: overview.bots,
        messages: overview.messages,
        tasks: overview.tasks,
        memory: overview.memory,
        wakes: overview.wakes,
        approvals: overview.approvals,
        channels: overview.channels,
        killSwitchPaused: overview.killSwitch.wakesPaused,
      }),
    );
  });

  app.post('/api/messages', async (req, res, next) => {
    try {
      if (!requireAdmin(req, res)) return;
      const body = req.body as {
        actorId?: string;
        body?: string;
        channel?: string;
        mentions?: string[];
        tags?: string[];
        replyTo?: string;
      };
      if (!body || typeof body.actorId !== 'string' || typeof body.body !== 'string') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const result = await switchboard.postMessage(body.actorId, {
        body: body.body,
        ...(body.channel !== undefined ? { channel: body.channel } : {}),
        ...(body.mentions !== undefined ? { mentions: body.mentions } : {}),
        ...(body.tags !== undefined ? { tags: body.tags } : {}),
        ...(body.replyTo !== undefined ? { replyTo: body.replyTo } : {}),
      });
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/tasks', async (req, res, next) => {
    try {
      if (!requireAdmin(req, res)) return;
      const body = req.body as {
        actorId?: string;
        title?: string;
        description?: string;
        assignee?: string;
        priority?: 'low' | 'normal' | 'high' | 'urgent';
        tags?: string[];
      };
      if (!body || typeof body.actorId !== 'string' || typeof body.title !== 'string') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const result = await switchboard.createTask(body.actorId, {
        title: body.title,
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.assignee !== undefined ? { assignee: body.assignee } : {}),
        ...(body.priority !== undefined ? { priority: body.priority } : {}),
        ...(body.tags !== undefined ? { tags: body.tags } : {}),
      });
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/tasks/:id/claim', async (req, res, next) => {
    try {
      if (!requireAdmin(req, res)) return;
      const actorId = (req.body as { actorId?: string } | undefined)?.actorId;
      const taskId = req.params.id;
      if (typeof actorId !== 'string' || typeof taskId !== 'string') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      res.json({ task: await switchboard.claimTask(actorId, taskId) });
    } catch (error) {
      next(error);
    }
  });

  app.patch('/api/tasks/:id', async (req, res, next) => {
    try {
      if (!requireAdmin(req, res)) return;
      const body = req.body as { actorId?: string; status?: 'open' | 'in_progress' | 'review' | 'done' | 'blocked'; note?: string };
      const taskId = req.params.id;
      if (!body || typeof body.actorId !== 'string' || typeof taskId !== 'string') {
        res.status(400).json({ error: 'invalid_input' });
        return;
      }
      const task = await switchboard.updateTask(body.actorId, {
        taskId,
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.note !== undefined ? { note: body.note } : {}),
      });
      res.json({ task });
    } catch (error) {
      next(error);
    }
  });

  app.get('/', (_req, res) => sendAsset(res, 'index.html', 'text/html; charset=utf-8'));
  app.get('/dashboard.css', (_req, res) => sendAsset(res, 'dashboard.css', 'text/css; charset=utf-8'));
  app.get('/studio', (_req, res) => sendAsset(res, 'studio.html', 'text/html; charset=utf-8'));
  app.get('/studio.css', (_req, res) => sendAsset(res, 'studio.css', 'text/css; charset=utf-8'));
  app.get('/match', (_req,res)=>sendAsset(res,'match.html','text/html; charset=utf-8'));
  app.get('/match.css', (_req,res)=>sendAsset(res,'match.css','text/css; charset=utf-8'));
  for (const file of ['town-scene.js','match.js','selfie.js','match-stage.js','match-copy.js','studio.js', 'loft.js', 'relations.js']) {
    app.get('/' + file, (_req, res) => sendAsset(res, file, 'text/javascript; charset=utf-8'));
  }
  // three r186+ dropped the minified builds; serve the remaining ESM files and keep the old URLs.
  const threeDir = dirname(fileURLToPath(import.meta.resolve('three')));
  const threeFiles: Record<string, string> = {
    'three.module.js': 'three.module.js',
    'three.core.js': 'three.core.js',
    'three.module.min.js': 'three.module.js',
    'three.core.min.js': 'three.core.js',
  };
  for (const [route, file] of Object.entries(threeFiles)) {
    app.get('/' + route, (_req, res) => res.sendFile(join(threeDir, file)));
  }
  app.get('/dashboard.js', (_req, res) => sendAsset(res, 'dashboard.js', 'text/javascript; charset=utf-8'));
  app.get('/office.js', (_req, res) => sendAsset(res, 'office.js', 'text/javascript; charset=utf-8'));
  app.get('/office3d-math.js', (_req, res) => sendAsset(res, 'office3d-math.js', 'text/javascript; charset=utf-8'));
  app.get('/office3d.js', (_req, res) => sendAsset(res, 'office3d.js', 'text/javascript; charset=utf-8'));
  app.get('/favicon.svg', (_req, res) => sendAsset(res, 'favicon.svg', 'image/svg+xml'));

  app.options('/mcp', mcpCors);
  app.use('/mcp', mcpCors);

  // Streamable HTTP sessions issue many POSTs plus GET/DELETE. Key by the TCP
  // peer so a tunnel cannot bypass the limit by rotating X-Forwarded-For.
  const mcpLimiter = rateLimit({
    windowMs: 60_000,
    max: LIMITS.mcpPerMinute,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.socket.remoteAddress ?? 'unknown',
    handler: (_req, res) => {
      res.setHeader('cache-control', 'no-store');
      res.status(429).json({ error: 'rate_limited' });
    },
  });

  app.post('/mcp', mcpLimiter, async (req, res) => {
    const bot = authenticate(req);
    if (!bot) {
      recordAuditSafe(store, {
        eventType: 'auth_failure',
        actorKind: 'bot',
        actorId: null,
        botId: null,
        outcome: 'denied',
        detail: { path: '/mcp', reason: 'unauthorized' },
      });
      sendUnauthorizedMcp(res, issuer);
      return;
    }
    const sessionHeader = req.get('mcp-session-id');
    try {
      if (sessionHeader) {
        const existing = sessions.get(sessionHeader);
        if (!existing) {
          res.status(404).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Session not found' }, id: null });
          return;
        }
        if (existing.botId !== bot.id) {
          recordAuditSafe(store, {
            eventType: 'auth_failure',
            actorKind: 'bot',
            actorId: bot.id,
            botId: bot.id,
            outcome: 'denied',
            detail: { path: '/mcp', reason: 'session_mismatch' },
          });
          res.status(403).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Forbidden' }, id: null });
          return;
        }
        existing.lastUsed = Date.now();
        await existing.transport.handleRequest(req, res, req.body);
        return;
      }
      if (!isInitializeRequest(req.body)) {
        res.status(400).json({
          jsonrpc: '2.0',
          error: { code: -32000, message: 'Bad Request: No valid session ID provided' },
          id: null,
        });
        return;
      }
      if (sessions.size >= MAX_SESSIONS) {
        res.status(503).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Too many sessions' }, id: null });
        return;
      }
      const mcp = createMcpServer(switchboard, bot.id);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        enableJsonResponse: true,
        onsessioninitialized: (sessionId) => {
          sessions.set(sessionId, { transport, server: mcp, botId: bot.id, lastUsed: Date.now() });
        },
      });
      transport.onclose = () => {
        if (transport.sessionId) sessions.delete(transport.sessionId);
      };
      await mcp.connect(transport);
      await transport.handleRequest(req, res, req.body);
      if (transport.sessionId && !sessions.has(transport.sessionId)) {
        sessions.set(transport.sessionId, { transport, server: mcp, botId: bot.id, lastUsed: Date.now() });
      }
    } catch (error) {
      console.error('mcp request failed', error instanceof Error ? error.name : 'error');
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
      }
    }
  });

  const sessionRequest = async (req: Request, res: Response) => {
    const bot = authenticate(req);
    if (!bot) {
      recordAuditSafe(store, {
        eventType: 'auth_failure',
        actorKind: 'bot',
        actorId: null,
        botId: null,
        outcome: 'denied',
        detail: { path: '/mcp', reason: 'unauthorized' },
      });
      sendUnauthorizedMcp(res, issuer);
      return;
    }
    const sessionHeader = req.get('mcp-session-id');
    const existing = sessionHeader ? sessions.get(sessionHeader) : undefined;
    if (!existing || existing.botId !== bot.id) {
      res.status(404).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Session not found' }, id: null });
      return;
    }
    existing.lastUsed = Date.now();
    await existing.transport.handleRequest(req, res);
  };

  app.get('/mcp', mcpLimiter, (req, res, next) => {
    sessionRequest(req, res).catch(next);
  });
  app.delete('/mcp', mcpLimiter, (req, res, next) => {
    sessionRequest(req, res).catch(next);
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });
  app.use((_req, res) => {
    res.status(404).type('text/plain').send('not found');
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ServiceError) {
      res.status(error.httpStatus).json({ error: error.code, message: error.message });
      return;
    }
    const status =
      typeof error === 'object' && error && 'status' in error && typeof (error as { status?: unknown }).status === 'number'
        ? (error as { status: number }).status
        : 500;
    if (status === 413) {
      res.status(413).json({ error: 'payload_too_large' });
      return;
    }
    console.error('request failed');
    if (!res.headersSent) res.status(500).json({ error: 'internal_error' });
  });

  const handle: AppHandle = {
    app,
    server: null,
    async close() {
      clearInterval(sweep);
      clearInterval(alertSweep);
      clearInterval(feed);
      for (const stream of streams) stream.end();
      streams.clear();
      const closing = [...sessions.values()];
      sessions.clear();
      await Promise.all(closing.map((session) => session.transport.close().catch(() => undefined)));
      const httpServer = handle.server;
      if (!httpServer) return;
      await new Promise<void>((resolve, reject) => {
        httpServer.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };

  return handle;
}

export async function listen(handle: AppHandle, runtime: RuntimeConfig): Promise<number> {
  const host = resolveListenHost(runtime.host);
  const server = createServer(handle.app);
  handle.server = server;
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(runtime.port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (address && typeof address === 'object') return address.port;
  return runtime.port;
}

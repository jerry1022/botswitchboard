import './quiet.js';
import { listenMobile, workspacePath } from './remote.js';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  auditEventsToCsv,
  auditExportJsonl,
  loadOrCreateAuditHmacKey,
  parseAuditJsonl,
  resolveAuditHmacKey,
  verifyAuditChain,
} from './audit.js';
import { buildInitialConfig, defaultConfigPath, loadConfig, persistBotTrust, persistChannelAccess, persistHumanAlerts, persistOvernightDigest, persistUsageBudget, syncBots, syncChannelAccess, syncHumanAlerts, syncOvernightDigest, syncUsageBudget, writeConfig, type BotFile } from './config.js';
import { formatDigestText, parseDigestHours } from './digest.js';
import { createSecret, createToken, redactSecrets } from './crypto.js';
import { ensurePrivateDirectory, protectDesktopScope } from './permissions.js';
import {
  isDesktopManaged,
  isLoopbackForced,
  LOOPBACK_HOST,
  readyLine,
  resolveListenHost,
  resolvePublicUrl,
} from './runtime-policy.js';
import { PUBLIC_URL_ENV, validatePublicUrl } from './public-url.js';
import { seedDemo, DEMO_ADMIN_TOKEN, DEMO_TOKENS } from './seed.js';
import { createApp, listen } from './server.js';
import { Switchboard } from './service.js';
import { Store } from './store.js';
import { DEFAULT_CIRCUIT, VENDORS, type Vendor, type WakeMode } from './types.js';
import { VERSION } from './version.js';

if (isLoopbackForced()) process.umask(0o077);

interface Flags {
  flags: Map<string, string | true>;
  positionals: string[];
}

function parseArgs(argv: string[]): Flags {
  const flags = new Map<string, string | true>();
  const positionals: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg) continue;
    if (arg === '--') continue;
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[index + 1];
      if (next === undefined || next.startsWith('--')) flags.set(key, true);
      else {
        flags.set(key, next);
        index += 1;
      }
    } else {
      positionals.push(arg);
    }
  }
  return { flags, positionals };
}

function flagString(flags: Map<string, string | true>, key: string): string | undefined {
  const value = flags.get(key);
  return typeof value === 'string' ? value : undefined;
}

function help(): void {
  console.log(`BotSwitchboard ${VERSION}

Usage:
  botswitchboard init [--config path] [--force]
  botswitchboard start [--config path] [--port 3737] [--host 127.0.0.1]
  botswitchboard init --workspace name
  botswitchboard start --workspace name --port 3737 --mobile-port 3838
  botswitchboard demo [--port 3737] [--host 127.0.0.1]
  botswitchboard add-bot --id <id> --name <name> --vendor <vendor> [--wake-mode poll] [--trust cloud]
  botswitchboard privacy status [--config path]
  botswitchboard privacy enable|disable [--config path]
  botswitchboard bot-trust --id <id> --trust local|cloud|untrusted [--config path]
  botswitchboard audit verify <file|db> [--config path] [--key path]
  botswitchboard audit export [--config path] [--format jsonl|csv] [--out path]
  botswitchboard checkpoint list [--config path] [--status status] [--from-bot id] [--to-bot id] [--reason reason]
  botswitchboard checkpoint export <id> [--config path] [--format md|json] [--out path]
  botswitchboard channel list [--config path]
  botswitchboard channel set --channel <name> --mode open|restricted [--member bot:read|write ...] [--config path]
  botswitchboard usage list [--config path]
  botswitchboard usage export --csv [--config path] [--kind events|summary] [--out path]
  botswitchboard digest [--hours 12] [--json] [--send] [--config path]
  botswitchboard digest status [--config path]
  botswitchboard digest enable|disable [--hours 12] [--send-hour-utc 0] [--config path]

Vendors: ${VENDORS.join(', ')}
Wake modes: webhook, poll, email_webhook
`);
}

function openConfiguredStore(configPath: string): { store: Store; loaded: ReturnType<typeof loadConfig> } {
  const loaded = loadConfig(configPath);
  const auditHmacKey = loadOrCreateAuditHmacKey(dirname(loaded.configPath));
  const store = new Store(loaded.databasePath, {
    auditHmacKey,
    auditRetention: loaded.audit,
  });
  return { store, loaded };
}

function protectDesktopFiles(configPath: string | null, databasePath: string | null): void {
  if (!isDesktopManaged()) return;
  protectDesktopScope(configPath, databasePath);
}

function printIssued(file: ReturnType<typeof buildInitialConfig>, configPath: string): void {
  console.log(`Wrote ${configPath} (mode 0600).`);
  if (isDesktopManaged()) return;
  console.log('Credentials below are shown once. The database stores only token hashes.');
  console.log(`admin     ${file.adminToken}`);
  for (const bot of file.bots) {
    console.log(`${bot.id.padEnd(14)} ${bot.token}    ${bot.wakeMode}`);
  }
  if (file.bots.some((bot) => bot.wakeMode === 'webhook' && !bot.wakeUrl)) {
    console.log('Grok Bot is set to webhook with no URL yet. Add wakeUrl before expecting a POST.');
  }
}

async function init(flags: Map<string, string | true>): Promise<void> {
  const configPath = resolve(flagString(flags, 'config') ?? defaultConfigPath());
  if (existsSync(configPath) && flags.get('force') !== true) {
    console.error(`Config already exists at ${configPath}. Pass --force to replace it.`);
    process.exitCode = 1;
    return;
  }
  if (isDesktopManaged()) ensurePrivateDirectory(dirname(configPath));
  const file = buildInitialConfig();
  writeConfig(configPath, file);
  loadOrCreateAuditHmacKey(dirname(configPath));
  protectDesktopFiles(configPath, null);
  printIssued(file, configPath);
}

async function start(flags: Map<string, string | true>): Promise<void> {
  const configPath = resolve(flagString(flags, 'config') ?? defaultConfigPath());
  const portFlag = flagString(flags, 'port');
  const hostFlag = flagString(flags, 'host');
  let portOverride: number | undefined;
  if (portFlag !== undefined) {
    portOverride = Number(portFlag);
    if (!Number.isInteger(portOverride) || portOverride < 0 || portOverride > 65535) {
      throw new Error('--port must be an integer from 0 to 65535');
    }
  }
  const loaded = loadConfig(configPath, {
    ...(hostFlag ? { host: hostFlag } : {}),
    ...(portOverride !== undefined ? { port: portOverride } : {}),
  });
  const workspace=flagString(flags,'workspace');
  const mobilePort=flagString(flags,'mobile-port');
  if(flags.has('mobile-port') && (!workspace || !mobilePort || isDesktopManaged()))
    throw new Error('Use --mobile-port with --workspace in CLI mode');
  if(workspace && loaded.databasePath !== resolve(dirname(configPath),'botswitchboard.db'))
    throw new Error('Each named workspace must keep its own botswitchboard.db');
  const host = workspace ? '127.0.0.1' : resolveListenHost(loaded.host);
  const port = loaded.port;
  const auditHmacKey = loadOrCreateAuditHmacKey(dirname(loaded.configPath));
  const store = new Store(loaded.databasePath, {
    auditHmacKey,
    auditRetention: loaded.audit,
  });
  syncBots(store, loaded.file.bots);
  syncHumanAlerts(store, loaded.humanAlerts);
  syncChannelAccess(store, loaded.channelAccess);
  syncUsageBudget(store, loaded.usageBudget);
  syncOvernightDigest(store, loaded.overnightDigest);
  protectDesktopFiles(loaded.configPath, loaded.databasePath);
  const board = new Switchboard({
    store,
    circuit: loaded.circuit,
    allowPrivateWebhooks: loaded.allowPrivateWebhooks,
    localWebhookAllowlist: loaded.localWebhookAllowlist,
    publicUrl: resolvePublicUrl(loaded.publicUrl, port),
    persistHumanAlerts: (file) => persistHumanAlerts(loaded.configPath, file),
    persistChannelAccess: (entries) => persistChannelAccess(loaded.configPath, entries),
    persistUsageBudget: (budget) => persistUsageBudget(loaded.configPath, budget),
    persistOvernightDigest: (settings) => persistOvernightDigest(loaded.configPath, settings),
  });
  await serve(board, store, {
    host,
    port,
    adminToken: loaded.adminToken,
    demo: false,
    bots: loaded.file.bots.map((bot) => `${bot.id} (${bot.wakeMode})`).join(', '),
    configPath: loaded.configPath,
    databasePath: loaded.databasePath,
    workspace, mobilePort: mobilePort===undefined?undefined:Number(mobilePort),
  });
}

async function demo(flags: Map<string, string | true>): Promise<void> {
  const requestedHost = flagString(flags, 'host') ?? process.env.HOST ?? '127.0.0.1';
  const host = resolveListenHost(requestedHost);
  const port = flagString(flags, 'port') ? Number(flagString(flags, 'port')) : Number(process.env.PORT ?? 3737);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('--port must be an integer');
  const publicUrl = isLoopbackForced()
    ? resolvePublicUrl('', port)
    : process.env[PUBLIC_URL_ENV]?.trim()
      ? validatePublicUrl(process.env[PUBLIC_URL_ENV]!.trim())
      : `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`;
  const store = new Store(':memory:');
  await seedDemo(store, publicUrl);
  const board = new Switchboard({
    store,
    circuit: DEFAULT_CIRCUIT,
    allowPrivateWebhooks: false,
    publicUrl,
    demo: true,
  });
  console.log('BotSwitchboard demo. The database is ephemeral.');
  if (!isDesktopManaged()) {
    console.log('Public demo credentials (do not reuse them outside this process):');
    for (const [id, token] of Object.entries(DEMO_TOKENS)) {
      console.log(`  ${id.padEnd(14)} ${token}`);
    }
    console.log(`  ${'admin'.padEnd(14)} ${DEMO_ADMIN_TOKEN}`);
  }
  await serve(board, store, {
    host,
    port,
    adminToken: DEMO_ADMIN_TOKEN,
    demo: true,
    bots: 'claude (poll), codex (poll), gemini (poll)',
    configPath: null,
    databasePath: null,
  });
}

async function addBot(flags: Map<string, string | true>): Promise<void> {
  const configPath = resolve(flagString(flags, 'config') ?? defaultConfigPath());
  const loaded = loadConfig(configPath);
  const id = flagString(flags, 'id');
  const name = flagString(flags, 'name');
  const vendor = flagString(flags, 'vendor') ?? 'custom';
  const wakeMode = (flagString(flags, 'wake-mode') ?? 'poll') as WakeMode;
  const trustLevel = (flagString(flags, 'trust') ?? 'cloud') as BotFile['trustLevel'];
  if (!id || !name) {
    console.error('add-bot requires --id and --name');
    process.exitCode = 1;
    return;
  }
  if (!(VENDORS as readonly string[]).includes(vendor)) {
    console.error(`vendor must be ${VENDORS.join(', ')}`);
    process.exitCode = 1;
    return;
  }
  if (!['webhook', 'poll', 'email_webhook'].includes(wakeMode)) {
    console.error('wake-mode must be webhook, poll, or email_webhook');
    process.exitCode = 1;
    return;
  }
  if (trustLevel !== 'local' && trustLevel !== 'cloud' && trustLevel !== 'untrusted') {
    console.error('trust must be local, cloud, or untrusted');
    process.exitCode = 1;
    return;
  }
  if (loaded.file.bots.some((bot) => bot.id === id)) {
    console.error(`Bot ${id} already exists`);
    process.exitCode = 1;
    return;
  }
  const token = createToken();
  const bot: BotFile = {
    id,
    name,
    vendor: vendor as Vendor,
    token,
    wakeMode,
    trustLevel,
    ...(flagString(flags, 'wake-url') ? { wakeUrl: flagString(flags, 'wake-url') } : {}),
    ...(flagString(flags, 'wake-secret') ? { wakeSecret: flagString(flags, 'wake-secret') } : {}),
    ...(wakeMode !== 'poll' && !flagString(flags, 'wake-secret') ? { wakeSecret: createSecret() } : {}),
    ...(flagString(flags, 'email') ? { email: flagString(flags, 'email') } : {}),
  };
  const next = { ...loaded.file, bots: [...loaded.file.bots, bot] };
  writeConfig(configPath, next);
  const store = new Store(loaded.databasePath, {
    auditHmacKey: loadOrCreateAuditHmacKey(dirname(loaded.configPath)),
    auditRetention: loaded.audit,
  });
  try {
    syncBots(store, [bot]);
  } finally {
    store.close();
  }
  const base = loaded.publicUrl.replace(/\/$/, '');
  if (isDesktopManaged()) {
    console.log(`Added ${bot.id}. The token is stored in the config file.`);
    return;
  }
  console.log(`Added ${bot.id}. Token shown once; the database stores only a hash.`);
  console.log(`token     ${token}`);
  console.log(`mcp       ${base}/mcp`);
  console.log(`header    Authorization: Bearer ${token}`);
  console.log(`query     ${base}/mcp?token=${token}`);
}

async function serve(
  board: Switchboard,
  store: Store,
  options: {
    host: string;
    port: number;
    adminToken: string | null;
    demo: boolean;
    bots: string;
    configPath: string | null;
    databasePath: string | null;
    workspace?:string;
    mobilePort?:number;
  },
): Promise<void> {
  const handle = createApp(board, store, {
    host: options.host,
    port: options.port,
    adminToken: options.adminToken,
    demo: options.demo,
    configPath: options.configPath,
  });
  let port = options.port;
  let closeMobile:(()=>Promise<void>)|undefined;
  try {
    port = await listen(handle, { host: options.host, port: options.port, adminToken: options.adminToken, demo: options.demo });
    if(options.mobilePort!==undefined && options.workspace && options.configPath){
      closeMobile=await listenMobile(options.mobilePort,store.mobile(board,dirname(options.configPath),options.workspace));
    }
  } catch (error) {
    await handle.close().catch(()=>undefined);
    store.close();
    if (error instanceof Error && 'code' in error && (error as { code?: string }).code === 'EADDRINUSE') {
      throw new Error(`Port ${options.port} is already in use. Pass --port to choose another.`);
    }
    throw error;
  }
  const bound = handle.server?.address();
  const boundHost = bound && typeof bound === 'object' ? bound.address : options.host;
  if (isLoopbackForced() && boundHost !== LOOPBACK_HOST) {
    await handle.close().catch(() => undefined);
    store.close();
    throw new Error('Desktop mode refuses to listen outside 127.0.0.1');
  }
  protectDesktopFiles(options.configPath, options.databasePath);
  const shownHost = options.host === '0.0.0.0' ? '127.0.0.1' : options.host;
  console.log(`BotSwitchboard ${VERSION} listening on http://${options.host}:${port}`);
  console.log(`dashboard  http://${shownHost}:${port}/`);
  console.log(`mcp        http://${shownHost}:${port}/mcp`);
  console.log(`health     http://${shownHost}:${port}/health`);
  console.log(`bots       ${options.bots}`);
  if (options.host === '0.0.0.0') {
    console.log('Bound to 0.0.0.0. Do not expose this port without a firewall or TLS proxy.');
  }
  if (isDesktopManaged()) console.log(readyLine(port, options.demo));

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await closeMobile?.();
    await handle.close();
    store.close();
    process.exit(0);
  };
  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
}

async function auditCommand(flags: Map<string, string | true>, positionals: string[]): Promise<void> {
  const sub = positionals[1];
  if (sub === 'verify') return auditVerify(flags, positionals[2]);
  if (sub === 'export') return auditExport(flags);
  console.error('audit requires verify or export');
  process.exitCode = 1;
}

async function auditVerify(flags: Map<string, string | true>, target: string | undefined): Promise<void> {
  if (!target) {
    console.error('audit verify requires a JSONL file or SQLite database path');
    process.exitCode = 1;
    return;
  }
  const absolute = resolve(target);
  if (!existsSync(absolute)) {
    console.error(`Not found: ${absolute}`);
    process.exitCode = 1;
    return;
  }
  const configPath = flagString(flags, 'config');
  const keyPath = flagString(flags, 'key');
  const hmacKey = resolveAuditHmacKey({
    keyPath: keyPath ?? null,
    configPath: configPath ?? (existsSync(defaultConfigPath()) ? defaultConfigPath() : null),
    databasePath: absolute.endsWith('.jsonl') ? null : absolute,
  });
  if (!hmacKey) {
    console.error('audit verify requires the HMAC key (--key or --config)');
    process.exitCode = 1;
    return;
  }
  const looksJsonl = absolute.endsWith('.jsonl') || absolute.endsWith('.json');
  if (looksJsonl) {
    const parsed = parseAuditJsonl(readFileSync(absolute, 'utf8'));
    const result = verifyAuditChain(parsed.events, parsed.checkpoint, hmacKey);
    printVerify(result);
    return;
  }
  const store = new Store(absolute, { auditHmacKey: hmacKey });
  try {
    printVerify(store.verifyAudit(hmacKey));
  } finally {
    store.close();
  }
}

function printVerify(result: { ok: boolean; checked: number; hmacChecked: boolean; reason: string | null }): void {
  if (result.ok) {
    console.log(`audit chain ok (${result.checked} row(s)${result.hmacChecked ? ', hmac verified' : ', hash chain only'})`);
    return;
  }
  console.error(`audit chain failed: ${result.reason ?? 'unknown'} (${result.checked} row(s) checked)`);
  process.exitCode = 1;
}

async function auditExport(flags: Map<string, string | true>): Promise<void> {
  const configPath = resolve(flagString(flags, 'config') ?? defaultConfigPath());
  const format = flagString(flags, 'format') ?? 'jsonl';
  if (format !== 'jsonl' && format !== 'csv') {
    console.error('format must be jsonl or csv');
    process.exitCode = 1;
    return;
  }
  const { store } = openConfiguredStore(configPath);
  try {
    const events = store.listAuditForExport(10_000);
    const body = format === 'csv' ? auditEventsToCsv(events) : auditExportJsonl(store.getAuditCheckpoint(), events);
    const out = flagString(flags, 'out');
    if (out) writeFileSync(resolve(out), body, { encoding: 'utf8', mode: 0o600 });
    else process.stdout.write(body);
  } finally {
    store.close();
  }
}

async function checkpointCommand(flags: Map<string, string | true>, positionals: string[]): Promise<void> {
  const sub = positionals[1];
  if (sub === 'list') return checkpointList(flags);
  if (sub === 'export') return checkpointExport(flags, positionals[2]);
  console.error('checkpoint requires list or export');
  process.exitCode = 1;
}

function openCheckpointBoard(configPath: string): { store: Store; board: Switchboard } {
  const { store, loaded } = openConfiguredStore(configPath);
  const board = new Switchboard({
    store,
    circuit: loaded.circuit,
    allowPrivateWebhooks: loaded.allowPrivateWebhooks,
    localWebhookAllowlist: loaded.localWebhookAllowlist,
    publicUrl: loaded.publicUrl || 'http://127.0.0.1',
  });
  return { store, board };
}

async function checkpointList(flags: Map<string, string | true>): Promise<void> {
  const configPath = resolve(flagString(flags, 'config') ?? defaultConfigPath());
  const { store, board } = openCheckpointBoard(configPath);
  try {
    const checkpoints = await board.listCheckpoints(null, {
      ...(flagString(flags, 'status') ? { status: flagString(flags, 'status') } : {}),
      ...(flagString(flags, 'from-bot') ? { fromBot: flagString(flags, 'from-bot') } : {}),
      ...(flagString(flags, 'to-bot') ? { toBot: flagString(flags, 'to-bot') } : {}),
      ...(flagString(flags, 'reason') ? { reason: flagString(flags, 'reason') } : {}),
    });
    process.stdout.write(`${JSON.stringify({ checkpoints }, null, 2)}\n`);
  } finally {
    store.close();
  }
}

async function checkpointExport(flags: Map<string, string | true>, id: string | undefined): Promise<void> {
  if (!id) {
    console.error('checkpoint export requires a checkpoint id');
    process.exitCode = 1;
    return;
  }
  const formatFlag = flagString(flags, 'format') ?? 'md';
  if (formatFlag !== 'md' && formatFlag !== 'markdown' && formatFlag !== 'json') {
    console.error('format must be md or json');
    process.exitCode = 1;
    return;
  }
  const configPath = resolve(flagString(flags, 'config') ?? defaultConfigPath());
  const { store, board } = openCheckpointBoard(configPath);
  try {
    const exported = board.exportCheckpoint(id, formatFlag === 'json' ? 'json' : 'markdown');
    const out = flagString(flags, 'out');
    if (out) writeFileSync(resolve(out), exported.body, { encoding: 'utf8', mode: 0o600 });
    else process.stdout.write(exported.body);
  } finally {
    store.close();
  }
}

async function channelCommand(flags: Map<string, string | true>, positionals: string[]): Promise<void> {
  const sub = positionals[1];
  if (sub === 'list') return channelList(flags);
  if (sub === 'set') return channelSet(flags);
  console.error('channel requires list or set');
  process.exitCode = 1;
}

function openChannelBoard(configPath: string): { store: Store; board: Switchboard; loaded: ReturnType<typeof loadConfig> } {
  const { store, loaded } = openConfiguredStore(configPath);
  syncBots(store, loaded.file.bots);
  const board = new Switchboard({
    store,
    circuit: loaded.circuit,
    allowPrivateWebhooks: loaded.allowPrivateWebhooks,
    localWebhookAllowlist: loaded.localWebhookAllowlist,
    publicUrl: loaded.publicUrl || 'http://127.0.0.1',
    persistChannelAccess: (entries) => persistChannelAccess(loaded.configPath, entries),
  });
  return { store, board, loaded };
}

async function channelList(flags: Map<string, string | true>): Promise<void> {
  const configPath = resolve(flagString(flags, 'config') ?? defaultConfigPath());
  const { store, board } = openChannelBoard(configPath);
  try {
    process.stdout.write(`${JSON.stringify({ channels: board.listChannelAccess() }, null, 2)}\n`);
  } finally {
    store.close();
  }
}

async function channelSet(flags: Map<string, string | true>): Promise<void> {
  const channel = flagString(flags, 'channel');
  const mode = flagString(flags, 'mode');
  if (!channel || (mode !== 'open' && mode !== 'restricted')) {
    console.error('channel set requires --channel and --mode open|restricted');
    process.exitCode = 1;
    return;
  }
  const members: Array<{ botId: string; access: 'read' | 'write' }> = [];
  const rawMembers = flagString(flags, 'member');
  if (rawMembers) {
    for (const part of rawMembers.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const split = trimmed.split(':');
      const botId = split[0]?.trim() ?? '';
      const access = split[1]?.trim() ?? '';
      if (!botId || (access !== 'read' && access !== 'write')) {
        console.error('each --member entry must be botId:read or botId:write');
        process.exitCode = 1;
        return;
      }
      members.push({ botId, access });
    }
  }
  const configPath = resolve(flagString(flags, 'config') ?? defaultConfigPath());
  const { store, board } = openChannelBoard(configPath);
  try {
    const saved = board.setChannelAccess(channel, { mode, members });
    process.stdout.write(`${JSON.stringify({ channel: saved }, null, 2)}\n`);
  } finally {
    store.close();
  }
}

async function usageCommand(flags: Map<string, string | true>, positionals: string[]): Promise<void> {
  const sub = positionals[1];
  if (sub === 'list') return usageList(flags);
  if (sub === 'export') return usageExport(flags);
  console.error('usage requires list or export');
  process.exitCode = 1;
}

function openUsageBoard(configPath: string): { store: Store; board: Switchboard } {
  const { store, loaded } = openConfiguredStore(configPath);
  syncBots(store, loaded.file.bots);
  syncUsageBudget(store, loaded.usageBudget);
  const board = new Switchboard({
    store,
    circuit: loaded.circuit,
    allowPrivateWebhooks: loaded.allowPrivateWebhooks,
    localWebhookAllowlist: loaded.localWebhookAllowlist,
    publicUrl: loaded.publicUrl || 'http://127.0.0.1',
  });
  return { store, board };
}

async function usageList(flags: Map<string, string | true>): Promise<void> {
  const configPath = resolve(flagString(flags, 'config') ?? defaultConfigPath());
  const { store, board } = openUsageBoard(configPath);
  try {
    process.stdout.write(`${JSON.stringify(board.usageDashboard(), null, 2)}\n`);
  } finally {
    store.close();
  }
}

function openDigestBoard(configPath: string): { store: Store; board: Switchboard } {
  const { store, loaded } = openConfiguredStore(configPath);
  syncBots(store, loaded.file.bots);
  syncHumanAlerts(store, loaded.humanAlerts);
  syncOvernightDigest(store, loaded.overnightDigest);
  const board = new Switchboard({
    store,
    circuit: loaded.circuit,
    allowPrivateWebhooks: loaded.allowPrivateWebhooks,
    localWebhookAllowlist: loaded.localWebhookAllowlist,
    publicUrl: loaded.publicUrl || 'http://127.0.0.1',
    persistOvernightDigest: (settings) => persistOvernightDigest(loaded.configPath, settings),
  });
  return { store, board };
}

async function digestCommand(flags: Map<string, string | true>, positionals: string[]): Promise<void> {
  const sub = positionals[1];
  const configPath = resolve(flagString(flags, 'config') ?? defaultConfigPath());
  const { store, board } = openDigestBoard(configPath);
  try {
    if (sub === 'status') {
      process.stdout.write(`${JSON.stringify(store.getDigestSettings(), null, 2)}\n`);
      return;
    }
    if (sub === 'enable' || sub === 'disable') {
      const hoursFlag = flagString(flags, 'hours');
      const hourFlag = flagString(flags, 'send-hour-utc');
      const saved = board.updateDigestSettings({
        enabled: sub === 'enable',
        ...(hoursFlag !== undefined ? { hours: parseDigestHours(hoursFlag) } : {}),
        ...(hourFlag !== undefined ? { sendHourUtc: Number(hourFlag) } : {}),
      });
      process.stdout.write(`${JSON.stringify(saved, null, 2)}\n`);
      return;
    }
    if (sub && sub !== 'show') {
      console.error('digest requires show, status, enable, disable, or no subcommand');
      process.exitCode = 1;
      return;
    }
    const hoursFlag = flagString(flags, 'hours');
    const hours = hoursFlag !== undefined ? parseDigestHours(hoursFlag) : undefined;
    if (flags.get('send') === true) {
      const result = await board.sendOvernightDigest({ hours, scheduled: false });
      await board.flushAlerts();
      if (flags.get('json') === true) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      else process.stdout.write(`${formatDigestText(result.digest)}\n`);
      return;
    }
    const digest = board.digestDashboard(hours);
    if (flags.get('json') === true) process.stdout.write(`${JSON.stringify(digest, null, 2)}\n`);
    else process.stdout.write(`${formatDigestText(digest)}\n`);
  } finally {
    store.close();
  }
}

async function privacyCommand(flags: Map<string, string | true>, positionals: string[]): Promise<void> {
  const action = positionals[1] ?? 'status';
  const configPath = resolve(flagString(flags, 'config') ?? defaultConfigPath());
  const { store, loaded } = openConfiguredStore(configPath);
  try {
    syncBots(store, loaded.file.bots);
    if (action === 'status') {
      const settings = store.getPrivacySettings();
      process.stdout.write(`${JSON.stringify({ enabled: settings.enabled, detectors: settings.detectors, customPatterns: settings.customPatterns.length }, null, 2)}\n`);
      return;
    }
    if (action === 'enable' || action === 'disable') {
      const settings = store.setPrivacySettings({ enabled: action === 'enable' });
      process.stdout.write(`${JSON.stringify({ enabled: settings.enabled }, null, 2)}\n`);
      return;
    }
    console.error('privacy requires status, enable, or disable');
    process.exitCode = 1;
  } finally {
    store.close();
  }
}

async function usageExport(flags: Map<string, string | true>): Promise<void> {
  if (flags.get('csv') !== true) {
    console.error('usage export requires --csv');
    process.exitCode = 1;
    return;
  }
  const kindFlag = flagString(flags, 'kind') ?? 'events';
  if (kindFlag !== 'events' && kindFlag !== 'summary') {
    console.error('kind must be events or summary');
    process.exitCode = 1;
    return;
  }
  const configPath = resolve(flagString(flags, 'config') ?? defaultConfigPath());
  const { store, board } = openUsageBoard(configPath);
  try {
    const exported = board.exportUsageCsv(kindFlag);
    const out = flagString(flags, 'out');
    if (out) writeFileSync(resolve(out), exported.body, { encoding: 'utf8', mode: 0o600 });
    else process.stdout.write(exported.body);
  } finally {
    store.close();
  }
}

async function botTrustCommand(flags: Map<string, string | true>): Promise<void> {
  const configPath = resolve(flagString(flags, 'config') ?? defaultConfigPath());
  const id = flagString(flags, 'id');
  const trust = flagString(flags, 'trust');
  if (!id || (trust !== 'local' && trust !== 'cloud' && trust !== 'untrusted')) {
    console.error('bot-trust requires --id and --trust local|cloud|untrusted');
    process.exitCode = 1;
    return;
  }
  const { store, loaded } = openConfiguredStore(configPath);
  try {
    syncBots(store, loaded.file.bots);
    const bot = store.setBotTrust(id, trust);
    persistBotTrust(configPath, bot.id, bot.trustLevel);
    process.stdout.write(`${JSON.stringify({ id: bot.id, trustLevel: bot.trustLevel }, null, 2)}\n`);
  } finally {
    store.close();
  }
}

async function main(): Promise<void> {
  const { flags, positionals } = parseArgs(process.argv.slice(2));
  const command = positionals[0] ?? 'help';
  if(flags.has('workspace')){
    if(flags.has('config') || !flagString(flags,'workspace') || command==='demo') throw Error('Use a named workspace without --config or demo');
    flags.set('config',workspacePath(flagString(flags,'workspace')!));
  }
  if (command === 'help' || flags.get('help') === true) {
    help();
    return;
  }
  if (command === 'init') return init(flags);
  if (command === 'start') return start(flags);
  if (command === 'demo') return demo(flags);
  if (command === 'add-bot') return addBot(flags);
  if (command === 'audit') return auditCommand(flags, positionals);
  if (command === 'checkpoint') return checkpointCommand(flags, positionals);
  if (command === 'channel') return channelCommand(flags, positionals);
  if (command === 'usage') return usageCommand(flags, positionals);
  if (command === 'digest') return digestCommand(flags, positionals);
  if (command === 'privacy') return privacyCommand(flags, positionals);
  if (command === 'bot-trust') return botTrustCommand(flags);
  console.error(`Unknown command ${command}`);
  help();
  process.exitCode = 1;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'failed';
  console.error(redactSecrets(message));
  process.exitCode = 1;
});

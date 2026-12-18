import './quiet.js';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildInitialConfig, defaultConfigPath, loadConfig, syncBots, writeConfig, type BotFile } from './config.js';
import { createSecret, createToken, redactSecrets } from './crypto.js';
import { ensurePrivateDirectory, ensurePrivateFile, protectDataDirectory } from './permissions.js';
import {
  isDesktopManaged,
  isLoopbackForced,
  LOOPBACK_HOST,
  readyLine,
  resolveListenHost,
  resolvePublicUrl,
} from './runtime-policy.js';
import { seedDemo, DEMO_ADMIN_TOKEN, DEMO_TOKENS } from './seed.js';
import { createApp, listen } from './server.js';
import { Switchboard } from './service.js';
import { Store } from './store.js';
import { DEFAULT_CIRCUIT, type Vendor, type WakeMode } from './types.js';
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
  botswitchboard demo [--port 3737] [--host 127.0.0.1]
  botswitchboard add-bot --id <id> --name <name> --vendor <vendor> [--wake-mode poll]

Vendors: grok, anthropic, openai, meta, custom
Wake modes: webhook, poll, email_webhook
`);
}

function protectDesktopFiles(configPath: string | null, databasePath: string | null): void {
  if (!isDesktopManaged()) return;
  if (configPath) {
    ensurePrivateDirectory(dirname(configPath));
    ensurePrivateFile(configPath);
    protectDataDirectory(dirname(configPath));
  }
  if (databasePath && databasePath !== ':memory:') {
    ensurePrivateDirectory(dirname(databasePath));
    ensurePrivateFile(databasePath);
    ensurePrivateFile(`${databasePath}-wal`);
    ensurePrivateFile(`${databasePath}-shm`);
    protectDataDirectory(dirname(databasePath));
  }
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
  const host = resolveListenHost(loaded.host);
  const port = loaded.port;
  const store = new Store(loaded.databasePath);
  syncBots(store, loaded.file.bots);
  protectDesktopFiles(loaded.configPath, loaded.databasePath);
  const board = new Switchboard({
    store,
    circuit: loaded.circuit,
    allowPrivateWebhooks: loaded.allowPrivateWebhooks,
    publicUrl: resolvePublicUrl(loaded.publicUrl, port),
  });
  await serve(board, store, {
    host,
    port,
    adminToken: loaded.adminToken,
    demo: false,
    bots: loaded.file.bots.map((bot) => `${bot.id} (${bot.wakeMode})`).join(', '),
    configPath: loaded.configPath,
    databasePath: loaded.databasePath,
  });
}

async function demo(flags: Map<string, string | true>): Promise<void> {
  const requestedHost = flagString(flags, 'host') ?? process.env.HOST ?? '127.0.0.1';
  const host = resolveListenHost(requestedHost);
  const port = flagString(flags, 'port') ? Number(flagString(flags, 'port')) : Number(process.env.PORT ?? 3737);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('--port must be an integer');
  const publicUrl = isLoopbackForced()
    ? resolvePublicUrl('', port)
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
    bots: 'grok-bot (webhook), claude-duet (poll), openai-dots (poll), meta-muse (poll)',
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
  if (!id || !name) {
    console.error('add-bot requires --id and --name');
    process.exitCode = 1;
    return;
  }
  if (!['grok', 'anthropic', 'openai', 'meta', 'custom'].includes(vendor)) {
    console.error('vendor must be grok, anthropic, openai, meta, or custom');
    process.exitCode = 1;
    return;
  }
  if (!['webhook', 'poll', 'email_webhook'].includes(wakeMode)) {
    console.error('wake-mode must be webhook, poll, or email_webhook');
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
    ...(flagString(flags, 'wake-url') ? { wakeUrl: flagString(flags, 'wake-url') } : {}),
    ...(flagString(flags, 'wake-secret') ? { wakeSecret: flagString(flags, 'wake-secret') } : {}),
    ...(wakeMode !== 'poll' && !flagString(flags, 'wake-secret') ? { wakeSecret: createSecret() } : {}),
    ...(flagString(flags, 'email') ? { email: flagString(flags, 'email') } : {}),
  };
  const next = { ...loaded.file, bots: [...loaded.file.bots, bot] };
  writeConfig(configPath, next);
  const store = new Store(loaded.databasePath);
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
  },
): Promise<void> {
  const handle = createApp(board, store, {
    host: options.host,
    port: options.port,
    adminToken: options.adminToken,
    demo: options.demo,
  });
  let port = options.port;
  try {
    port = await listen(handle, { host: options.host, port: options.port, adminToken: options.adminToken, demo: options.demo });
  } catch (error) {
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

async function main(): Promise<void> {
  const { flags, positionals } = parseArgs(process.argv.slice(2));
  const command = positionals[0] ?? 'help';
  if (command === 'help' || flags.get('help') === true) {
    help();
    return;
  }
  if (command === 'init') return init(flags);
  if (command === 'start') return start(flags);
  if (command === 'demo') return demo(flags);
  if (command === 'add-bot') return addBot(flags);
  console.error(`Unknown command ${command}`);
  help();
  process.exitCode = 1;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'failed';
  console.error(redactSecrets(message));
  process.exitCode = 1;
});

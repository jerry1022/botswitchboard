import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { redactSecrets } from '../src/crypto.js';
import { ensurePrivateDirectory, ensurePrivateFile, protectDataDirectory, protectDesktopScope, writePrivateJson } from '../src/permissions.js';
import { resolveListenHost, resolvePublicUrl } from '../src/runtime-policy.js';
import { CONTENT_SECURITY_POLICY, createApp, listen, type AppHandle } from '../src/server.js';
import { DEMO_TOKENS } from '../src/seed.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';
import { DEMO_BOT_CREDENTIALS, credentialLabels, credentialsFromConfig } from '../desktop/src/credentials.js';
import { DASHBOARD_CSP } from '../desktop/src/csp.js';
import { ensurePrivateDirectory as desktopDir, protectDataDirectory as desktopProtect } from '../desktop/src/files.js';
import { DESKTOP_ELECTRON_FUSES } from '../desktop/src/fuses.js';
import { assertLoopbackPlan, buildChildEnv, serverForkPlan } from '../desktop/src/fork-plan.js';
import { classifyNavigation, classifyWindowOpen, EXTERNAL_HTTPS_ALLOWLIST, isDashboardUrl } from '../desktop/src/navigation.js';
import { APP_NAME, resolveServerEntry, userDataPath } from '../desktop/src/paths.js';
import { parseServerLine } from '../desktop/src/protocol.js';
import { languageFromLocale, parseSettings } from '../desktop/src/settings.js';
import { dashboardWebPreferences } from '../desktop/src/web-preferences.js';

const handles: AppHandle[] = [];
const stores: Store[] = [];
const dirs: string[] = [];

afterEach(async () => {
  delete process.env.BOTSWITCHBOARD_DESKTOP;
  delete process.env.BOTSWITCHBOARD_FORCE_LOOPBACK;
  while (handles.length) await handles.pop()?.close().catch(() => undefined);
  while (stores.length) stores.pop()?.close();
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'botswitchboard-desktop-'));
  dirs.push(dir);
  return dir;
}

async function boot(host: string): Promise<{ port: number; address: string }> {
  const store = new Store(':memory:');
  stores.push(store);
  const board = new Switchboard({
    store,
    circuit: DEFAULT_CIRCUIT,
    allowPrivateWebhooks: false,
    publicUrl: 'http://127.0.0.1',
  });
  const runtime = { host, port: 0, adminToken: null, demo: false };
  const handle = createApp(board, store, runtime);
  handles.push(handle);
  const port = await listen(handle, runtime);
  const bound = handle.server?.address();
  if (!bound || typeof bound === 'string') throw new Error('missing address');
  return { port, address: bound.address };
}

describe('desktop loopback binding', () => {
  it('keeps the requested host when the desktop flags are unset', () => {
    expect(resolveListenHost('0.0.0.0', {})).toBe('0.0.0.0');
    expect(resolveListenHost('127.0.0.1', {})).toBe('127.0.0.1');
    expect(resolvePublicUrl('http://example.test:3737', 3737, {})).toBe('http://example.test:3737');
  });

  it('forces 127.0.0.1 when either desktop flag is set', () => {
    expect(resolveListenHost('0.0.0.0', { BOTSWITCHBOARD_FORCE_LOOPBACK: '1' })).toBe('127.0.0.1');
    expect(resolveListenHost('0.0.0.0', { BOTSWITCHBOARD_DESKTOP: '1' })).toBe('127.0.0.1');
    expect(resolvePublicUrl('http://0.0.0.0:3737', 3737, { BOTSWITCHBOARD_DESKTOP: '1' })).toBe('http://127.0.0.1:3737');
  });

  it('binds the socket to 127.0.0.1 even if the caller asked for 0.0.0.0', async () => {
    process.env.BOTSWITCHBOARD_FORCE_LOOPBACK = '1';
    const bound = await boot('0.0.0.0');
    expect(bound.address).toBe('127.0.0.1');
    const health = await fetch(`http://127.0.0.1:${bound.port}/health`);
    expect(health.ok).toBe(true);
  });

  it('still binds 0.0.0.0 when the desktop flags are unset', async () => {
    const bound = await boot('0.0.0.0');
    expect(bound.address).toBe('0.0.0.0');
  });
});

describe('private data directories', () => {
  it('creates 0700 directories and 0600 files, and skips symlinks', () => {
    const root = tempDir();
    const nested = join(root, 'nested');
    ensurePrivateDirectory(nested);
    expect(lstatSync(nested).mode & 0o777).toBe(0o700);
    chmodSync(nested, 0o755);
    const file = join(nested, 'botswitchboard.config.json');
    writeFileSync(file, '{"token":"bsb_secret"}\n', { mode: 0o644 });
    const outside = join(root, 'outside.txt');
    writeFileSync(outside, 'leave me\n', { mode: 0o644 });
    symlinkSync(outside, join(nested, 'linked'));
    protectDataDirectory(nested);
    expect(lstatSync(nested).mode & 0o777).toBe(0o700);
    expect(lstatSync(file).mode & 0o777).toBe(0o600);
    expect(lstatSync(outside).mode & 0o777).toBe(0o644);
    expect(lstatSync(join(nested, 'linked')).isSymbolicLink()).toBe(true);
  });

  it('writes settings without loosening the directory', () => {
    const root = tempDir();
    const file = join(root, 'settings.json');
    writePrivateJson(file, { language: 'zh-TW', openAtLogin: false });
    expect(lstatSync(root).mode & 0o777).toBe(0o700);
    expect(lstatSync(file).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readText(file))).toEqual({ language: 'zh-TW', openAtLogin: false });
  });

  it('refuses to chmod through a symlink directory', () => {
    const root = tempDir();
    const real = join(root, 'real');
    mkdirSync(real);
    const link = join(root, 'link');
    symlinkSync(real, link);
    expect(() => ensurePrivateDirectory(link)).toThrow(/not a real directory/);
    expect(() => protectDataDirectory(link)).toThrow(/not a real directory/);
  });

  it('matches the desktop copy of the permission helpers', () => {
    const root = tempDir();
    desktopDir(root);
    expect(lstatSync(root).mode & 0o777).toBe(0o700);
    chmodSync(root, 0o755);
    writeFileSync(join(root, 'botswitchboard.db'), 'x', { mode: 0o644 });
    desktopProtect(root);
    expect(lstatSync(root).mode & 0o777).toBe(0o700);
    expect(lstatSync(join(root, 'botswitchboard.db')).mode & 0o777).toBe(0o600);
  });

  it('leaves a missing file alone', () => {
    expect(() => ensurePrivateFile(join(tempDir(), 'missing'))).not.toThrow();
  });

  it('does not follow a symlink when writing private JSON', () => {
    const root = tempDir();
    const target = join(root, 'target.txt');
    writeFileSync(target, 'original\n', { mode: 0o644 });
    const link = join(root, 'settings.json');
    symlinkSync(target, link);
    expect(() => writePrivateJson(link, { language: 'zh-TW' })).toThrow(/symlink/);
    expect(readFileSync(target, 'utf8')).toBe('original\n');
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(lstatSync(target).mode & 0o777).toBe(0o644);
  });

  it('leaves an external database directory, its siblings, and its subdirectories untouched', () => {
    const root = tempDir();
    const app = join(root, 'Application Support', 'BotSwitchboard');
    const external = join(root, 'external-db');
    mkdirSync(app, { recursive: true });
    mkdirSync(join(external, 'nested'), { recursive: true });
    chmodSync(external, 0o755);
    chmodSync(join(external, 'nested'), 0o755);
    const configPath = join(app, 'botswitchboard.config.json');
    writeFileSync(configPath, '{}\n', { mode: 0o644 });
    writeFileSync(join(app, 'loose.txt'), 'tighten me\n', { mode: 0o644 });
    const databasePath = join(external, 'board.db');
    writeFileSync(databasePath, 'db', { mode: 0o644 });
    writeFileSync(`${databasePath}-wal`, 'wal', { mode: 0o644 });
    writeFileSync(`${databasePath}-shm`, 'shm', { mode: 0o644 });
    const neighbor = join(external, 'neighbor.txt');
    writeFileSync(neighbor, 'leave me\n', { mode: 0o644 });
    const leaf = join(external, 'nested', 'leaf.txt');
    writeFileSync(leaf, 'leave me too\n', { mode: 0o644 });
    const outside = join(root, 'outside.txt');
    writeFileSync(outside, 'outside\n', { mode: 0o644 });
    symlinkSync(neighbor, join(external, 'linked'));

    protectDesktopScope(configPath, databasePath);

    expect(lstatSync(app).mode & 0o777).toBe(0o700);
    expect(lstatSync(configPath).mode & 0o777).toBe(0o600);
    expect(lstatSync(join(app, 'loose.txt')).mode & 0o777).toBe(0o600);
    expect(lstatSync(databasePath).mode & 0o777).toBe(0o600);
    expect(lstatSync(`${databasePath}-wal`).mode & 0o777).toBe(0o600);
    expect(lstatSync(`${databasePath}-shm`).mode & 0o777).toBe(0o600);
    expect(lstatSync(external).mode & 0o777).toBe(0o755);
    expect(lstatSync(join(external, 'nested')).mode & 0o777).toBe(0o755);
    expect(lstatSync(neighbor).mode & 0o777).toBe(0o644);
    expect(lstatSync(leaf).mode & 0o777).toBe(0o644);
    expect(lstatSync(outside).mode & 0o777).toBe(0o644);
    expect(lstatSync(join(external, 'linked')).isSymbolicLink()).toBe(true);
    expect(readFileSync(neighbor, 'utf8')).toBe('leave me\n');
    expect(readFileSync(leaf, 'utf8')).toBe('leave me too\n');
  });
});

describe('navigation allow list', () => {
  const port = 3737;

  it('allows only the loopback dashboard origin', () => {
    expect(isDashboardUrl('http://127.0.0.1:3737/', port)).toBe(true);
    expect(isDashboardUrl('http://127.0.0.1:3737/mcp', port)).toBe(true);
    expect(classifyNavigation('http://127.0.0.1:3737/', { port })).toBe('allow');
    for (const blocked of [
      'http://127.0.0.1:3738/',
      'http://localhost:3737/',
      'http://0.0.0.0:3737/',
      'http://127.0.0.1.evil.test:3737/',
      'http://user:pass@127.0.0.1:3737/',
      'https://127.0.0.1:3737/',
      'http://[::1]:3737/',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html,hi',
      'not a url',
    ]) {
      expect(classifyNavigation(blocked, { port }), blocked).toBe('deny');
    }
  });

  it('denies new windows and opens only allow-listed https URLs externally', () => {
    expect(EXTERNAL_HTTPS_ALLOWLIST).toEqual([]);
    expect(classifyWindowOpen('https://github.com/jerry1022/botswitchboard', { port })).toEqual({ action: 'deny' });
    expect(classifyWindowOpen('http://127.0.0.1:3737/', { port })).toEqual({ action: 'deny' });
    const allowed = classifyWindowOpen('https://github.com/jerry1022/botswitchboard', {
      port,
      externalHttpsHosts: ['github.com'],
    });
    expect(allowed.action).toBe('deny');
    expect(allowed.openExternal).toMatch(/^https:\/\/github\.com\//);
    expect(
      classifyWindowOpen('https://github.com.evil.test/', { port, externalHttpsHosts: ['github.com'] }).openExternal,
    ).toBeUndefined();
    expect(
      classifyWindowOpen('https://user@github.com/', { port, externalHttpsHosts: ['github.com'] }).openExternal,
    ).toBeUndefined();
    expect(classifyWindowOpen('http://github.com/', { port, externalHttpsHosts: ['github.com'] }).openExternal).toBeUndefined();
  });
});

describe('desktop shell configuration', () => {
  it('locks the BrowserWindow preferences and the CSP', () => {
    const prefs = dashboardWebPreferences('/preload.cjs', 'zh-TW', true);
    expect(prefs.contextIsolation).toBe(true);
    expect(prefs.nodeIntegration).toBe(false);
    expect(prefs.sandbox).toBe(true);
    expect(prefs.webSecurity).toBe(true);
    expect(prefs.allowRunningInsecureContent).toBe(false);
    expect(prefs.nodeIntegrationInWorker).toBe(false);
    expect(prefs.webviewTag).toBe(false);
    expect(prefs.devTools).toBe(false);
    expect(prefs.additionalArguments).toEqual(['--botswitchboard-lang=zh-TW']);
    expect(dashboardWebPreferences('/preload.cjs', 'en', false).devTools).toBe(true);
    expect(DASHBOARD_CSP).toBe(CONTENT_SECURITY_POLICY);
    expect(DASHBOARD_CSP).toContain("script-src 'self'");
    expect(DASHBOARD_CSP).not.toContain('unsafe-inline');
    expect(DASHBOARD_CSP).not.toContain('unsafe-eval');
  });

  it('disables RunAsNode and enables asar integrity fuses', () => {
    const desktopPackage = JSON.parse(readFileSync(new URL('../desktop/package.json', import.meta.url), 'utf8')) as {
      build: { electronFuses: unknown; mac: { identity: unknown; notarize: unknown } };
    };
    expect(DESKTOP_ELECTRON_FUSES).toEqual(desktopPackage.build.electronFuses);
    expect(DESKTOP_ELECTRON_FUSES.runAsNode).toBe(false);
    expect(DESKTOP_ELECTRON_FUSES.enableNodeOptionsEnvironmentVariable).toBe(false);
    expect(DESKTOP_ELECTRON_FUSES.enableNodeCliInspectArguments).toBe(false);
    expect(DESKTOP_ELECTRON_FUSES.onlyLoadAppFromAsar).toBe(true);
    expect(DESKTOP_ELECTRON_FUSES.enableEmbeddedAsarIntegrityValidation).toBe(true);
    expect(DESKTOP_ELECTRON_FUSES.grantFileProtocolExtraPrivileges).toBe(false);
    expect(desktopPackage.build.mac.identity).toBeNull();
    expect(desktopPackage.build.mac.notarize).toBe(false);
  });

  it('forks the server on 127.0.0.1 and strips node override env', () => {
    const plan = serverForkPlan({
      serverEntry: '/app/cli.js',
      mode: 'start',
      configPath: '/data/botswitchboard.config.json',
      cwd: '/data',
      baseEnv: {
        PATH: '/usr/bin',
        HOST: '0.0.0.0',
        NODE_OPTIONS: '--inspect',
        ELECTRON_RUN_AS_NODE: '1',
        NODE_EXTRA_CA_CERTS: '/tmp/ca.pem',
      },
    });
    assertLoopbackPlan(plan);
    expect(plan.args).toEqual([
      'start',
      '--config',
      '/data/botswitchboard.config.json',
      '--host',
      '127.0.0.1',
      '--port',
      '3737',
    ]);
    expect(plan.env.HOST).toBe('127.0.0.1');
    expect(plan.env.BOTSWITCHBOARD_DESKTOP).toBe('1');
    expect(plan.env.BOTSWITCHBOARD_FORCE_LOOPBACK).toBe('1');
    expect(plan.env.NODE_OPTIONS).toBeUndefined();
    expect(plan.env.ELECTRON_RUN_AS_NODE).toBeUndefined();
    expect(plan.env.NODE_EXTRA_CA_CERTS).toBeUndefined();
    expect(plan.env.PATH).toBe('/usr/bin');
    const demo = serverForkPlan({
      serverEntry: '/app/cli.js',
      mode: 'demo',
      configPath: '/data/botswitchboard.config.json',
      cwd: '/data',
      baseEnv: {},
    });
    expect(demo.args.slice(0, 3)).toEqual(['demo', '--host', '127.0.0.1']);
    expect(buildChildEnv({ NODE_OPTIONS: '--require /tmp/x.js' }).NODE_OPTIONS).toBeUndefined();
  });

  it('parses a ready line only when the host is 127.0.0.1', () => {
    expect(parseServerLine('BOTSWITCHBOARD_READY {"v":1,"host":"127.0.0.1","port":3737,"demo":false}')).toEqual({
      type: 'ready',
      host: '127.0.0.1',
      port: 3737,
      demo: false,
    });
    expect(parseServerLine('BOTSWITCHBOARD_READY {"host":"0.0.0.0","port":3737,"demo":false}').type).toBe('insecure-bind');
    expect(parseServerLine('Port 3737 is already in use. Pass --port to choose another.')).toEqual({
      type: 'port-in-use',
      port: 3737,
    });
    expect(parseServerLine('Bearer bsb_secret').type).toBe('ignore');
  });

  it('stores macOS data under Application Support/BotSwitchboard', () => {
    expect(userDataPath('darwin', '/Users/ada')).toBe(`/Users/ada/Library/Application Support/${APP_NAME}`);
    const resources = '/Applications/BotSwitchboard.app/Contents/Resources';
    expect(
      resolveServerEntry({
        packaged: true,
        resourcesPath: resources,
        devRoot: '/src',
        exists: (path) => path === `${resources}/server/dist/cli.js`,
      }),
    ).toBe(`${resources}/server/dist/cli.js`);
    expect(
      resolveServerEntry({
        packaged: false,
        resourcesPath: resources,
        devRoot: '/src',
        exists: () => true,
      }),
    ).toBe('/src/dist/cli.js');
  });

  it('follows Traditional Chinese locales and keeps login off by default', () => {
    expect(languageFromLocale('zh-TW')).toBe('zh-TW');
    expect(languageFromLocale('zh-Hant-HK')).toBe('zh-TW');
    expect(languageFromLocale('zh_CN')).toBe('zh-TW');
    expect(languageFromLocale('en-US')).toBe('en');
    expect(languageFromLocale('ja-JP')).toBe('en');
    expect(parseSettings('nope', 'en-US')).toEqual({ language: 'en', openAtLogin: false });
    expect(parseSettings('{"language":"zh-TW","openAtLogin":"yes"}', 'en-US')).toEqual({
      language: 'zh-TW',
      openAtLogin: false,
    });
  });

  it('reads bot names for the menu and keeps demo tokens aligned with the server', () => {
    expect(credentialsFromConfig({ bots: [{ id: 'grok-bot', name: 'Grok Bot', token: 'bsb_secret' }] })).toEqual([
      { id: 'grok-bot', name: 'Grok Bot', token: 'bsb_secret' },
    ]);
    expect(credentialsFromConfig({ bots: [{ id: 'x' }] })).toEqual([]);
    expect(credentialLabels([{ id: 'a', name: 'Same' }, { id: 'b', name: 'Same' }])).toEqual([
      { id: 'a', label: 'Same (a)' },
      { id: 'b', label: 'Same (b)' },
    ]);
    expect(DEMO_BOT_CREDENTIALS.map((bot) => [bot.id, bot.token])).toEqual(Object.entries(DEMO_TOKENS));
  });

  it('redacts config tokens that are not behind a Bearer prefix', () => {
    const raw = '{"adminToken":"bsb_admin","token":"bsb_bot","wakeSecret":"secret"} Bearer bsb_header';
    const cleaned = redactSecrets(raw);
    expect(cleaned).not.toContain('bsb_admin');
    expect(cleaned).not.toContain('bsb_bot');
    expect(cleaned).not.toContain('bsb_header');
    expect(cleaned).not.toContain('"secret"');
    expect(cleaned).toContain('[redacted]');
  });
});

function readText(file: string): string {
  return readFileSync(file, 'utf8');
}

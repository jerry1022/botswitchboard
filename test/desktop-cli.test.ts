import { spawn, type ChildProcess } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createConnection } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { buildInitialConfig, writeConfig, type FileConfig } from '../src/config.js';
import { parseServerLine } from '../desktop/src/protocol.js';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');

function expectPosixMode(path: string, mode: number): void {
  if (process.platform === 'win32') return;
  expect(lstatSync(path).mode & 0o777).toBe(mode);
}
const children: ChildProcess[] = [];
const dirs: string[] = [];

afterEach(() => {
  for (const child of children) {
    if (!child.killed) child.kill(process.platform === 'win32' ? undefined : 'SIGKILL');
  }
  children.length = 0;
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'botswitchboard-cli-'));
  dirs.push(dir);
  return dir;
}

function run(args: string[], env: NodeJS.ProcessEnv): ChildProcess & { output: { stdout: string; stderr: string } } {
  const child = spawn(process.execPath, ['--import', 'tsx', join(repo, 'src/cli.ts'), ...args], {
    cwd: repo,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  }) as ChildProcess & { output: { stdout: string; stderr: string } };
  child.output = { stdout: '', stderr: '' };
  child.stdout?.setEncoding('utf8');
  child.stderr?.setEncoding('utf8');
  child.stdout?.on('data', (chunk: string) => {
    child.output.stdout += chunk;
  });
  child.stderr?.on('data', (chunk: string) => {
    child.output.stderr += chunk;
  });
  children.push(child);
  return child;
}

function waitForExit(child: ChildProcess, timeoutMs = 25000): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('cli timed out')), timeoutMs);
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
}

async function waitForReady(child: ReturnType<typeof run>): Promise<{ port: number; demo: boolean }> {
  const started = Date.now();
  while (Date.now() - started < 8000) {
    for (const line of child.output.stdout.split('\n')) {
      const parsed = parseServerLine(line);
      if (parsed.type === 'ready') return parsed;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`ready line missing\n${child.output.stdout}\n${child.output.stderr}`);
}

function assertNoSecrets(output: string, file: FileConfig): void {
  expect(output).not.toContain(file.adminToken ?? '');
  for (const bot of file.bots) {
    expect(output).not.toContain(bot.token);
    if (bot.wakeSecret) expect(output).not.toContain(bot.wakeSecret);
  }
}

function lanAddress(): string | null {
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) return entry.address;
    }
  }
  return null;
}

describe('desktop-managed CLI', () => {
  it('writes an initial config without printing tokens', { timeout: 30000 }, async () => {
    const dir = tempDir();
    const configPath = join(dir, 'botswitchboard.config.json');
    const child = run(['init', '--config', configPath], { BOTSWITCHBOARD_DESKTOP: '1' });
    expect(await waitForExit(child)).toBe(0);
    const file = JSON.parse(readFileSync(configPath, 'utf8')) as FileConfig;
    assertNoSecrets(`${child.output.stdout}\n${child.output.stderr}`, file);
    expect(child.output.stdout).toContain('mode 0600');
    expectPosixMode(dir, 0o700);
    expectPosixMode(configPath, 0o600);
  });

  it('adds hermes, openclaw, orca, and gemini bots and rejects an unknown vendor', { timeout: 60000 }, async () => {
    const dir = tempDir();
    const configPath = join(dir, 'botswitchboard.config.json');
    writeConfig(configPath, buildInitialConfig());
    for (const vendor of ['hermes', 'openclaw', 'orca', 'gemini'] as const) {
      const child = run(
        ['add-bot', '--config', configPath, '--id', `${vendor}-bot`, '--name', vendor, '--vendor', vendor, '--wake-mode', 'poll'],
        {},
      );
      expect(await waitForExit(child)).toBe(0);
      const file = JSON.parse(readFileSync(configPath, 'utf8')) as FileConfig;
      const bot = file.bots.find((item) => item.id === `${vendor}-bot`);
      expect(bot?.vendor).toBe(vendor);
      expect(child.output.stdout).toContain(bot?.token);
    }
    const rejected = run(
      ['add-bot', '--config', configPath, '--id', 'nope', '--name', 'Nope', '--vendor', 'slack'],
      {},
    );
    expect(await waitForExit(rejected)).toBe(1);
    expect(rejected.output.stderr).toContain('orca');
    expect(rejected.output.stderr).toContain('openclaw');
    expect(rejected.output.stderr).toContain('hermes');
    expect(rejected.output.stderr).toContain('gemini');
  });

  it('still prints a new token once for a normal init', { timeout: 30000 }, async () => {
    const dir = tempDir();
    const configPath = join(dir, 'botswitchboard.config.json');
    const child = run(['init', '--config', configPath], {});
    expect(await waitForExit(child)).toBe(0);
    const file = JSON.parse(readFileSync(configPath, 'utf8')) as FileConfig;
    expect(child.output.stdout).toContain(file.adminToken);
    expect(child.output.stdout).toContain(file.bots[0]?.token);
  });

  it('binds 127.0.0.1 when the config asks for 0.0.0.0 and shuts down on SIGTERM', { timeout: 30000 }, async () => {
    const dir = tempDir();
    const configPath = join(dir, 'botswitchboard.config.json');
    const file = buildInitialConfig();
    file.host = '0.0.0.0';
    file.publicUrl = 'http://0.0.0.0:3737';
    file.port = 0;
    writeConfig(configPath, file);
    const child = run(['start', '--config', configPath, '--port', '0'], {
      BOTSWITCHBOARD_DESKTOP: '1',
      BOTSWITCHBOARD_FORCE_LOOPBACK: '1',
      HOST: '0.0.0.0',
    });
    const ready = await waitForReady(child);
    expect(ready.host).toBe('127.0.0.1');
    assertNoSecrets(`${child.output.stdout}\n${child.output.stderr}`, file);
    const health = await fetch(`http://127.0.0.1:${ready.port}/health`);
    expect(health.ok).toBe(true);
    const lan = lanAddress();
    if (lan) {
      const refused = await new Promise<boolean>((resolve) => {
        const socket = createConnection({ host: lan, port: ready.port });
        const timer = setTimeout(() => {
          socket.destroy();
          resolve(true);
        }, 400);
        socket.once('connect', () => {
          clearTimeout(timer);
          socket.end();
          resolve(false);
        });
        socket.once('error', () => {
          clearTimeout(timer);
          resolve(true);
        });
      });
      expect(refused).toBe(true);
    }
    expectPosixMode(join(dir, 'botswitchboard.db'), 0o600);
    if (process.platform === 'win32') child.kill();
    else child.kill('SIGTERM');
    const exitCode = await waitForExit(child);
    if (process.platform !== 'win32') expect(exitCode).toBe(0);
    else expect(exitCode === 0 || exitCode === 1 || exitCode === null).toBe(true);
  });

  it('exits with a port conflict and no ready line', { timeout: 30000 }, async () => {
    const dir = tempDir();
    const configPath = join(dir, 'botswitchboard.config.json');
    writeConfig(configPath, buildInitialConfig());
    const holder = spawn(process.execPath, ['-e', 'require("node:net").createServer().listen(0, "127.0.0.1", function(){process.stdout.write(String(this.address().port))})'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    children.push(holder);
    const port = await new Promise<number>((resolve, reject) => {
      holder.stdout?.once('data', (chunk) => resolve(Number(String(chunk))));
      holder.once('exit', () => reject(new Error('holder exited')));
    });
    const child = run(['start', '--config', configPath, '--port', String(port), '--host', '127.0.0.1'], {
      BOTSWITCHBOARD_DESKTOP: '1',
    });
    expect(await waitForExit(child)).toBe(1);
    expect(child.output.stderr).toContain(`Port ${port} is already in use`);
    expect(child.output.stdout).not.toContain('BOTSWITCHBOARD_READY');
  });
});

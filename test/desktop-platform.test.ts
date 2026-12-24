import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ensurePrivateDirectory, writePrivateJson } from '../desktop/src/files.js';
import { APP_NAME, userDataPath } from '../desktop/src/paths.js';
import { killProcessHard } from '../desktop/src/process-kill.js';
import { trayIconSpec } from '../desktop/src/tray-icon.js';

const dirs: string[] = [];

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('cross-platform desktop paths and tray', () => {
  it('stores data in the platform user directory', () => {
    expect(userDataPath('darwin', join('Users', 'ada'))).toBe(join('Users', 'ada', 'Library', 'Application Support', APP_NAME));
    expect(userDataPath('win32', join('Users', 'ada'))).toBe(join('Users', 'ada', 'AppData', 'Roaming', APP_NAME));
    expect(userDataPath('linux', join('home', 'ada'))).toBe(join('home', 'ada', '.config', APP_NAME));
  });

  it('uses a template tray icon on macOS and a colored PNG elsewhere', () => {
    expect(trayIconSpec('darwin')).toEqual({ file: 'trayTemplate.png', template: true });
    expect(trayIconSpec('win32')).toEqual({ file: 'tray.png', template: false });
    expect(trayIconSpec('linux')).toEqual({ file: 'tray.png', template: false });
    expect(existsSync(new URL('../desktop/assets/trayTemplate.png', import.meta.url))).toBe(true);
    expect(existsSync(new URL('../desktop/assets/tray.png', import.meta.url))).toBe(true);
    expect(existsSync(new URL('../desktop/build/icon.png', import.meta.url))).toBe(true);
  });

  it('force-kills with SIGKILL on POSIX and without a signal on Windows', () => {
    const source = readFileSync(new URL('../desktop/src/process-kill.ts', import.meta.url), 'utf8');
    expect(source).toContain("platform === 'win32'");
    expect(source).toContain("process.kill(pid, 'SIGKILL')");
    expect(killProcessHard).toBeTypeOf('function');
  });

  it('creates the data directory and writes settings on this platform', () => {
    const root = mkdtempSync(join(tmpdir(), 'botswitchboard-platform-'));
    dirs.push(root);
    const nested = join(root, 'BotSwitchboard');
    ensurePrivateDirectory(nested);
    writePrivateJson(join(nested, 'settings.json'), { language: 'en', openAtLogin: false });
    expect(existsSync(join(nested, 'settings.json'))).toBe(true);
  });

  it('keeps stage-server and sqlite-check portable', () => {
    const stage = readFileSync(new URL('../desktop/scripts/stage-server.mjs', import.meta.url), 'utf8');
    const sqlite = readFileSync(new URL('../desktop/scripts/sqlite-check.mjs', import.meta.url), 'utf8');
    expect(stage).toContain("process.platform === 'win32' ? 'npm.cmd' : 'npm'");
    expect(stage).toContain("shell: process.platform === 'win32'");
    expect(sqlite).toContain("process.platform === 'linux'");
    expect(sqlite).toContain('no-sandbox');
    expect(sqlite).toContain("child.stdout?.once('end'");
    expect(sqlite).toContain("child.stderr?.once('end'");
    expect(sqlite).toContain('sqlite-check-child-exit code=');
  });
});

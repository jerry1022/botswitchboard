import { chmodSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const renameControl = { fail: false };

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    renameSync: ((from, to) => {
      if (renameControl.fail) throw new Error('rename failed');
      return actual.renameSync(from, to);
    }) as typeof actual.renameSync,
  };
});

const { buildInitialConfig, loadConfig, writeConfig } = await import('../src/config.js');
const { writePrivateFile, writePrivateJson } = await import('../src/permissions.js');

const dirs: string[] = [];

afterEach(() => {
  renameControl.fail = false;
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'botswitchboard-atomic-'));
  dirs.push(dir);
  return dir;
}

function leftovers(dir: string): string[] {
  return readdirSync(dir).filter((name) => name.endsWith('.tmp'));
}

describe('atomic private writes', () => {
  it('writes config content intact at mode 0600 and leaves no temp file', () => {
    const dir = tempDir();
    const path = join(dir, 'botswitchboard.config.json');
    const file = buildInitialConfig();
    writeConfig(path, file);
    expect(readFileSync(path, 'utf8')).toBe(`${JSON.stringify(file, null, 2)}\n`);
    expect(loadConfig(path).file.bots).toHaveLength(file.bots.length);
    expect(leftovers(dir)).toEqual([]);
    if (process.platform !== 'win32') {
      expect(lstatSync(path).mode & 0o777).toBe(0o600);
    }
  });

  it('replaces an existing 0644 file with a 0600 file and keeps the new content', () => {
    const dir = tempDir();
    const path = join(dir, 'botswitchboard.config.json');
    writeFileSync(path, '{"old":true}\n', { mode: 0o644 });
    chmodSync(path, 0o644);
    writePrivateFile(path, '{"token":"kept-secret"}\n');
    expect(readFileSync(path, 'utf8')).toBe('{"token":"kept-secret"}\n');
    expect(leftovers(dir)).toEqual([]);
    if (process.platform !== 'win32') {
      expect(lstatSync(path).mode & 0o777).toBe(0o600);
    }
  });

  it('cleans up the temp file when rename fails and leaves the original content', async () => {
    const dir = tempDir();
    const path = join(dir, 'settings.json');
    writePrivateJson(path, { language: 'en', openAtLogin: false });
    renameControl.fail = true;
    expect(() => writePrivateJson(path, { language: 'zh-TW', openAtLogin: true })).toThrow(/rename failed/);
    renameControl.fail = false;
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ language: 'en', openAtLogin: false });
    expect(leftovers(dir)).toEqual([]);
    if (process.platform !== 'win32') {
      expect(lstatSync(path).mode & 0o777).toBe(0o600);
    }
  });

  it('does not follow a symlink and does not leave a temp file behind', () => {
    const dir = tempDir();
    const target = join(dir, 'target.txt');
    writeFileSync(target, 'original\n', { mode: 0o644 });
    const link = join(dir, 'botswitchboard.config.json');
    symlinkSync(target, link);
    expect(() => writePrivateFile(link, 'replaced\n')).toThrow(/symlink/);
    expect(readFileSync(target, 'utf8')).toBe('original\n');
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(leftovers(dir)).toEqual([]);
  });
});

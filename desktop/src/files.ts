import { chmodSync, closeSync, constants, lstatSync, mkdirSync, openSync, readdirSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';

function assertRealDirectory(dir: string): void {
  const info = lstatSync(dir);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error('Refusing to change permissions on a path that is not a real directory');
  }
}

export function ensurePrivateDirectory(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  assertRealDirectory(dir);
  chmodSync(dir, 0o700);
}

export function ensurePrivateFile(file: string): void {
  let info;
  try {
    info = lstatSync(file);
  } catch {
    return;
  }
  if (info.isSymbolicLink() || !info.isFile()) return;
  chmodSync(file, 0o600);
}

export function protectDataDirectory(dir: string): void {
  assertRealDirectory(dir);
  chmodSync(dir, 0o700);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      protectDataDirectory(path);
      continue;
    }
    if (entry.isFile()) chmodSync(path, 0o600);
  }
}

function isErrno(error: unknown, code: string): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error as { code?: string }).code === code);
}

function writePrivateFile(file: string, contents: string): void {
  try {
    const info = lstatSync(file);
    if (info.isSymbolicLink() || !info.isFile()) {
      throw new Error('Refusing to write through a symlink');
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'Refusing to write through a symlink') throw error;
    if (!isErrno(error, 'ENOENT')) throw error;
  }
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW;
  let fd: number;
  try {
    fd = openSync(file, flags, 0o600);
  } catch (error) {
    if (isErrno(error, 'ELOOP') || isErrno(error, 'EEXIST')) {
      throw new Error('Refusing to write through a symlink');
    }
    throw error;
  }
  try {
    writeSync(fd, contents);
  } finally {
    closeSync(fd);
  }
  ensurePrivateFile(file);
}

export function writePrivateJson(file: string, value: unknown): void {
  ensurePrivateDirectory(dirname(file));
  writePrivateFile(file, `${JSON.stringify(value, null, 2)}\n`);
}

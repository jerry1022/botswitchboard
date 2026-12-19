import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  constants,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

function assertRealDirectory(dir: string): void {
  const info = lstatSync(dir);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error('Refusing to change permissions on a path that is not a real directory');
  }
}

/** POSIX mode bits. Windows chmod is a no-op for these modes and must not throw. */
function chmodPrivate(path: string, mode: number): void {
  try {
    chmodSync(path, mode);
  } catch (error) {
    if (process.platform === 'win32') return;
    throw error;
  }
}

function openFlags(): number {
  const noFollow = typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;
  return constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | noFollow;
}

export function ensurePrivateDirectory(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  assertRealDirectory(dir);
  chmodPrivate(dir, 0o700);
}

export function ensurePrivateFile(file: string): void {
  let info;
  try {
    info = lstatSync(file);
  } catch {
    return;
  }
  if (info.isSymbolicLink() || !info.isFile()) return;
  chmodPrivate(file, 0o600);
}

export function protectDataDirectory(dir: string): void {
  assertRealDirectory(dir);
  chmodPrivate(dir, 0o700);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      protectDataDirectory(path);
      continue;
    }
    if (entry.isFile()) chmodPrivate(path, 0o600);
  }
}

function isErrno(error: unknown, code: string): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error as { code?: string }).code === code);
}

function assertWritableTarget(file: string): void {
  try {
    const info = lstatSync(file);
    if (info.isSymbolicLink() || !info.isFile()) {
      throw new Error('Refusing to write through a symlink');
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'Refusing to write through a symlink') throw error;
    if (!isErrno(error, 'ENOENT')) throw error;
  }
}

function writeAll(fd: number, contents: string): void {
  const buffer = Buffer.from(contents, 'utf8');
  let offset = 0;
  while (offset < buffer.length) {
    const written = writeSync(fd, buffer, offset, buffer.length - offset);
    if (written <= 0) throw new Error('Failed to write private file');
    offset += written;
  }
}

function fsyncDirectory(dir: string): void {
  let fd: number | undefined;
  try {
    fd = openSync(dir, constants.O_RDONLY);
    fsyncSync(fd);
  } catch {
    // Directory fsync is not available on every platform.
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function writePrivateFile(file: string, contents: string): void {
  const absolute = resolve(file);
  assertWritableTarget(absolute);
  const dir = dirname(absolute);
  const tempPath = join(dir, `.${basename(absolute)}.${randomBytes(8).toString('hex')}.tmp`);
  const flags = openFlags();
  let fd: number | undefined;
  let renamed = false;
  try {
    fd = openSync(tempPath, flags, 0o600);
    writeAll(fd, contents);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    chmodPrivate(tempPath, 0o600);
    assertWritableTarget(absolute);
    renameSync(tempPath, absolute);
    renamed = true;
    ensurePrivateFile(absolute);
    fsyncDirectory(dir);
  } catch (error) {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // The descriptor may already be closed.
      }
    }
    if (!renamed) {
      try {
        unlinkSync(tempPath);
      } catch {
        // Best-effort cleanup; the original error is the one to surface.
      }
    }
    if (isErrno(error, 'ELOOP') || isErrno(error, 'EEXIST')) {
      throw new Error('Refusing to write through a symlink');
    }
    throw error;
  }
}

export function writePrivateJson(file: string, value: unknown): void {
  ensurePrivateDirectory(dirname(file));
  writePrivateFile(file, `${JSON.stringify(value, null, 2)}\n`);
}

import { chmodSync, closeSync, constants, lstatSync, mkdirSync, openSync, readdirSync, writeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

function assertRealDirectory(dir: string): void {
  const info = lstatSync(dir);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error('Refusing to change permissions on a path that is not a real directory');
  }
}

/** Create a directory and force mode 0700. Does not follow a symlink at the leaf. */
export function ensurePrivateDirectory(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  assertRealDirectory(dir);
  chmodSync(dir, 0o700);
}

/** Force mode 0600 on a regular file. Missing files and symlinks are left alone. */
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

/**
 * Tighten an existing data directory to 0700 and every regular file inside it to 0600.
 * Symlinks are skipped so a link cannot point chmod at a file outside the directory.
 */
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

/**
 * Write a regular file at mode 0600. Refuses to follow a pre-existing symlink
 * (lstat plus O_NOFOLLOW) and refuses to replace a directory.
 */
export function writePrivateFile(file: string, contents: string): void {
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

/**
 * Desktop permission scope.
 * Recursively tighten only the application data directory (dirname of the
 * config). A database in that same directory is covered by the recursion.
 * A database outside it gets mode 0600 on the database file and its `-wal`
 * and `-shm` sidecars only. The external parent is not created, chmodded, or walked.
 */
export function protectDesktopScope(configPath: string | null, databasePath: string | null): void {
  if (configPath) {
    const configDir = dirname(resolve(configPath));
    ensurePrivateDirectory(configDir);
    ensurePrivateFile(resolve(configPath));
    protectDataDirectory(configDir);
  }
  if (!databasePath || databasePath === ':memory:') return;
  const resolvedDb = resolve(databasePath);
  ensurePrivateFile(resolvedDb);
  ensurePrivateFile(`${resolvedDb}-wal`);
  ensurePrivateFile(`${resolvedDb}-shm`);
}

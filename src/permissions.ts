import { chmodSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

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

export function writePrivateJson(file: string, value: unknown): void {
  ensurePrivateDirectory(dirname(file));
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: 'w' });
  ensurePrivateFile(file);
}

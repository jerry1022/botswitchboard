import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.-]+)?$/;

/** Accept `1.2.3` or a single leading `v` (`v1.2.3`). */
export function normalizeReleaseVersion(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const version = trimmed.startsWith('v') ? trimmed.slice(1) : trimmed;
  if (!VERSION_PATTERN.test(version)) return null;
  return version;
}

export function requestedReleaseVersion(argv = process.argv, env = process.env) {
  const arg = argv[2];
  if (typeof arg === 'string' && arg.trim()) return arg;
  return env.GITHUB_REF_NAME ?? '';
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return pathToFileURL(resolve(entry)).href === import.meta.url;
}

if (isDirectRun()) {
  const version = normalizeReleaseVersion(requestedReleaseVersion());
  if (!version) {
    console.error('Version must look like 1.2.3');
    process.exit(1);
  }

  const desktopDir = dirname(dirname(fileURLToPath(import.meta.url)));
  const file = join(desktopDir, 'package.json');
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  pkg.version = version;
  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
}

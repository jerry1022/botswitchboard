import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const desktopDir = dirname(dirname(fileURLToPath(import.meta.url)));
const repoRoot = dirname(desktopDir);
const vendor = join(desktopDir, 'vendor', 'server');
const entry = join(repoRoot, 'dist', 'cli.js');
const dashboard = join(repoRoot, 'public', 'index.html');

if (!existsSync(entry) || !existsSync(dashboard)) {
  console.error('Build the server first: npm run build');
  process.exit(1);
}

rmSync(vendor, { recursive: true, force: true });
mkdirSync(vendor, { recursive: true });
cpSync(join(repoRoot, 'package.json'), join(vendor, 'package.json'));
cpSync(join(repoRoot, 'package-lock.json'), join(vendor, 'package-lock.json'));
cpSync(join(repoRoot, 'dist'), join(vendor, 'dist'), { recursive: true });
cpSync(join(repoRoot, 'public'), join(vendor, 'public'), { recursive: true });

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const install = spawnSync(npmCmd, ['ci', '--omit=dev'], {
  cwd: vendor,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: process.env,
});
if (install.error) {
  console.error(install.error.message);
  process.exit(1);
}
if (install.status !== 0) process.exit(install.status ?? 1);

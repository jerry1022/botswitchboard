import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.cwd();
const suffixes = process.argv.slice(2);
if (suffixes.length === 0) {
  console.error('Usage: node scripts/sha256sums.mjs .dmg [.exe ...]');
  process.exit(1);
}

const files = readdirSync(dir)
  .filter((name) => name.startsWith('BotSwitchboard-') && suffixes.some((suffix) => name.endsWith(suffix)))
  .sort();

if (files.length === 0) {
  console.error(`No BotSwitchboard artifacts matching ${suffixes.join(', ')} in ${dir}`);
  process.exit(1);
}

const lines = files.map((name) => {
  const hash = createHash('sha256').update(readFileSync(join(dir, name))).digest('hex');
  return `${hash}  ${name}`;
});
writeFileSync(join(dir, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`);
process.stdout.write(`${lines.join('\n')}\n`);

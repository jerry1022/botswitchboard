import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const site = resolve(root, 'site');
const buildDir = resolve(site, '.build');
const dist = resolve(site, 'dist');
const tsc = resolve(root, 'node_modules/typescript/bin/tsc');

rmSync(buildDir, { recursive: true, force: true });
rmSync(dist, { recursive: true, force: true });
mkdirSync(buildDir, { recursive: true });
mkdirSync(dist, { recursive: true });

const compiled = spawnSync(process.execPath, [tsc, '-p', resolve(site, 'tsconfig.circuit.json')], {
  cwd: root,
  encoding: 'utf8',
});
if (compiled.status !== 0) {
  process.stderr.write(compiled.stdout || '');
  process.stderr.write(compiled.stderr || '');
  process.exit(compiled.status ?? 1);
}

const circuitJs = readFileSync(resolve(buildDir, 'circuit.js'), 'utf8');
if (/\bfrom\s+['"]node:/.test(circuitJs) || /\brequire\s*\(/.test(circuitJs) || /from\s+['"]\.\//.test(circuitJs)) {
  throw new Error('browser circuit module still has imports');
}

const browserCircuit = circuitJs
  .replace(/^export /gm, '')
  .replace(/^"use strict";\n/, '');

const bundle = [
  '/* BotSwitchboard browser demo. Circuit breaker is compiled from src/circuit.ts. */',
  browserCircuit.trim(),
  readFileSync(resolve(site, 'i18n.js'), 'utf8').trim(),
  readFileSync(resolve(site, 'office.js'), 'utf8').trim(),
  readFileSync(resolve(root, 'public/office3d-math.js'), 'utf8').trim(),
  readFileSync(resolve(root, 'public/office3d.js'), 'utf8').trim(),
  readFileSync(resolve(site, 'app.js'), 'utf8').trim(),
  '',
].join('\n\n');

if (/\binnerHTML\b|\beval\s*\(|\bnew Function\b/.test(bundle)) {
  throw new Error('site bundle contains a banned API');
}

writeFileSync(resolve(dist, 'demo.js'), bundle);
for (const file of ['global.html', 'global.css', 'global.js', 'global-model.js', 'index.html', 'styles.css', 'favicon.svg']) {
  cpSync(resolve(site, file), resolve(dist, file));
}

// Deploy only the simulated variant. No workspace credentials or API connections.
const publicDir = resolve(root,'public');
const matchPage = readFileSync(resolve(publicDir,'match.html'),'utf8')
  .replace('data-mode="local"','data-mode="demo"')
  .replace(/<!-- local-only -->[\s\S]*?<!-- end-local -->/g,'')
  .replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">`);
writeFileSync(resolve(dist,'match.html'), matchPage);
for (const file of ['match.css','match.js','match-copy.js','selfie.js','match-stage.js']) {
  cpSync(resolve(publicDir,file),resolve(dist,file));
}
for (const file of ['three.module.min.js','three.core.min.js']) {
  cpSync(resolve(root,'node_modules/three/build',file),resolve(dist,file));
}
cpSync(resolve(root,'node_modules/three/LICENSE'),resolve(dist,'three-license.txt'));

process.stdout.write(`built ${resolve(dist, 'index.html')}\n`);

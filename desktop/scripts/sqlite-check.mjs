import { app, utilityProcess } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const childPath = join(dirname(fileURLToPath(import.meta.url)), 'sqlite-child.mjs');

app.disableHardwareAcceleration();
const timer = setTimeout(() => {
  process.stderr.write('sqlite check timed out\n');
  app.exit(1);
}, 30_000);
timer.unref?.();

app.whenReady().then(() => {
  const child = utilityProcess.fork(childPath, [], { stdio: 'pipe', serviceName: 'sqlite-check' });
  let out = '';
  let err = '';
  child.stdout?.on('data', (chunk) => {
    out += String(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    err += String(chunk);
  });
  child.once('exit', (code) => {
    if (code === 0 && out.includes('sqlite-ok')) {
      app.exit(0);
      return;
    }
    process.stderr.write(err);
    process.stderr.write(out);
    app.exit(code || 1);
  });
});

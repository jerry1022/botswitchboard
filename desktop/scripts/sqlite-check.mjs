import { app, utilityProcess } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// macOS CI otherwise blocks startup on a keychain prompt, and app.exit()
// before the ready event does not always become the process status.
app.commandLine.appendSwitch('use-mock-keychain');
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-software-rasterizer');
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-dev-shm-usage');
}

const childPath = join(dirname(fileURLToPath(import.meta.url)), 'sqlite-child.mjs');

let finished = false;
let timer;

function finish(code) {
  if (finished) return;
  finished = true;
  clearTimeout(timer);
  process.exit(code);
}

process.stdout.write('sqlite-check-start\n');

timer = setTimeout(() => {
  process.stderr.write('sqlite check timed out before the utility process finished\n');
  finish(1);
}, 60_000);

app.once('ready', () => {
  process.stdout.write('sqlite-check-ready\n');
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
      process.stdout.write('sqlite-ok\n');
      finish(0);
      return;
    }
    process.stderr.write(err);
    process.stderr.write(out);
    finish(typeof code === 'number' && code !== 0 ? code : 1);
  });
});

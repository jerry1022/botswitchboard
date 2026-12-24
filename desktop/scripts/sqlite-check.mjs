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
const STREAM_DRAIN_MS = 1000;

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
  let exitCode = null;
  let stdoutDone = !child.stdout;
  let stderrDone = !child.stderr;
  let drainTimer;
  let evaluated = false;

  function markDone(which) {
    if (which === 'stdout') stdoutDone = true;
    else stderrDone = true;
    evaluate();
  }

  function evaluate() {
    if (evaluated || exitCode === null || !stdoutDone || !stderrDone) return;
    evaluated = true;
    clearTimeout(drainTimer);
    const code = exitCode;
    if (code === 0 && out.includes('sqlite-ok')) {
      process.stdout.write('sqlite-ok\n');
      finish(0);
      return;
    }
    process.stderr.write(`sqlite-check-child-exit code=${code}\n`);
    process.stderr.write(err);
    process.stderr.write(out);
    finish(typeof code === 'number' && code !== 0 ? code : 1);
  }

  child.stdout?.on('data', (chunk) => {
    out += String(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    err += String(chunk);
  });
  child.stdout?.once('end', () => markDone('stdout'));
  child.stderr?.once('end', () => markDone('stderr'));
  child.stdout?.once('close', () => markDone('stdout'));
  child.stderr?.once('close', () => markDone('stderr'));
  child.once('exit', (code) => {
    exitCode = typeof code === 'number' ? code : 1;
    drainTimer = setTimeout(() => {
      stdoutDone = true;
      stderrDone = true;
      evaluate();
    }, STREAM_DRAIN_MS);
    evaluate();
  });
});

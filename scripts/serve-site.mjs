import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../site/dist', import.meta.url));
const port = Number(process.env.PORT ?? 4173);
const host = '127.0.0.1';

const FILES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/styles.css': 'styles.css',
  '/demo.js': 'demo.js',
  '/favicon.svg': 'favicon.svg',
};

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

if (!existsSync(join(dist, 'index.html'))) {
  process.stderr.write('site/dist is missing. Run npm run site:build first.\n');
  process.exit(1);
}

function allowedFile(urlPath) {
  const path = String(urlPath || '/').split('?')[0];
  const name = FILES[path];
  if (!name) return null;
  return join(dist, name);
}

const server = createServer((req, res) => {
  const file = allowedFile(req.url);
  if (!file || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Not found');
    return;
  }
  res.writeHead(200, {
    'Content-Type': TYPES[extname(file)] || 'application/octet-stream',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
  createReadStream(file).pipe(res);
});

server.listen(port, host, () => {
  process.stdout.write(`browser demo: http://${host}:${port}/\n`);
});

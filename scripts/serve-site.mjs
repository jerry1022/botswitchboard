import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

const INDEX_HTML = fileURLToPath(new URL('../site/dist/index.html', import.meta.url));
const STYLES_CSS = fileURLToPath(new URL('../site/dist/styles.css', import.meta.url));
const DEMO_JS = fileURLToPath(new URL('../site/dist/demo.js', import.meta.url));
const FAVICON_SVG = fileURLToPath(new URL('../site/dist/favicon.svg', import.meta.url));

const port = Number(process.env.PORT ?? 4173);
const host = '127.0.0.1';

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function knownFile(pathname) {
  if (pathname === '/' || pathname === '/index.html') {
    return { file: INDEX_HTML, type: 'text/html; charset=utf-8' };
  }
  if (pathname === '/styles.css') {
    return { file: STYLES_CSS, type: 'text/css; charset=utf-8' };
  }
  if (pathname === '/demo.js') {
    return { file: DEMO_JS, type: 'text/javascript; charset=utf-8' };
  }
  if (pathname === '/favicon.svg') {
    return { file: FAVICON_SVG, type: 'image/svg+xml' };
  }
  const assets = ['/global.html','/global.css','/global.js','/global-model.js','/match.html','/match.css','/match.js','/match-copy.js','/selfie.js','/match-stage.js',
    '/three.module.min.js','/three.core.min.js','/three-license.txt'];
  if (assets.includes(pathname)) {
    const type = pathname.endsWith('.js') ? 'text/javascript' : pathname.endsWith('.css') ? 'text/css' :
      pathname.endsWith('.html') ? 'text/html' : 'text/plain';
    return {file:fileURLToPath(new URL('../site/dist'+pathname,import.meta.url)),type:type+'; charset=utf-8'};
  }
  return null;
}

export function decodeRequestPath(rawUrl) {
  const rawPath = String(rawUrl || '/').split('?')[0] || '/';
  try {
    return decodeURIComponent(rawPath);
  } catch {
    return null;
  }
}

function send(res, status, type, body) {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': CSP,
  });
  res.end(body);
}

export function handleDemoRequest(req, res) {
  const pathname = decodeRequestPath(req.url);
  if (pathname === null) {
    send(res, 400, 'text/plain; charset=utf-8', 'Bad Request');
    return;
  }
  const known = knownFile(pathname);
  if (!known || !existsSync(known.file) || !statSync(known.file).isFile()) {
    send(res, 404, 'text/plain; charset=utf-8', 'Not found');
    return;
  }
  res.writeHead(200, {
    'Content-Type': known.type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': pathname === '/global.html' ? CSP.replace("connect-src 'none'", 'connect-src https://api.github.com/repos/jerry1022/botswitchboard/issues/43/comments') : CSP,
  });
  createReadStream(known.file).pipe(res);
}

export function createDemoServer() {
  return createServer(handleDemoRequest);
}

function isMain() {
  const entry = process.argv[1];
  return Boolean(entry) && pathToFileURL(entry).href === import.meta.url;
}

if (isMain()) {
  if (!existsSync(INDEX_HTML)) {
    process.stderr.write('site/dist is missing. Run npm run site:build first.\n');
    process.exit(1);
  }
  createDemoServer().listen(port, host, () => {
    process.stdout.write(`browser demo: http://${host}:${port}/\n`);
  });
}

import { spawn } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const port = Number(process.env.PORT ?? 3737);
const out = resolve('docs/dashboard.png');
mkdirSync(dirname(out), { recursive: true });

const child = spawn(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'demo', '--port', String(port)], {
  stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = '';
child.stdout.on('data', (chunk) => {
  logs += chunk.toString();
  process.stdout.write(chunk);
});
child.stderr.on('data', (chunk) => {
  logs += chunk.toString();
  process.stderr.write(chunk);
});

async function waitForHealth() {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) return;
    } catch {
      /* server still booting */
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 200));
  }
  throw new Error(`demo server did not become healthy\n${logs}`);
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/local/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

try {
  await waitForHealth();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Claude Code');
  await page.waitForSelector('text=Breaker holding');
  const zh = page.getByRole('button', { name: '繁體中文' });
  await zh.click();
  await page.waitForSelector('text=斷路器運作中');
  await page.getByRole('button', { name: '看板', exact: true }).click();
  await page.waitForSelector('text=共享留言板');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('text=機器人名冊');
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await page.waitForSelector('text=Breaker holding');
  const boxes = await page.evaluate(() => {
    const rect = (id) => {
      const node = document.getElementById(id);
      const box = node.getBoundingClientRect();
      return { top: box.top, bottom: box.bottom, left: box.left, right: box.right };
    };
    return { feed: rect('feed'), memory: rect('memory'), tasks: rect('tasks'), wakes: rect('wakes') };
  });
  if (boxes.feed.bottom > boxes.memory.top + 1) {
    throw new Error(`board overlaps memory: ${JSON.stringify(boxes)}`);
  }
  await page.screenshot({ path: out, type: 'png' });
  const box = await page.locator('body').boundingBox();
  if (!box || box.height < 700) throw new Error('dashboard did not fill the viewport');
  const bytes = statSync(out).size;
  if (bytes < 20_000) throw new Error(`screenshot is only ${bytes} bytes`);
  console.log(`wrote ${out} (${bytes} bytes)`);
} finally {
  await browser.close();
  child.kill('SIGTERM');
}

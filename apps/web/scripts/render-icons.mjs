// Renders the 3D icon models (src/icons/models.ts) to public/icons/*.webp.
// Run from the repository root: npm run icons
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const server = await createServer({ root, server: { port: 5199, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => { console.error(e); process.exitCode = 1; });
  await page.goto('http://localhost:5199/icon-studio.html');
  const icons = await page.waitForFunction(() => window.__icons, null, { timeout: 120_000 }).then((h) => h.jsonValue());
  const dir = join(root, 'public/icons');
  mkdirSync(dir, { recursive: true });
  for (const [name, url] of Object.entries(icons)) {
    writeFileSync(join(dir, `${name}.webp`), Buffer.from(url.split(',')[1], 'base64'));
    console.log(`icons/${name}.webp`);
  }
} finally {
  await browser.close();
  await server.close();
}

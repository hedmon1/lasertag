// Draws public/preview.png, the picture a link shows in a chat, with the game's own drawing code
// (scripts/preview.ts). Run it after changing the name in src/ui/brand.ts: npm run preview-image
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public/preview.png');
process.env.LT_HTTP = '1';
const server = await createServer({ root, logLevel: 'error', server: { port: 4640, host: '127.0.0.1' } });
await server.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.goto('http://127.0.0.1:4640/#/armory');
  await page.addScriptTag({ type: 'module', url: '/scripts/preview.ts' });
  await page.waitForFunction(() => window.__preview, null, { timeout: 20000 });
  await page.evaluate(() => window.__preview);
  await page.screenshot({ path: out });
  console.log(`Drew ${out}`);
} finally {
  await browser.close();
  await server.close();
}

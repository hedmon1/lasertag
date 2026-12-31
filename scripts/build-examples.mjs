// Makes public/examples/, the replays under the home page when nobody has posted one
// (scripts/examples.ts): npm run examples. Needs Chrome and ffmpeg.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), out = join(root, 'public/examples'), tmp = mkdtempSync(join(tmpdir(), 'lt-examples-'));
mkdirSync(out, { recursive: true });
process.env.LT_HTTP = '1';
const server = await createServer({ root, logLevel: 'error', server: { port: 4641, host: '127.0.0.1' } });
await server.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--disable-accelerated-video-encode'],
});
const ffmpeg = (...args) => {
  const r = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', ...args]);
  if (r.status) throw new Error(r.stderr.toString());
};
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error(e));
  // The rules page has nothing on it that talks to the database.
  await page.goto('http://127.0.0.1:4641/#/rules');
  await page.addScriptTag({ type: 'module', url: '/scripts/examples.ts' });
  await page.waitForFunction(() => window.__example, null, { timeout: 20000 });
  for (const n of [0, 1, 2]) {
    const full = join(tmp, `${n}.mp4`), mp4 = join(out, `${n + 1}.mp4`), jpg = join(out, `${n + 1}.jpg`);
    writeFileSync(full, Buffer.from(await page.evaluate((n) => window.__example(n), n), 'base64'));
    const long = Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', full]).stdout);
    // Small, silent, and without the end card.
    ffmpeg('-i', full, '-t', String(long - 1.05), '-an', '-vf', 'scale=432:768:flags=lanczos', '-c:v', 'libx264', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-crf', '27', '-preset', 'veryslow', '-movflags', '+faststart', mp4);
    ffmpeg('-ss', '1.2', '-i', full, '-frames:v', '1', '-vf', 'scale=432:768', '-q:v', '5', jpg);
    console.log(`${n + 1}: ${(long - 1.05).toFixed(1)} s, ${Math.round(statSync(mp4).size / 1024)} KB`);
  }
} finally {
  await browser.close();
  await server.close();
  rmSync(tmp, { recursive: true });
}

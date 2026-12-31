// Make figures/seizure-moving.gif from figures/seizure-moving.html, which seizures.mjs writes. Needs playwright-core, a Chromium and ffmpeg:
//
//   npm install --no-save playwright-core && CHROME=/path/to/chrome node gif.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const figure = name => fileURLToPath(new URL(`figures/${name}`, import.meta.url)), folder = mkdtempSync(join(tmpdir(), 'gif-'));
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await browser.newPage({ viewport: { width: 480, height: 800 }, reducedMotion: 'reduce' });
  await page.goto(`file://${figure('seizure-moving.html')}`);
  await page.addStyleTag({ content: 'main{padding:0}#stage{padding:16px}' });
  const [first, last] = await page.evaluate(() => { const t = document.getElementById('t'); return [+t.min, +t.max]; });
  for (let t = first; t <= last; t++) {
    await page.evaluate(v => { const bar = document.getElementById('t'); bar.value = v; bar.dispatchEvent(new Event('input')); }, t);
    await page.waitForFunction(v => document.getElementById('t').dataset.shown === String(v), t);
    await page.locator('#stage').screenshot({ path: join(folder, `${String(t - first).padStart(4, '0')}.png`) });
  }
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-framerate', '10', '-i', join(folder, '%04d.png'), '-vf', 'split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', figure('seizure-moving.gif')]);
} finally { await browser.close(); rmSync(folder, { recursive: true }); }

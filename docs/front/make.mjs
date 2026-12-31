// Draws the pictures of the front page (README) from the figures of the gallery, in the style of the banner. Needs playwright-core, a Chromium,
// ffmpeg and the font JetBrains Mono:
//
//   npm install --no-save playwright-core && CHROME=/path/to/chrome node docs/front/make.mjs [buttons] [tiles] [moving]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = name => fileURLToPath(new URL(name, import.meta.url)), figures = '../../examples/gallery/figures/';
const parts = process.argv.slice(2), wanted = part => !parts.length || parts.includes(part);

const buttons = { recording: 'open a recording', examples: 'ten examples', terminal: 'command line', javascript: 'javascript', python: 'python' };

// A curve keeps only its plot; what the colours mean is said in the words above it.
const plot = '66 40 642 246';
const tiles = {
  mistake: { chip: 'a wrong press', words: '<b>Wrong</b> and <i>right</i> presses part<br>within a tenth of a second', people: '27 people', svg: 'errors.svg', box: plot },
  letter: { chip: 'a letter that matters', words: '<b>The letter you wait for</b><br>and <i>all the others</i>', people: '30 people', svg: 'oddball.svg', box: plot },
  sedation: { chip: 'going under', words: 'Alpha waves<br>move to <b>the<br>front</b> under<br>propofol', people: '20 people', svg: 'sedation.svg', box: '18 24 284 280', side: true },
  connections: { chip: 'in step', words: 'Electrodes<br>whose <b>beta<br>waves</b> go<br>together', people: '1 person', svg: '../../../docs/links.svg', box: '316 44 268 260', side: true },
  mouse: { chip: 'a mouse asleep', words: 'Spectra of <b>REM sleep</b>,<br><i>NREM sleep</i> and <u>awake</u>', people: '9 mice', svg: 'mice.svg', box: plot },
  seeing: { chip: 'seeing, from inside the skull', words: '<b>Five places</b> answer a picture,<br><u>the others</u> hardly do', people: '9 people', svg: 'looking.svg', box: plot },
};

const ink = `<svg width="0" height="0" style="position:absolute"><filter id="st" x="-12%" y="-25%" width="124%" height="150%"><feTurbulence type="fractalNoise" baseFrequency="0.055 0.085" numOctaves="2" seed="7" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="5" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`;
const chip = `.chip{position:relative;display:inline-block;color:#0a0a0a;font-weight:800;white-space:nowrap}.chip::before{content:"";position:absolute;inset:0;background:#dc1f3a;border-radius:2px;filter:url(#st)}.chip span{position:relative}`;
const style = `<style>*{box-sizing:border-box}body{margin:0;font-family:"JetBrains Mono"}
${chip}
.button{padding:9px 20px;font-size:28px;margin:6px}
.tile{position:relative;width:860px;height:600px;overflow:hidden;background:#0a0a0a;color:#f2efe9}
.tile .chip{position:absolute;left:36px;top:34px;padding:3px 14px;font-size:30px}
.tile p{position:absolute;left:36px;top:98px;margin:0;font-size:33px;line-height:1.35;color:#a3a19b}.tile p b{color:#ff4a62}.tile p i{color:#f2efe9;font-style:normal;font-weight:700}.tile p u{color:#a3a19b;text-decoration:none;font-weight:700}
.tile small{position:absolute;right:36px;top:38px;font-size:26px;color:#a3a19b}.side small{right:auto;left:36px;top:auto;bottom:34px}
.tile>svg{position:absolute;left:0;bottom:0;width:860px;height:372px}.side>svg{left:auto;right:22px;bottom:16px;width:568px;height:568px}
</style>`;

/** The figure as a part of the page, cut to `box` and without its writing. */
function figure({ svg, box, side }) {
  let text = readFileSync(here(figures + svg), 'utf8').replace(/<svg [^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" preserveAspectRatio="${side ? 'xMidYMid meet' : 'none'}">`);
  if (!side) return text.replace(/<text[\s\S]*?<\/text>/g, '').replace(/<path d="M[\d.]+ [\d.]+h26"[^>]*>/g, '').replace(/<path /g, '<path vector-effect="non-scaling-stroke" ').replace(/stroke-width="2[\d.]*"/g, 'stroke-width="5"');
  if (svg.endsWith('links.svg')) text = text.replaceAll('#fff', '#0a0a0a').replace(/(<path d="M[^"]*Q[^"]*" stroke=")#\w+/g, '$1#dc1f3a').replaceAll('#8a909a', '#a3a19b').replaceAll('<text ', '<text fill="#f2efe9" ');
  return text;
}

const folder = mkdtempSync(join(tmpdir(), 'front-')), browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await browser.newPage({ viewport: { width: 1240, height: 900 }, reducedMotion: 'reduce' });
  const shoot = async (html, selector, name) => {
    await page.setContent(style + ink + html);
    await page.locator(selector).screenshot({ path: here(name), omitBackground: true });
  };
  if (wanted('buttons')) for (const [name, words] of Object.entries(buttons))
    await shoot(`<div id="b" style="display:inline-block"><div class="chip button"><span>${words}</span></div></div>`, '#b', `button-${name}.png`);
  if (wanted('tiles')) for (const [name, tile] of Object.entries(tiles))
    await shoot(`<div class="tile${tile.side ? ' side' : ''}">${figure(tile)}<div class="chip"><span>${tile.chip}</span></div><p>${tile.words}</p><small>${tile.people}</small></div>`, '.tile', `tile-${name}.png`);
  if (wanted('moving')) {
    await page.goto(`file://${here(figures + 'seizure-moving.html')}`);
    await page.addStyleTag({ content: `main{display:block;position:relative;width:1240px;max-width:none;height:600px;padding:0;overflow:hidden}
      #more,#list,#note,h2,#bar,#course p,#chart .x,#chart .y{display:none!important}main>div:has(#list){display:none}
      #stage{position:static}h1{display:none}.top{position:absolute;left:40px;top:36px;padding:3px 14px;font-size:30px}
      #time{position:absolute;left:40px;top:98px;width:560px;margin:0;display:block}#second{display:block;font-size:72px;line-height:1.05}#phase{display:block;font-size:25px;text-align:left}
      #head{position:absolute;right:36px;top:22px;width:600px;max-width:none;margin:0}#head span{display:none}
      #chart{position:absolute;left:40px;top:232px;width:540px;height:280px;margin:0}#now{width:4px;margin-left:-2px}
      .key{position:absolute;left:40px;top:530px;font-size:23px;color:#a3a19b}.key b{color:#7d9fc4}.key i{color:#ff4a62;font-style:normal;font-weight:700}` });
    await page.addStyleTag({ content: chip });
    await page.evaluate(ink => document.querySelector('main').insertAdjacentHTML('beforeend', ink + '<div class="chip top"><span>a seizure, second by second</span></div><div class="key"><b>this person</b>, <i>mean of 22</i>, everyone else</div>'), ink);
    const [first, last] = await page.evaluate(() => { const t = document.getElementById('t'); return [+t.min, +t.max]; });
    for (let t = first; t <= last; t++) {
      await page.evaluate(v => { const bar = document.getElementById('t'); bar.value = v; bar.dispatchEvent(new Event('input')); }, t);
      await page.waitForFunction(v => document.getElementById('t').dataset.shown === String(v), t);
      await page.locator('main').screenshot({ path: join(folder, `${String(t - first).padStart(4, '0')}.png`) });
    }
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-framerate', '10', '-i', join(folder, '%04d.png'), '-vf', 'split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', here('moving.gif')]);
  }
} finally { await browser.close(); rmSync(folder, { recursive: true }); }

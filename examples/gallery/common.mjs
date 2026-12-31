// What the examples share: files, people side by side, triggers, statistics as text, figures, and numbers to check against MNE.
import { globSync, mkdirSync, openAsBlob, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { effectSize, open, tTest } from '../../js/dist/index.js';

// Near black with one red: red is what a figure is about, bone what it is compared with, grey the rest.
export const PAPER = '#0a0a0a', INK = '#f2efe9', SOFT = '#a3a19b', GRID = '#232220', LINE = '#5a5853', RED = '#dc1f3a', BONE = '#f2efe9', GREY = '#8a8a8a';

/** The folder with the recordings, and the files in it that fit a pattern, in order. */
export const DATA = process.argv[2];
export const files = pattern => globSync(`${DATA}/${pattern}`).sort();
/** A table with tabs: one object per row. */
export function rows(path) {
  const [head, ...lines] = readFileSync(path, 'utf8').replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean).map(l => l.split('\t'));
  return lines.map(l => Object.fromEntries(head.map((name, i) => [name, l[i]])));
}
/** Open a recording. The three files of a BrainVision recording lie side by side. */
export async function opened(path) {
  const all = path.endsWith('.vhdr') ? ['.vhdr', '.vmrk', '.eeg'].map(e => path.replace('.vhdr', e)) : [path];
  return open(await Promise.all(all.map(async p => new File([await openAsBlob(p)], basename(p)))));
}

/** Run a script's `person` for every job, on several processors, and then its `main` with the results. */
export async function run(url, { person, jobs, main }) {
  if (!isMainThread) {
    parentPort.on('message', async i => parentPort.postMessage([i, await person(workerData[i])]));
    return;
  }
  if (!DATA) { console.error(`node ${basename(fileURLToPath(url))} FOLDER, with the recordings that fetch.mjs downloaded`); process.exit(2); }
  const list = jobs(), out = [];
  if (!list.length) { console.error(`There are no recordings for this in ${DATA}. Download them first: see fetch.mjs`); process.exit(1); }
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, availableParallelism(), list.length) }, () => new Promise((done, failed) => {
    const w = new Worker(fileURLToPath(url), { workerData: list, argv: process.argv.slice(2) });
    const go = () => next < list.length ? w.postMessage(next++) : w.terminate().then(done);
    w.on('message', ([i, result]) => { out[i] = result; go(); }).on('error', failed);
    go();
  })));
  await main(out, list);
}

/** Notes from the trigger channel of a BioSemi recording: one wherever its lower 16 bits change to something above 0. */
export async function triggers(recording, channel = 'Status') {
  const [{ values, rate }] = await recording.samples({ channels: [channel] }), out = [];
  // Whole numbers beyond 32 bits don't occur, and & takes the lower bits of negative ones too.
  for (let i = 1; i < values.length; i++) if ((values[i] & 0xffff) !== (values[i - 1] & 0xffff) && values[i] & 0xffff) out.push({ at: i / rate, lasts: 0, text: String(values[i] & 0xffff) });
  return out;
}

export const sum = x => x.reduce((a, b) => a + b, 0), mean = x => sum(x) / x.length;
/** The mean of several rows, value by value. */
export const middle = list => Array.from(list[0], (_, i) => mean(list.map(x => x[i])));
/** Row k of an array that holds rows of `size` one after the other. */
export const row = (data, size, k) => Array.from(data.subarray(k * size, (k + 1) * size));
/** The mean of the values whose time lies in a window, both ends included. */
export const within = (times, values, from, to) => mean(Array.from(values).filter((_, i) => times[i] > from - 1e-4 && times[i] < to + 1e-4));
export const table = list => ({ data: list.flatMap(x => Array.from(x)), count: list.length, size: list[0].length });
export const short = x => String(+x.toPrecision(2));
export const range = x => `${Math.min(...x)} to ${Math.max(...x)}`;

/** One number per person, tested against 0. */
export async function againstZero(what, x, unit) {
  const { t, p } = await tTest(table(x.map(v => [v])));
  console.log(`${what}: ${+mean(x).toPrecision(3)}${unit && ' ' + unit}, above 0 in ${x.filter(v => v > 0).length} of ${x.length}, t(${x.length - 1}) = ${t[0].toFixed(2)}, p = ${short(p[0])}`);
}

/** Pearson's r with its 95 % interval (Fisher), p, and the straight line through the points. */
export function correlation(x, y) {
  const mx = mean(x), my = mean(y), xx = sum(x.map(v => (v - mx) ** 2)), yy = sum(y.map(v => (v - my) ** 2)), xy = sum(x.map((v, i) => (v - mx) * (y[i] - my)));
  const r = xy / Math.sqrt(xx * yy), df = x.length - 2, half = 1.959964 / Math.sqrt(x.length - 3);
  // How much of the t distribution lies beyond: an integral of cos^(df - 1), by the midpoint rule.
  const area = from => { const n = 20000, step = (Math.PI / 2 - from) / n; let s = 0; for (let i = 0; i < n; i++) s += Math.cos(from + (i + .5) * step) ** (df - 1); return s * step; };
  return { r, low: Math.tanh(Math.atanh(r) - half), high: Math.tanh(Math.atanh(r) + half), p: area(Math.asin(Math.abs(r))) / area(0), slope: xy / xx, start: my - xy / xx * mx };
}

/** With `--numbers FILE` a script also writes what tests/compare_gallery.py compares with MNE. */
export function numbers(found) {
  const i = process.argv.indexOf('--numbers');
  if (i > 0) writeFileSync(process.argv[i + 1], JSON.stringify(found, (_, v) => ArrayBuffer.isView(v) ? Array.from(v) : v));
}

const FIGURES = fileURLToPath(new URL('figures/', import.meta.url));
export function save(svg, name) {
  mkdirSync(FIGURES, { recursive: true });
  writeFileSync(`${FIGURES}${name}.svg`, svg);
}
/** A map of the head on the same dark ground as the other figures. The colours of the map itself stay. */
const dark = svg => svg.replaceAll('fill="#fff"', `fill="${PAPER}"`).replaceAll('fill="#1b1e23"', `fill="${INK}"`).replaceAll('stroke="#1b1e23" stroke-width', `stroke="${INK}" stroke-width`)
  .replaceAll('<g stroke="#fff"', `<g fill="${PAPER}" stroke="#fff"`).replaceAll('font-family="sans-serif"', `font-family="${FONT}"`).replaceAll('font-size="14.0"', 'font-size="11"');
export const saveMap = (svg, name) => save(dark(svg), name);

const FONT = 'JetBrains Mono,ui-monospace,Menlo,Consolas,monospace';
const text = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;');
/** Round numbers from low to high, about `many` of them. */
function ticks([low, high], many) {
  const raw = (high - low) / many, ten = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find(s => s * ten >= raw) * ten, out = [];
  for (let k = Math.ceil(low / step - 1e-9); k * step <= high + 1e-9 * step; k++) out.push(+(k * step).toPrecision(12));
  return out;
}

/** Mean over people with its 95 % confidence interval, as things to draw. `people` holds a row per person. */
export async function band(x, people, color, label) {
  const { difference, low, high } = await effectSize(table(people));
  return [{ x, low, high, color }, { x, y: difference, color, label }];
}
/**
 * A figure with one or more panels: { title, xlabel, xlim, xticks, zero, marks, draw }. `draw` is a list of lines { x, y, color, width, opacity, label },
 * areas { x, low, high, color } and dots { x, y, color, dots: true }. All panels share the values going up. `legend` is a corner such as 'top right'.
 */
export function figure(panels, { ylabel, legend, width = 720, height = 340 }) {
  const left = 66, top = 40, bottom = 56, gap = 24, wide = (width - left - 12 - gap * (panels.length - 1)) / panels.length, tall = height - top - bottom;
  const all = panels.flatMap(p => p.draw).flatMap(d => [d.y, d.low, d.high].filter(Boolean).flatMap(v => Array.from(v))).filter(Number.isFinite);
  let least = Math.min(...all), most = Math.max(...all);
  [least, most] = [least - .05 * (most - least), most + .05 * (most - least)];
  const Y = v => top + tall * (most - v) / (most - least), ys = ticks([least, most], 7), digits = Math.max(...ys.map(v => (String(v).split('.')[1] ?? '').length)), f = v => +v.toFixed(1);
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="${FONT}" font-size="12"><rect width="100%" height="100%" fill="${PAPER}"/>`];
  panels.forEach((p, k) => {
    const from = left + k * (wide + gap), xs = p.draw.flatMap(d => [d.x[0], d.x.at(-1), ...(d.dots ? d.x : [])]);
    let [a, b] = p.xlim ?? [Math.min(...xs), Math.max(...xs)];
    if (!p.xlim) [a, b] = [a - .04 * (b - a), b + .04 * (b - a)];
    const X = v => from + wide * (v - a) / (b - a), path = (x, y) => Array.from(x, (v, i) => [v, y[i]]).filter(([v, w]) => v >= a - 1e-9 && v <= b + 1e-9 && Number.isFinite(w)).map(([v, w]) => `${f(X(v))} ${f(Y(w))}`);
    out.push(`<g stroke="${GRID}">`);
    for (const v of ys) out.push(`<path d="M${f(from)} ${f(Y(v))}h${f(wide)}"/>`);
    const xt = p.xticks ?? ticks([a, b], 7);
    for (const v of xt) out.push(`<path d="M${f(X(v))} ${top}v${tall}"/>`);
    out.push(`</g><path d="M${f(from)} ${top + tall}h${f(wide)}" stroke="${LINE}"/>`);
    if (p.zero) out.push(`<path d="M${f(X(0))} ${top}v${tall}" stroke="${SOFT}"/>`);
    for (const [x, y] of p.marks ?? []) out.push(`<rect x="${f(X(x))}" y="${top + tall - 7}" width="${f(X(y) - X(x))}" height="7" fill="${BONE}"/>`);
    for (const d of p.draw) {
      if (d.dots) out.push(`<g fill="${d.color}" stroke="${PAPER}" stroke-width=".8">${path(d.x, d.y).map(q => `<circle cx="${q.split(' ')[0]}" cy="${q.split(' ')[1]}" r="3.6"/>`).join('')}</g>`);
      else if (d.low) out.push(`<path d="M${path(d.x, d.low).concat(path(d.x, d.high).reverse()).join('L')}Z" fill="${d.color}" fill-opacity=".24"/>`);
      else out.push(`<path d="M${path(d.x, d.y).join('L')}" fill="none" stroke="${d.color}" stroke-width="${d.width ?? 2.5}" stroke-opacity="${d.opacity ?? 1}" stroke-linejoin="round" stroke-linecap="round"/>`);
    }
    out.push(`<g fill="${SOFT}" text-anchor="middle">`);
    for (const v of xt) out.push(`<text x="${f(X(v))}" y="${top + tall + 18}">${v}</text>`);
    out.push(`<text x="${f(from + wide / 2)}" y="${height - 14}">${text(p.xlabel)}</text></g>`);
    if (p.title) out.push(`<text x="${f(from)}" y="25" fill="${INK}" font-size="13">${text(p.title)}</text>`);
  });
  out.push(`<g fill="${SOFT}"><g text-anchor="end">${ys.map(v => `<text x="${left - 8}" y="${f(Y(v) + 4)}">${v.toFixed(digits)}</text>`).join('')}</g><text transform="translate(16 ${top + tall / 2}) rotate(-90)" text-anchor="middle">${text(ylabel)}</text></g>`);
  const named = panels[0].draw.filter(d => d.label);
  if (legend) {
    const long = Math.max(...named.map(d => d.label.length)) * 7.3 + 40, x = legend.includes('left') ? left + 12 : width - 16 - long, y = legend.includes('top') ? top + 14 : top + tall - 14 - 21 * (named.length - 1);
    named.forEach((d, i) => out.push(`<path d="M${f(x)} ${y + 21 * i}h26" stroke="${d.color}" stroke-width="3" stroke-linecap="round"/><text x="${f(x + 36)}" y="${y + 21 * i + 4}" fill="${INK}">${text(d.label)}</text>`));
  }
  return out.join('\n') + '\n</svg>\n';
}

/** The colours of the maps: blue below 0, white at 0, red above; `v` from -1 to 1. */
const shade = v => `#${(v < 0 ? [33, 102, 172] : [178, 24, 43]).map(c => Math.round(247 + Math.min(1, Math.abs(v)) * (c - 247)).toString(16).padStart(2, '0')).join('')}`;
/** Maps of the head, { svg, title }, in two rows, and below them a heatmap with a row for each name in `groups` and a column per second from `start` on. `marks` are times with a line. */
export function spread(maps, lines, { groups, start, limit, marks, xlabel, title }) {
  const width = 720, left = 82, tall = 14, between = 7, half = maps.length / 2, each = (width - 24) / half, wide = width - left - 14, f = v => +v.toFixed(2);
  const [w, h] = maps[0].svg.match(/width="([\d.]+)" height="([\d.]+)"/).slice(1).map(Number), high = each * h / w + 16, top = 60 + 2 * high + 20;
  const rows = groups.flatMap((g, k) => g.map((name, i) => ({ name, y: top + groups.slice(0, k).reduce((s, q) => s + q.length * tall + between, 0) + i * tall }))), end = rows.at(-1).y + tall, height = end + 54;
  const many = lines[0].length, one = wide / many, X = t => left + (t - start) * one;
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${f(height)}" width="${width}" height="${f(height)}" font-family="${FONT}" font-size="12"><rect width="100%" height="100%" fill="${PAPER}"/><text x="12" y="25" fill="${INK}" font-size="13">${text(title)}</text>`];
  maps.forEach(({ svg, title }, k) => out.push(dark(svg).replace(/<svg [^>]*>/, `<svg x="${f(12 + k % half * each)}" y="${f(60 + Math.floor(k / half) * high)}" width="${f(each)}" height="${f(high - 16)}" viewBox="0 0 ${w} ${h}" fill="${INK}">`), `<text x="${f(12 + (k % half + .5) * each)}" y="${f(58 + Math.floor(k / half) * high)}" fill="${INK}" text-anchor="middle">${text(title)}</text>`));
  out.push(`<g fill="${SOFT}" text-anchor="end" font-size="11">${rows.map(r => `<text x="${left - 8}" y="${f(r.y + 11)}">${text(r.name)}</text>`).join('')}</g><g shape-rendering="crispEdges">`);
  lines.forEach((l, r) => l.forEach((v, i) => out.push(`<path d="M${f(left + i * one)} ${f(rows[r].y)}h${f(one + .1)}v${tall}h-${f(one + .1)}z" fill="${shade(v / limit)}"/>`)));
  out.push('</g>', ...marks.map(t => `<path d="M${f(X(t))} ${f(top - 7)}V${f(end + 5)}" stroke="${RED}" stroke-width="2"/>`));
  out.push(`<g fill="${SOFT}" text-anchor="middle">${ticks([start, start + many], 9).map(t => `<text x="${f(X(t))}" y="${f(end + 19)}">${t}</text>`).join('')}<text x="${left + wide / 2}" y="${f(end + 41)}">${text(xlabel)}</text></g>`);
  return out.join('\n') + '\n</svg>\n';
}

/**
 * A page with one head that moves through time by itself or by a bar. `frames` has a map of the head (SVG) for every second from `start` on, all of one scale,
 * and `means` a value from -1 to 1 for each, which colours the bar. `long` is the length of the seizure.
 */
export function moving(frames, { means, start, long, limit, title, note, search }) {
  const parts = frames.map(svg => { const s = dark(svg).replace(/<title>.*?<\/title>/g, ''), a = s.indexOf('<g stroke="#1b1e23"'), b = s.indexOf('</g>', a) + 4; return { ground: s.slice(0, a).match(/<circle[^>]*\/>\s*$/)[0].trim(), inside: s.slice(a, b), before: s.slice(0, a).replace(/<circle[^>]*\/>\s*$/, '').replace(/<rect width="100%"[^>]*\/>/, ''), after: s.slice(b) }; });
  const [w, h] = frames[0].match(/width="([\d.]+)" height="([\d.]+)"/).slice(1).map(Number), last = start + frames.length - 1, at = t => `${+(100 * (t - start) / (last - start)).toFixed(2)}%`;
  // The colours of every second; the coordinates as whole numbers, which is half a pixel here.
  const maps = parts.map(p => (p.ground + p.inside).replace(/\n/g, '').replace(/(d|cx|cy|r)="([^"]*)"/g, (_, k, v) => `${k}="${v.replace(/\d+\.\d+/g, n => Math.round(n))}"`));
  const head = parts[0].before.replace(/<svg [^>]*>/, `<svg viewBox="0 0 ${w} ${+(h * .885).toFixed(0)}" role="img" aria-label="Map of the head seen from above">`) + '<g id="map"></g>' + parts[0].after.replace(/<rect x=[\s\S]*$/, '</svg>');
  const steps = means.map((v, i) => `${shade(v)} ${+(100 * i / (means.length - 1)).toFixed(1)}%`).join(',');
  const scale = Array.from({ length: 9 }, (_, i) => shade(i / 4 - 1)).join(',');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${text(title)}</title>
<meta name="claude:search" content="${text(search)}">
<meta name="viewport" content="width=device-width">
<style>
:root{color-scheme:dark}*{box-sizing:border-box;min-width:0}
body{margin:0;background:${PAPER};color:${INK};font:16px/1.5 ${FONT}}
main{max-width:620px;margin:auto;padding:20px 16px 28px}
h1{font-size:19px;line-height:1.3;font-weight:600;margin:0}
#stage{background:${PAPER}}
#time{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin-top:10px}
#second{font-size:40px;line-height:1.1;font-variant-numeric:tabular-nums}
#phase{color:${SOFT};text-align:right}#phase.on{color:#ff5a70}
#head{position:relative;max-width:500px;margin:0 auto}#head svg{display:block;width:100%;height:auto}
#head span{position:absolute;bottom:4%;color:${SOFT};font-size:14px}#head span:first-child{left:0}#head span:nth-child(2){right:0}
#bar{position:relative;padding:24px 0 26px}
#bar i{position:absolute;top:4px;bottom:26px;width:2px;background:${RED}}
#bar b{position:absolute;bottom:0;font-weight:400;font-size:13px;color:${SOFT};transform:translateX(-50%);white-space:nowrap}
#t{appearance:none;-webkit-appearance:none;display:block;width:100%;height:28px;margin:0;border-radius:0;background:linear-gradient(90deg,${steps});cursor:grab;touch-action:pan-y}
#t:active{cursor:grabbing}#t:focus-visible{outline:2px solid ${INK};outline-offset:4px}
#t::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:44px;border:2px solid ${PAPER};border-radius:7px;background:${INK}}
#t::-moz-range-thumb{width:10px;height:40px;border:2px solid ${PAPER};border-radius:7px;background:${INK}}
#more{display:flex;flex-wrap:wrap;align-items:center;gap:12px 24px;margin-top:12px}
button{min-width:96px;min-height:44px;font:inherit;color:${PAPER};background:${INK};border:0;border-radius:4px;cursor:pointer}button:focus-visible{outline:2px solid ${RED};outline-offset:3px}
#scale{flex:1 1 220px;font-size:13px;color:${SOFT}}#scale div{height:10px;background:linear-gradient(90deg,${scale})}#scale p{display:flex;justify-content:space-between;margin:4px 0 0}
#note{color:${SOFT};font-size:14px;margin:20px 0 0}
</style></head><body><main>
<div id="stage"><h1>${text(title)}</h1>
<div id="time"><span id="second"></span><span id="phase"></span></div>
<div id="head"><span>left</span><span>right</span>${head}</div>
<div id="bar"><i style="left:${at(0)}"></i><i style="left:${at(long)}"></i><input id="t" type="range" min="${start}" max="${last}" value="${start}" step="1" aria-label="Seconds after the marked start of the seizure"><b style="left:${at(0)}">start</b><b style="left:${at(long)}">end</b></div></div>
<div id="more"><button id="play">Pause</button><div id="scale"><div></div><p><span>-${limit} dB</span><span>as before</span><span>+${limit} dB</span></p></div></div>
<p id="note">${text(note)}</p>
</main><script>{
const MAPS = ${JSON.stringify(maps)};
const START = ${start}, LONG = ${long}, $ = id => document.getElementById(id), bar = $('t'), map = $('map');
let clock = null;
function show() {
  const t = +bar.value;
  map.innerHTML = MAPS[t - START];
  $('second').textContent = t + ' s';
  $('phase').textContent = t < 0 ? 'before the seizure' : t <= LONG ? 'seizure' : 'after the seizure';
  $('phase').className = t >= 0 && t <= LONG ? 'on' : '';
  bar.setAttribute('aria-valuetext', t + ' seconds, ' + $('phase').textContent);
}
function play(on) {
  clearInterval(clock);
  clock = on ? setInterval(() => { bar.value = +bar.value < +bar.max ? +bar.value + 1 : START; show(); }, 100) : null;
  $('play').textContent = on ? 'Pause' : 'Play';
}
bar.addEventListener('pointerdown', () => play(false));
bar.addEventListener('input', () => { play(false); show(); });
$('play').addEventListener('click', () => play(!clock));
show();
play(!matchMedia('(prefers-reduced-motion: reduce)').matches);
}</script></body></html>
`;
}
export const savePage = (html, name) => writeFileSync(`${FIGURES}${name}.html`, html);

// What the examples share: files, people side by side, triggers, statistics as text, figures, and numbers to check against MNE.
import { globSync, mkdirSync, openAsBlob, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { effectSize, open, tTest } from '../../js/dist/index.js';

// Near black with one red: red is what a figure is about, bone what it is compared with, grey the rest.
export const PAPER = '#0a0a0a', INK = '#f2efe9', SOFT = '#a3a19b', GRID = '#232220', LINE = '#5a5853', RED = '#dc1f3a', BONE = '#f2efe9', GREY = '#8a8a8a', BLUE = '#7d9fc4';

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

/**
 * A page with one head that moves through time by itself or by a bar, and a list to choose from. Each of `people` is { name, long, rows, course }: `rows` holds the values
 * of all `places` second by second from `start` on, 0 being the marked start and `long` the end, and `course` one line for the chart on top, at `times`; their mean stops at `until`. `frame` is any map of theirs. bleeg itself draws the maps, in the page.
 */
export function moving(people, { times, until, places, frame, start, limit, chosen, title, note, search }) {
  const engine = readFileSync(new URL('../../js/dist/index.script.js', import.meta.url), 'utf8'), s = dark(frame).replace(/<title>.*?<\/title>/g, '');
  const [w, h] = s.match(/width="([\d.]+)" height="([\d.]+)"/).slice(1).map(Number), a = s.indexOf('<circle'), b = s.indexOf('</g>', a) + 4;
  const head = s.slice(0, a).replace(/<svg [^>]*>/, `<svg viewBox="0 0 ${w} ${Math.round(h * .885)}" role="img" aria-label="Map of the head seen from above">`).replace(/<rect width="100%"[^>]*\/>/, '') + '<g id="map"></g>' + s.slice(b).replace(/<rect x=[\s\S]*$/, '</svg>');
  const scale = Array.from({ length: 9 }, (_, i) => shade(i / 4 - 1)).join(','), longest = Math.max(...people.map(p => p.rows.length));
  // The chart is stretched to the width of the page, so its words are not part of the drawing.
  const levels = people.flatMap(p => p.course).filter(Number.isFinite), low = Math.floor(Math.min(...levels)) - 1, high = Math.ceil(Math.max(...levels)) + 1, from = times[0], to = times.at(-1);
  const across = t => +(1000 * (t - from) / (to - from)).toFixed(1), down = v => +(1000 * (high - v) / (high - low)).toFixed(1);
  const line = y => y.map((v, i) => Number.isFinite(v) ? `${i && Number.isFinite(y[i - 1]) ? 'L' : 'M'}${across(times[i])} ${down(v)}` : '').join('');
  const all = times.map((t, i) => t >= until ? NaN : mean(people.map(p => p.course[i]).filter(Number.isFinite)));
  const ticks = (a, b, step) => Array.from({ length: Math.floor(b / step) - Math.ceil(a / step) + 1 }, (_, i) => (Math.ceil(a / step) + i) * step);
  const chart = `<svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">${ticks(low, high, 10).map(v => `<path d="M0 ${down(v)}H1000" stroke="${GRID}"/>`).join('')}<path d="M${across(0)} 0V1000" stroke="${LINE}"/>`
    + `${people.map(p => `<path d="${line(p.course)}" stroke="${GREY}" opacity=".45"/>`).join('')}<path d="${line(all)}" stroke="${RED}" stroke-width="3"/><path id="own" stroke="${BLUE}" stroke-width="2"/></svg><i id="lasts"></i><i id="now"></i>`
    + ticks(low, high, 10).map(v => `<span class="y" style="top:${down(v) / 10}%">${v}</span>`).join('') + ticks(from, to, 60).map(t => `<span class="x" style="left:${across(t) / 10}%">${t} s</span>`).join('');
  const data = people.map(({ name, long, rows, course }) => {
    const colours = rows.map((r, i) => `${shade(mean(r.filter(Number.isFinite)) / limit)} ${+(100 * i / (rows.length - 1)).toFixed(1)}%`).join(',');
    return { name, long, course: course.map(v => Math.round(10 * v) / 10), line: line(course), colours: `linear-gradient(90deg,${colours})`, rows: rows.map(r => r.map(v => Math.round(10 * v) / 10)) };
  });
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${text(title)}</title>
<meta name="claude:search" content="${text(search)}">
<meta name="viewport" content="width=device-width">
<style>
:root{color-scheme:dark}*{box-sizing:border-box;min-width:0}
body{margin:0;background:${PAPER};color:${INK};font:16px/1.5 ${FONT}}
main{max-width:1100px;margin:auto;padding:20px 16px 28px;display:grid;grid-template-columns:minmax(0,1fr);gap:28px 44px}
@media(min-width:880px){main{grid-template-columns:minmax(0,560px) minmax(0,1fr)}}
h1,h2{font-size:19px;line-height:1.3;font-weight:600;margin:0}h2{font-size:16px;margin-bottom:8px}
#stage{background:${PAPER}}
#course{grid-column:1/-1}#course p{margin:0;font-size:14px;color:${SOFT}}#course p b{font-weight:400;color:#ff5a70}#course p b:first-child{color:${BLUE}}
#chart{position:relative;height:220px;margin:12px 14px 26px 34px;cursor:pointer}#chart svg{position:absolute;width:100%;height:100%}#chart path{fill:none;vector-effect:non-scaling-stroke;stroke-linejoin:round}
#chart span{position:absolute;font-size:13px;color:${SOFT};white-space:nowrap;pointer-events:none}#chart .y{right:100%;margin-right:8px;transform:translateY(-50%)}#chart .x{top:100%;margin-top:4px;transform:translateX(-50%)}
#lasts{position:absolute;top:0;bottom:0;background:${BLUE};opacity:.08;pointer-events:none}
#now{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:${INK};pointer-events:none}
#time{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin-top:10px}
#second{white-space:nowrap;font-size:40px;line-height:1.1;font-variant-numeric:tabular-nums}
#phase{color:${SOFT};text-align:right}#phase.on{color:#ff5a70}
#head{position:relative;max-width:500px;margin:0 auto}#head svg{display:block;width:100%;height:auto}
#head span{position:absolute;bottom:4%;color:${SOFT};font-size:14px}#head span:first-child{left:0}#head span:nth-child(2){right:0}
#bar{position:relative;padding:24px 0 26px}
#bar i{position:absolute;top:4px;bottom:26px;width:2px;background:${RED}}
#bar b{position:absolute;bottom:0;font-weight:400;font-size:13px;color:${SOFT};transform:translateX(-50%);white-space:nowrap}
#t{appearance:none;-webkit-appearance:none;display:block;width:100%;height:28px;margin:0;border-radius:0;cursor:grab;touch-action:pan-y}
#t:active{cursor:grabbing}#t:focus-visible{outline:2px solid ${INK};outline-offset:4px}
#t::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:44px;border:2px solid ${PAPER};border-radius:7px;background:${INK}}
#t::-moz-range-thumb{width:10px;height:40px;border:2px solid ${PAPER};border-radius:7px;background:${INK}}
#more{display:flex;flex-wrap:wrap;align-items:center;gap:12px 24px;margin-top:12px}
button{font:inherit;border:0;border-radius:4px;cursor:pointer}button:focus-visible{outline:2px solid ${RED};outline-offset:2px}
#play{min-width:96px;min-height:44px;color:${PAPER};background:${INK}}
#scale{flex:1 1 220px;font-size:13px;color:${SOFT}}#scale div{height:10px;background:linear-gradient(90deg,${scale})}#scale p{display:flex;justify-content:space-between;margin:4px 0 0}
#list button{display:grid;grid-template-columns:3ch 5ch minmax(0,1fr);gap:10px;align-items:center;width:100%;height:30px;padding:0 8px;text-align:right;font-size:14px;color:${SOFT};background:none}
#list button:hover{background:#1a1a1a}#list button[aria-pressed=true]{color:${INK};background:#22303f}
#list span:last-child{position:relative;display:block;height:16px}#list i{position:absolute;top:-3px;bottom:-3px;width:2px;background:${RED}}
#note{color:${SOFT};font-size:14px;max-width:76ch;margin:0;grid-column:1/-1}
</style></head><body><main>
<div id="course"><h2>Power around the start of the seizure, dB</h2><p><b id="whose"></b>, <b>the mean of all ${people.length} in red</b>, everyone else in grey. After ${until} seconds only those whose seizure is longer go on. Click a line to choose it.</p><div id="chart">${chart}</div></div>
<div><div id="stage"><h1>${text(title)}</h1>
<div id="time"><span id="second"></span><span id="phase"></span></div>
<div id="head"><span>left</span><span>right</span>${head}</div>
<div id="bar"><i></i><i></i><input id="t" type="range" step="1" aria-label="Seconds after the marked start of the seizure"><b>start</b><b>end</b></div></div>
<div id="more"><button id="play">Pause</button><div id="scale"><div></div><p><span>-${limit} dB</span><span>as before</span><span>+${limit} dB</span></p></div></div></div>
<div><h2>Choose one of ${people.length} seizures</h2><div id="list"></div></div>
<p id="note">${text(note)}</p>
</main><script>${engine}</script><script>{
const PEOPLE = ${JSON.stringify(data)};
const PLACES = ${JSON.stringify(places.map(({ label, place: q }) => ({ label, place: { x: +q.x.toFixed(4), y: +q.y.toFixed(4), z: +q.z.toFixed(4) } })))};
const START = ${start}, LIMIT = ${limit}, LONGEST = ${longest}, FROM = ${from}, TO = ${to}, LOW = ${low}, HIGH = ${high}, $ = id => document.getElementById(id), bar = $('t');
let who = PEOPLE.find(p => p.name === ${JSON.stringify(chosen)}), clock = null, wanted = 0;
const at = (t, seconds) => 100 * (t - START) / (seconds - 1) + '%';

async function show() {
  const t = +bar.value, mine = ++wanted;
  $('second').textContent = t + ' s';
  $('now').style.left = 100 * (t - FROM) / (TO - FROM) + '%';
  $('now').hidden = t > TO;
  $('phase').textContent = 'person ' + who.name + ', ' + (t < 0 ? 'before the seizure' : t <= who.long ? 'seizure' : 'after the seizure');
  $('phase').className = t >= 0 && t <= who.long ? 'on' : '';
  bar.setAttribute('aria-valuetext', t + ' seconds, ' + $('phase').textContent);
  try {
    const svg = await EEG.topography(who.rows[t - START].map(v => v ?? NaN), PLACES, { limit: LIMIT, size: ${w} });
    // Only the colours change; the head around them stays.
    const a = svg.indexOf('<circle'), b = svg.indexOf('</g>', a) + 4;
    if (mine !== wanted) return;
    $('map').innerHTML = svg.slice(a, b);
    bar.dataset.shown = t;
  } catch (e) { play(false); $('phase').textContent = 'This browser could not draw the map: ' + e.message; }
}
function play(on) {
  clearInterval(clock);
  clock = on ? setInterval(() => { bar.value = +bar.value < +bar.max ? +bar.value + 1 : START; show(); }, 100) : null;
  $('play').textContent = on ? 'Pause' : 'Play';
}
function choose(p) {
  who = p;
  bar.min = START; bar.max = START + p.rows.length - 1; bar.value = START;
  bar.style.background = p.colours;
  $('own').setAttribute('d', p.line);
  $('whose').textContent = 'Person ' + p.name + ' in blue, the seizure shaded';
  $('lasts').style.left = 100 * -FROM / (TO - FROM) + '%'; $('lasts').style.width = 100 * Math.min(p.long, TO) / (TO - FROM) + '%';
  document.querySelectorAll('#bar i, #bar b').forEach((e, i) => { e.style.left = at(i % 2 ? p.long : 0, p.rows.length); });
  [...$('list').children].forEach((b, i) => b.setAttribute('aria-pressed', PEOPLE[i] === p));
  show();
}
$('list').innerHTML = PEOPLE.map(p => '<button aria-label="Person ' + p.name + ', ' + p.long + ' seconds"><span>' + p.name + '</span><span>' + p.long + ' s</span><span><span style="display:block;height:100%;width:' + 100 * p.rows.length / LONGEST + '%;background:' + p.colours + '"></span><i style="left:' + at(0, LONGEST) + '"></i><i style="left:' + at(p.long, LONGEST) + '"></i></span></button>').join('');
[...$('list').children].forEach((b, i) => b.addEventListener('click', () => { choose(PEOPLE[i]); play(true); }));
$('chart').addEventListener('click', e => {
  const box = $('chart').getBoundingClientRect(), i = Math.round((e.clientX - box.left) / box.width * (PEOPLE[0].course.length - 1)), v = HIGH - (e.clientY - box.top) / box.height * (HIGH - LOW);
  const far = p => Math.abs((p.course[i] ?? Infinity) - v);
  choose(PEOPLE.reduce((a, b) => far(b) < far(a) ? b : a));
  play(true);
});
bar.addEventListener('pointerdown', () => play(false));
bar.addEventListener('input', () => { play(false); show(); });
$('play').addEventListener('click', () => play(!clock));
choose(who);
play(!matchMedia('(prefers-reduced-motion: reduce)').matches);
}</script></body></html>
`;
}
export const savePage = (html, name) => writeFileSync(`${FIGURES}${name}.html`, html);

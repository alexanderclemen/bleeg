import { BANDS } from './index.js';
import { canvas, nice } from './viewer.js';

// The window for analyses: one plot with a line per channel, and a table to pick the channel that stands out.

/** Wire the window up. `now` tells the open recording, the lines on screen and the time that they show. */
function lab(host, root, now) {
  const $ = id => root.getElementById(id), box = $('lab');
  let plot = null, picked = null, turn = 0;
  const say = t => { $('labsay').textContent = t; };

  function open() {
    const { notes } = now(), was = $('over').value, some = new Map();
    for (const n of notes) some.set(n.text, (some.get(n.text) ?? 0) + 1);
    const g = document.createElement('optgroup');
    g.label = 'While an annotation holds';
    g.append(...[...some].slice(0, 200).map(([t, k]) => new Option(k > 1 ? `${t} (${k} times)` : t, `at ${t}`)));
    $('over').replaceChildren(new Option('This page', 'page'), new Option('Whole recording', 'all'), ...(some.size ? [g] : []));
    if ([...$('over').options].some(o => o.value === was)) $('over').value = was;
    box.showModal(); run();
  }

  async function run() {
    const mine = ++turn, { r, montage, from, to } = now(), over = $('over').value;
    say('Computing …'); box.setAttribute('aria-busy', 'true');
    try {
      const heads = montage.channels.filter(c => c.kind === 'scalp' || c.kind === 'bipolar'), channels = heads.length ? heads : montage.channels.filter(c => c.kind !== 'other');
      const got = channels.length ? await r.spectrum({ ...montage, channels, ...(over === 'page' ? { from, to } : over === 'all' ? {} : { during: over.slice(3), notes: now().notes }) }) : [];
      if (mine !== turn) return;
      spectrum(got);
      say(got.length ? `Segments averaged: ${got[0].segments} of ${+(1 / got[0].hz[1]).toFixed(2)} s each, without the filters of the viewer. Delta is mostly eye movement and drift when somebody is awake.` : 'No voltages are on screen.');
    } catch (e) {
      if (mine !== turn) return;
      plot = null; $('bands').replaceChildren(); paint(); say(e.message);
    } finally { if (mine === turn) box.removeAttribute('aria-busy'); }
  }

  function spectrum(got) {
    const top = BANDS.gamma[1], dB = v => 10 * Math.log10(Math.max(v, 1e-6));
    plot = { x0: 0, x1: top, unit: 'Hz', what: 'dB (1 µV²/Hz = 0)', marks: Object.entries(BANDS), lines: got.map(s => { const n = s.hz.findIndex(h => h > top), end = n < 0 ? s.hz.length : n; return { label: s.label, x: s.hz.subarray(1, end), y: Array.from(s.power.subarray(1, end), dB) }; }) };
    if (!plot.lines.some(l => l.label === picked)) picked = plot.lines[0]?.label;
    const names = Object.keys(BANDS), row = (tag, cells) => { const tr = document.createElement('tr'); tr.append(...cells.map((c, i) => { const td = document.createElement(i ? tag : 'th'); td.textContent = c; return td; })); return tr; };
    const head = document.createElement('thead'), body = document.createElement('tbody');
    head.append(row('th', ['Share of 1 to 45 Hz', ...names]));
    for (const s of got) {
      const all = names.reduce((t, b) => t + s.bands[b], 0), share = names.map(b => all > 0 ? 100 * s.bands[b] / all : 0), tr = row('td', ['', ...share.map(v => `${v.toFixed(0)} %`)]), b = document.createElement('button');
      share.forEach((v, i) => { const td = tr.cells[i + 1]; td.style.setProperty('--much', `${(v * .45).toFixed(1)}%`); td.title = `${s.bands[names[i]].toPrecision(3)} µV²`; });
      b.textContent = s.label; b.onclick = () => pick(s.label); tr.cells[0].append(b); tr.dataset.line = s.label; body.append(tr);
    }
    $('bands').replaceChildren(head, body);
    pick(picked);
  }
  function pick(label) {
    picked = label;
    for (const tr of $('bands').querySelectorAll('tbody tr')) { const on = tr.dataset.line === label; tr.classList.toggle('on', on); tr.querySelector('button').setAttribute('aria-pressed', on); }
    paint();
  }

  /** Every line in grey and the picked one in colour; `at` is where the pointer is, in units of the horizontal axis. */
  function paint(at) {
    const w = $('plot').parentElement.clientWidth, h = 280, L = 46, R = 12, T = 26, B = 26, g = canvas($('plot'), w, h);
    $('point').textContent = '';
    if (!plot?.lines.length) return;
    const css = getComputedStyle(host), color = n => css.getPropertyValue(n).trim(), { x0, x1, lines } = plot;
    let lo = Infinity, hi = -Infinity;
    for (const l of lines) for (const v of l.y) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (!(hi > lo)) { lo -= 1; hi += 1; }
    const x = v => L + (v - x0) / (x1 - x0) * (w - L - R), y = v => T + (hi - v) / (hi - lo) * (h - T - B), step = nice((hi - lo) / 3), wide = nice((x1 - x0) / 4);
    g.lineWidth = 1; g.fillStyle = color('--soft'); g.strokeStyle = color('--grid');
    g.textAlign = 'right';
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) { g.beginPath(); g.moveTo(L, y(v)); g.lineTo(w - R, y(v)); g.stroke(); g.fillText(`${+v.toFixed(6)}`, L - 6, y(v)); }
    g.textAlign = 'center';
    for (let v = Math.ceil(x0 / wide) * wide; v <= x1; v += wide) g.fillText(`${+v.toFixed(6)}`, x(v), h - 12);
    g.textAlign = 'right'; g.fillText(plot.unit, w - R, h - 12); g.textAlign = 'left'; g.fillText(plot.what, 4, 9);
    g.textAlign = 'center';
    for (const [name, [a, b]] of plot.marks) { g.beginPath(); g.moveTo(x(a), T); g.lineTo(x(a), h - B); g.stroke(); if (x(b) - x(a) > 34) g.fillText(name, (x(a) + x(b)) / 2, T - 6); }
    const draw = l => { g.beginPath(); l.x.forEach((v, i) => i ? g.lineTo(x(v), y(l.y[i])) : g.moveTo(x(v), y(l.y[i]))); g.stroke(); };
    g.lineJoin = 'round'; g.strokeStyle = color('--soft'); g.globalAlpha = .35;
    const one = lines.find(l => l.label === picked);
    for (const l of lines) if (l !== one) draw(l);
    g.globalAlpha = 1; g.lineWidth = 2; g.strokeStyle = color('--mark');
    if (!one) return;
    draw(one);
    $('point').textContent = one.label;
    if (at === undefined) return;
    let k = 0;
    one.x.forEach((v, i) => { if (Math.abs(v - at) < Math.abs(one.x[k] - at)) k = i; });
    g.fillStyle = color('--mark'); g.beginPath(); g.arc(x(one.x[k]), y(one.y[k]), 4, 0, 7); g.fill();
    $('point').textContent = `${one.label}  ${+one.x[k].toFixed(3)} ${plot.unit}  ${one.y[k].toFixed(1)} ${plot.what.split(' ')[0]}`;
  }

  $('plot').onpointermove = e => { if (!plot) return; const r = $('plot').getBoundingClientRect(); paint(plot.x0 + (e.clientX - r.left - 46) / (r.width - 58) * (plot.x1 - plot.x0)); };
  $('plot').onpointerleave = () => paint();
  $('over').onchange = run;
  $('shut').onclick = () => box.close();
  box.onclose = () => { turn++; };
  new ResizeObserver(() => { if (box.open) paint(); }).observe(box);
  return { open };
}
export { lab };

import { BANDS } from './index.js';
import { canvas, nice } from './viewer.js';
import { aside } from './aside.js';
import { averageView } from './average.js';
import { icaView } from './components.js';
import { commandView } from './command.js';

// The window for analyses: a choice of four, each with a table to pick the channel that stands out, and one plot that they share.

const HEIGHT = 280, LEFT = 46, RIGHT = 12, TOP = 26, BOTTOM = 26;
/** What says where on the head a line was measured: its name, or the channel when the recording knows places. A difference of two electrodes has none. */
const placesOf = channels => channels.some(c => c.place) ? channels : channels.map(c => c.kind === 'scalp' ? c.name : '');
const SENSORS = [['mag', 'Magnetometers'], ['grad', 'Gradiometers'], ['', 'Electrodes']];
/** Each kind of MEG sensor has its own unit, so an analysis takes one kind at a time. Everything else belongs to the electrodes. */
function sortOf(c) { return c.kind === 'mag' || c.kind === 'grad' ? c.kind : ''; }
const element = (tag, text, more) => Object.assign(document.createElement(tag), text === undefined ? {} : { textContent: text }, more);
/** Labels to tell lines apart: some files use one label twice. */
const distinct = labels => labels.map((l, i) => { const n = labels.slice(0, i).filter(q => q === l).length; return n ? `${l} (${n + 1})` : l; });
/** The largest size among numbers that may have gaps, or 1 when there is none. */
const largest = lists => { let most = 0; for (const l of lists) for (const v of l) if (Math.abs(v) > most) most = Math.abs(v); return most || 1; };
const several = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Hand a file to the person. */
function save(name, bytes, type = 'application/octet-stream') {
  const a = element('a', undefined, { href: URL.createObjectURL(new Blob([bytes], { type })), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/** Wire the window up. `now` tells the open recording, the lines on screen and the time that they show; `remove` takes components out of the traces. */
function lab(host, root, now, remove) {
  const $ = id => root.getElementById(id), box = $('lab'), { ask, stop } = aside();
  let plot = null, picked = null, at = null, turn = 0, view = 'spectrum', seen = null;
  const say = t => { $('labsay').textContent = t; };

  /** The annotation texts with how often each occurs. */
  function texts() {
    const some = new Map();
    for (const n of now().notes) some.set(n.text, (some.get(n.text) ?? 0) + 1);
    return [...some];
  }
  /** Fill a list with annotations and keep what was chosen. A list of thousands can't be used, so the end of it is only counted. */
  function offer(select, first, some) {
    const was = select.value, shown = some.slice(0, 500), short = t => t.length > 60 ? `${t.slice(0, 59)}…` : t || '(no text)';
    const options = shown.map(([t, k]) => new Option(k > 1 ? `${short(t)} (${k} times)` : short(t), `at ${t}`));
    if (some.length > shown.length) options.push(Object.assign(new Option(`and ${some.length - shown.length} other texts`, ''), { disabled: true }));
    if (!first.length && !options.length) options.push(new Option('None', ''));
    select.replaceChildren(...first, ...options);
    if ([...select.options].some(o => o.value === was && !o.disabled)) select.value = was;
  }
  /** What can be analysed: the electrodes on screen, or the other voltages when there are none. */
  function lines() {
    const { montage } = now(), heads = montage.channels.filter(c => ['scalp', 'contact', 'bipolar', 'mag', 'grad'].includes(c.kind) && (box.dataset.sorts < 2 || sortOf(c) === $('sensors').value));
    return heads.length ? heads : montage.channels.filter(c => c.kind !== 'other');
  }

  /**
   * Compute something and show it. `work` gets a way to ask the worker; its answer is dropped when something else
   * was asked meanwhile or the window was closed.
   */
  async function run(work, show, failed = () => {}) {
    const mine = ++turn;
    stop(); say('Computing …'); box.setAttribute('aria-busy', 'true');
    const { r } = now();
    try {
      const got = await work((kind, options) => ask({ kind, source: r.source, options }, step => { if (mine === turn) say(`${step} …`); }));
      if (mine === turn) show(got);
    } catch (e) {
      if (mine === turn) { failed(); say(e.message); }
    } finally { if (mine === turn) box.removeAttribute('aria-busy'); }
  }
  const halt = () => { turn++; stop(); box.removeAttribute('aria-busy'); };
  const clear = () => { plot = null; at = null; $('table').replaceChildren(); $('legend').replaceChildren(); $('maps').replaceChildren(); paint(); };

  /** A row per line whose first cell is a button that picks it. `head` is rows of [text, columns]; `rows` are [label, cells]; a cell is [text, shade 0 to 1, title]. */
  function table(caption, head, rows) {
    const top = element('thead'), body = element('tbody');
    for (const cells of head) { const tr = element('tr'); tr.append(...cells.map(([t, n = 1]) => element('th', t, n > 1 ? { colSpan: n, scope: 'colgroup' } : { scope: 'col' }))); top.append(tr); }
    for (const [label, cells] of rows) {
      const tr = element('tr'), th = element('th', undefined, { scope: 'row' });
      th.append(element('button', label, { onclick: () => pick(label) })); tr.dataset.line = label;
      tr.append(th, ...cells.map(([t, much = 0, title = '']) => { const td = element('td', t, { title }); td.style.setProperty('--much', `${(45 * much).toFixed(1)}%`); return td; }));
      body.append(tr);
    }
    $('table').replaceChildren(element('caption', caption), top, body);
    if (!rows.some(([l]) => l === picked)) picked = rows[0]?.[0];
    pick(picked);
  }
  function pick(label) {
    picked = label;
    for (const tr of $('table').querySelectorAll('tbody tr')) { const on = tr.dataset.line === label; tr.classList.toggle('on', on); tr.querySelector('button').setAttribute('aria-pressed', on); }
    views[view].picked?.(label);
    paint();
  }

  const spectrum = {
    show() { offer($('over'), [new Option('This page', 'page'), new Option('Whole recording', 'all')], texts()); },
    run() {
      const { montage, notes, from, to, without } = now(), over = $('over').value, channels = lines();
      if (!channels.length) { halt(); clear(); return say('No voltages are on screen.'); }
      // How long an annotation holds is only known once the next one is.
      if (over.startsWith('at ') && now().reading) { halt(); clear(); return say('The annotations are still being read …'); }
      run(ask => ask('spectrum', { ...montage, without, channels, notes: now().reading ? undefined : notes, ...(over === 'page' ? { from, to } : over === 'all' ? {} : { during: over.slice(3) }) }), got => {
        const labels = distinct(got.map(s => s.label)), inside = channels.some(c => (c.plus ?? c).kind === 'contact'),
          // Inside the skull there is something to see above the usual bands.
          unit = got[0].unit, top = inside ? Math.min(150, got[0].rate / 2) : BANDS.gamma[1], names = Object.keys(BANDS), dB = v => 10 * Math.log10(Math.max(v, 1e-6)), gone = got.filter(s => s.power.some(Number.isNaN)).length;
        plot = {
          x0: 0, x1: top, unit: 'Hz', what: `dB (1 ${unit} = 0)`, name: 'Frequency', marks: Object.entries(BANDS), up: 1, others: true,
          lines: got.map((s, i) => { const n = s.hz.findIndex(h => h > top), end = n < 0 ? s.hz.length : n; return { label: labels[i], tone: '--mark', x: s.hz.subarray(1, end), y: Array.from(s.power.subarray(1, end), dB) }; }),
        };
        table('Share of each band in the power from 1 to 45 Hz', [['Share of 1 to 45 Hz', ...names].map(t => [t])], got.map((s, i) => {
          const all = names.reduce((t, b) => t + (s.bands[b] || 0), 0);
          return [labels[i], names.map(b => { if (!(all > 0) || Number.isNaN(s.bands[b])) return ['–']; const v = s.bands[b] / all; return [`${(100 * v).toFixed(0)} %`, v, `${s.bands[b].toPrecision(3)} ${unit.replace('/Hz', '')}`]; })];
        }));
        say(`Segments averaged: ${got[0].segments} of ${+(1 / got[0].hz[1]).toFixed(2)} s each, without the filters of the viewer${without ? `, ${several(without.components.length, 'component')} removed` : ''}.${gone ? ` ${several(gone, 'channel')} without a spectrum, because values are missing.` : ''} Delta is mostly eye movement and drift when somebody is awake.`);
      }, clear);
    },
    heard() { if (now().reading) return; spectrum.show(); if ($('over').value.startsWith('at ')) spectrum.run(); },
  };

  /** Offer the kinds of sensors that are on screen. */
  function kinds() {
    const there = SENSORS.filter(([k]) => now().montage.channels.some(c => ['scalp', 'contact', 'bipolar', 'mag', 'grad'].includes(c.kind) && sortOf(c) === k)), s = $('sensors'), was = s.value;
    s.replaceChildren(...there.map(([k, t]) => new Option(t, k)));
    if (there.some(([k]) => k === was)) s.value = was;
    box.dataset.sorts = there.length; $('sensorbox').hidden = there.length < 2;
  }

  const shared = { $, root, now, say, run, halt, clear, table, texts, offer, lines, sortOf, remove, plot: p => { plot = p; }, at: () => at, move, paint };
  const views = { spectrum, average: averageView(shared), ica: icaView(shared), more: commandView(shared) };

  function choose(name) {
    halt(); view = name; at = null;
    for (const part of root.querySelectorAll('[data-view]')) part.hidden = !part.dataset.view.split(' ').includes(name);
    root.querySelector(`input[name=view][value=${name}]`).checked = true;
    clear(); say(''); views[name].show(); views[name].run();
  }
  function open() {
    const { r } = now();
    if (r !== seen) { seen = r; picked = null; for (const v of Object.values(views)) v.forget?.(); }
    kinds(); box.showModal(); choose(view);
  }
  /** More annotations were read while the window is open. */
  function heard() { if (box.open) views[view].heard?.(); }

  /** Every line in grey and the picked one in colour, with `at` marked: a place on the horizontal axis. */
  function paint() {
    const h = HEIGHT, stage = $('plot').parentElement, has = plot?.lines.length > 0;
    $('point').textContent = ''; $('graph').hidden = !has;
    if (!has) return;
    const W = stage.clientWidth, g = canvas($('plot'), W, h);
    const css = getComputedStyle(host), color = n => css.getPropertyValue(n).trim(), { x0, x1, up } = plot, own = plot.lines.filter(l => l.label === picked), drawn = plot.others ? plot.lines : own;
    let lo = plot.zero ? 0 : Infinity, hi = plot.zero ? 0 : -Infinity;
    for (const l of drawn) for (const v of l.y) { if (v < lo) lo = v; if (v > hi) hi = v; }
    for (const l of own) if (l.error) l.y.forEach((v, i) => { if (v - l.error[i] < lo) lo = v - l.error[i]; if (v + l.error[i] > hi) hi = v + l.error[i]; });
    if (lo === Infinity) lo = hi = 0;
    if (!(hi > lo)) { lo -= 1; hi += 1; }
    const x = v => LEFT + (v - x0) / (x1 - x0) * (W - LEFT - RIGHT), y = v => TOP + (up > 0 ? hi - v : v - lo) / (hi - lo) * (h - TOP - BOTTOM), step = nice((hi - lo) / 3), wide = nice((x1 - x0) / 4);
    g.lineWidth = 1; g.fillStyle = color('--soft'); g.strokeStyle = color('--grid');
    g.textAlign = 'right';
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) { g.beginPath(); g.moveTo(LEFT, y(v)); g.lineTo(W - RIGHT, y(v)); g.stroke(); g.fillText(`${+v.toFixed(6)}`, LEFT - 6, y(v)); }
    g.textAlign = 'center';
    for (let v = Math.ceil(x0 / wide) * wide; v <= x1 + 1e-9; v += wide) if (x(v) < W - RIGHT - 22) g.fillText(`${+v.toFixed(6)}`, x(v), h - 12);
    g.textAlign = 'right'; g.fillText(plot.unit, W - RIGHT, h - 12); g.textAlign = 'left'; g.fillText(plot.what, 4, 9);
    g.textAlign = 'center';
    for (const [name, [a, b]] of plot.marks ?? []) { g.beginPath(); g.moveTo(x(a), TOP); g.lineTo(x(a), h - BOTTOM); g.stroke(); if (x(b) - x(a) > 34) g.fillText(name, (x(a) + x(b)) / 2, TOP - 6); }
    if (plot.zero && x0 <= 0 && x1 >= 0) { g.strokeStyle = color('--soft'); for (const [a, b, c, d] of [[x(0), TOP, x(0), h - BOTTOM], [LEFT, y(0), W - RIGHT, y(0)]]) { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); } }
    const draw = l => { g.beginPath(); l.x.forEach((v, i) => i ? g.lineTo(x(v), y(l.y[i])) : g.moveTo(x(v), y(l.y[i]))); g.stroke(); };
    g.lineJoin = 'round'; g.strokeStyle = color('--soft'); g.globalAlpha = .35;
    if (plot.others) for (const l of plot.lines) if (l.label !== picked) draw(l);
    g.globalAlpha = .2;
    for (const l of own) if (l.error) {
      g.fillStyle = color(l.tone); g.beginPath();
      l.x.forEach((v, i) => g.lineTo(x(v), y(l.y[i] + l.error[i])));
      for (let i = l.x.length - 1; i >= 0; i--) g.lineTo(x(l.x[i]), y(l.y[i] - l.error[i]));
      g.fill();
    }
    g.globalAlpha = 1; g.lineWidth = 2;
    for (const l of own) { g.strokeStyle = color(l.tone); draw(l); }
    g.fillStyle = color('--ink');
    for (const [a, b] of plot.stretches?.(picked) ?? []) g.fillRect(x(a), h - BOTTOM - 5, Math.max(3, x(b) - x(a)), 5);
    $('plot').setAttribute('aria-label', `${plot.name}. The table below has the numbers of every channel`);
    for (const [k, v] of [['min', x0], ['max', x1], ['now', at ?? x0]]) $('plot').setAttribute(`aria-value${k}`, +v.toFixed(3));
    if (own.length) $('point').textContent = picked;
    if (own.length && at !== null) {
      const k = nearest(own[0].x, at), here = own[0].x[k];
      g.lineWidth = 1; g.strokeStyle = color('--soft'); g.globalAlpha = .5; g.beginPath(); g.moveTo(x(here), TOP); g.lineTo(x(here), h - BOTTOM); g.stroke(); g.globalAlpha = 1;
      for (const l of own) { g.fillStyle = color(l.tone); g.beginPath(); g.arc(x(here), y(l.y[k]), 4, 0, 7); g.fill(); }
      const value = l => Number.isNaN(l.y[k]) ? 'no value' : `${l.y[k].toFixed(1)} ${plot.what.split(/[ ,]/)[0]}`;
      $('point').textContent = `${picked}  ${+here.toFixed(3)} ${plot.unit}  ${own.length > 1 ? own.map(l => `${l.of}: ${value(l)}`).join('  ') : value(own[0])}`;
    }
    $('plot').setAttribute('aria-valuetext', $('point').textContent);
  }
  const nearest = (list, v) => { let k = 0; list.forEach((q, i) => { if (Math.abs(q - v) < Math.abs(list[k] - v)) k = i; }); return k; };
  function move(to) { at = to; paint(); if (plot) views[view].moved?.(at); }

  $('plot').onpointermove = $('plot').onpointerdown = e => { if (!plot) return; const r = $('plot').getBoundingClientRect(); move(Math.min(plot.x1, Math.max(plot.x0, plot.x0 + (e.clientX - r.left - LEFT) / (r.width - LEFT - RIGHT) * (plot.x1 - plot.x0)))); };
  $('plot').onkeydown = e => {
    const x = plot?.lines[0]?.x;
    if (!x || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = at === null ? 0 : nearest(x, at), to = { ArrowRight: k + 1, ArrowUp: k + 1, ArrowLeft: k - 1, ArrowDown: k - 1, PageUp: k + 10, PageDown: k - 10, Home: 0, End: x.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault(); move(x[Math.max(0, Math.min(x.length - 1, to))]);
  };
  for (const i of root.querySelectorAll('input[name=view]')) i.onchange = () => choose(i.value);
  $('over').onchange = () => spectrum.run();
  $('sensors').onchange = () => { picked = null; choose(view); };
  $('shut').onclick = () => box.close();
  box.onclose = halt;
  new ResizeObserver(() => { if (box.open) paint(); }).observe($('plot').parentElement);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (box.open) paint(); });
  return { open, heard };
}
export { lab, save, element, several, largest, placesOf, distinct };

import { open, openSample, Recording, EegError } from './index.js';
import { lab } from './lab.js';

// <eeg-viewer>: the page around the engine. Blood decides what the lines are; this only loads, paints and listens.

const GUTTER = 118, AXIS = 42, ROW = 24, MM = 96 / 25.4, MOST = 64;
const STEPS = [1, 2, 3, 5, 7, 10, 15, 20, 30, 50, 70, 100, 200, 500];
const two = n => String(n).padStart(2, '0');
const clock = (s, digits = 0) => {
  const k = 10 ** digits, r = Math.round(s * k) / k, w = Math.floor(r);
  const t = `${Math.floor(w / 3600)}:${two(Math.floor(w / 60) % 60)}:${two(w % 60)}`;
  return digits ? t + (r - w).toFixed(digits).slice(1) : t;
};
export const nice = v => { const p = 10 ** Math.floor(Math.log10(v)); return [5, 2, 1].map(k => k * p).find(k => k <= v) ?? p; };
const amount = (v, unit) => unit === 'µV' && Math.abs(v) >= 1000 ? `${+(v / 1000).toPrecision(3)} mV` : `${+v.toPrecision(3)} ${unit}`;

/** Fit a canvas to its place at the screen's own sharpness, and clear it. */
export function canvas(c, w, h) {
  const k = devicePixelRatio || 1;
  if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) { c.width = Math.round(w * k); c.height = Math.round(h * k); c.style.width = `${w}px`; c.style.height = `${h}px`; }
  const g = c.getContext('2d');
  g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h); g.font = '12px system-ui, sans-serif'; g.textBaseline = 'middle';
  return g;
}
/** A file's name from its address, also when that holds a stray %. */
function nameOf(src) { const n = src.split(/[?#]/)[0].split('/').pop(); try { return decodeURIComponent(n); } catch { return n; } }

export class EegViewer extends HTMLElement {
  static observedAttributes = ['src'];
  #in = null; #src = null;
  connectedCallback() { this.#start(); if (this.getAttribute('src') !== this.#src) this.attributeChangedCallback(); }
  attributeChangedCallback() { this.#src = this.getAttribute('src'); if (this.isConnected && this.#src) this.#fetch(this.#src); }
  #start() {
    if (this.#in) return this.#in;
    if (!this.hasAttribute('tabindex')) this.tabIndex = 0;
    this.attachShadow({ mode: 'open' }).innerHTML = PAGE;
    return this.#in = mount(this, this.shadowRoot);
  }
  async #fetch(src) {
    const { show, fail } = this.#start();
    try {
      const got = await fetch(src);
      if (!got.ok) throw new EegError('not-found', `The recording could not be loaded (${got.status}).`);
      const blob = await got.blob();
      if (src === this.#src) await show(blob, nameOf(src));
    } catch (e) { if (src === this.#src) fail(e instanceof EegError ? e : new EegError('not-found', 'The recording could not be loaded.', e)); }
  }
  /** Show a File, a Blob, bytes or an opened recording. */
  open(source, name) { return this.#start().show(source, name); }
  /** Move the window to start at this many seconds. */
  goTo(seconds) { this.#start().go(seconds); }
}

/** Fill one viewer and wire it up. */
function mount(host, root) {
  const $ = id => root.getElementById(id);
  for (const s of STEPS) $('sens').add(new Option(`${s} µV/mm`, s, s === 10, s === 10));

  let rec = null;      // the open recording
  let turn = 0;        // counts opened files, so late answers for an old one are dropped
  let last = null;     // what is on screen, for the pointer

  const say = t => { $('say').textContent = t; $('say').hidden = !t; };
  const num = id => Number($(id).value);
  const look = () => ({ low: num('low'), high: num('high'), notch: num('notch') });

  async function show(source, name) {
    const mine = ++turn;
    say('');
    try {
      const r = source instanceof Recording ? source : await open(source);
      if (mine !== turn) return;
      if (!r.signals.length) throw new EegError('no-signals', 'This file holds only annotations, no signals.');
      // The usual channels first; triggers and the like only when there is nothing else.
      const best = r.signals.filter(c => c.kind !== 'other');
      const shown = new Set((best.length ? best : r.signals).slice(0, MOST));
      rec = { r, total: r.seconds, at: 0, shown, notes: [] };
      const [h, m, s] = r.time.split(/[.:]/).map(Number);
      rec.clock = [h, m, s].every(Number.isFinite) ? h * 3600 + m * 60 + s : null;
      for (const id of ['top', 'view', 'foot']) $(id).hidden = false;
      $('start').hidden = true;
      $('name').textContent = name || source.name || 'Recording';
      const rates = [...new Set(r.signals.map(c => +c.rate.toFixed(2)))];
      $('facts').textContent = `${r.format}, ${r.signals.length} channels, ${rates.length > 3 ? `${Math.min(...rates)} to ${Math.max(...rates)}` : rates.join(' / ')} Hz, ${clock(rec.total)}, recorded ${r.date} at ${r.time}`;
      if (r.cutShort) say('This file is shorter than its header says. Showing the part that is there.');
      montages(); channels(); marks(); draw();
      host.focus({ preventScroll: true });
      host.dispatchEvent(new CustomEvent('eeg-open', { detail: r }));
      // Annotations can sit anywhere, so the file is read once in the background.
      await r.notes(all => { if (mine !== turn) return false; rec.notes = all; marks(); draw(); });
      return r;
    } catch (e) {
      if (mine !== turn) return;
      say(e.message);
      host.dispatchEvent(new CustomEvent('eeg-error', { detail: e }));
    }
  }

  function marks() {
    const box = $('marks'), some = rec.notes.slice(0, 2000);
    box.replaceChildren(...some.map(n => {
      const b = document.createElement('button'), t = document.createElement('time'), s = document.createElement('span');
      t.textContent = clock(Math.floor(n.at)); s.textContent = n.text; b.append(t, s);
      b.onclick = () => go(n.at - num('win') / 4);
      return b;
    }));
    if (!some.length || rec.notes.length > some.length) {
      const p = document.createElement('div'); p.className = 'none';
      p.textContent = some.length ? `and ${rec.notes.length - some.length} more, shown in the traces` : 'None in this file.';
      box.append(p);
    }
    $('ticks').replaceChildren(...some.map(n => { const i = document.createElement('i'); i.style.left = `${100 * n.at / rec.total}%`; return i; }));
  }

  /** Offer the montages that this file has the electrodes for, and keep the last choice when it is still there. */
  function montages() {
    const m = $('montage'), was = m.value, { r } = rec, heads = r.signals.filter(c => c.kind === 'scalp');
    m.replaceChildren(new Option('As recorded', ''));
    if (heads.length > 1) m.add(new Option('Average reference', 'average'));
    if (r.ears.length) m.add(new Option('Linked ears', 'ears'));
    if (r.montages.longitudinal.length) m.add(new Option('Bipolar, longitudinal', 'longitudinal'));
    if (r.montages.transverse.length) m.add(new Option('Bipolar, transverse', 'transverse'));
    if (heads.length > 1) {
      const g = document.createElement('optgroup');
      g.label = 'Against one electrode';
      g.append(...heads.map(c => new Option(c.name, `at ${c.name}`)));
      m.append(g);
    }
    m.value = [...m.options].some(o => o.value === was) ? was : '';
  }
  /** What the choice means for the engine. A difference needs both of its electrodes ticked. */
  function montage() {
    const { r, shown } = rec, v = $('montage').value, ticked = r.signals.filter(c => shown.has(c));
    const pairs = r.montages[v];
    if (pairs) return { channels: [...pairs.filter(l => shown.has(l.plus) && shown.has(l.minus)), ...ticked.filter(c => c.kind !== 'scalp')] };
    return { channels: ticked, reference: v.startsWith('at ') ? r.signals.find(c => c.kind === 'scalp' && c.name === v.slice(3)) : v || undefined };
  }

  function channels() {
    $('channels').replaceChildren(...rec.r.signals.map(one => {
      const l = document.createElement('label'), c = document.createElement('input');
      c.type = 'checkbox'; c.checked = rec.shown.has(one);
      c.onchange = () => { c.checked ? rec.shown.add(one) : rec.shown.delete(one); draw(); };
      l.append(c, one.label || `Channel ${one.index + 1}`);
      return l;
    }));
  }

  function go(t) {
    if (!rec) return;
    rec.at = Math.max(0, Math.min(t, rec.total - num('win')));
    draw();
  }

  let busy = false, wanted = false;
  /** Draw the newest state. While one drawing is under way, any number of requests become one more. */
  async function draw() {
    if (busy) { wanted = true; return; }
    busy = true;
    try { do { wanted = false; await paint(); } while (wanted); }
    catch (e) { say(e.message); }
    finally { busy = false; }
  }

  async function paint() {
    const now = rec, win = num('win'), from = now.at, to = from + win, l = look();
    const { channels: chosen, reference } = montage();
    const w = $('body').clientWidth, wide = Math.max(50, w - GUTTER), columns = Math.round(wide);
    const got = await now.r.lines({ channels: chosen, reference, from, to, columns, ...l });
    if (now !== rec) return;
    const css = getComputedStyle(host), color = n => css.getPropertyValue(n).trim();
    const row = Math.max(ROW, $('body').clientHeight / Math.max(1, chosen.length)), h = Math.max(row * chosen.length, 1);
    const g = canvas($('traces'), w, h), x = t => GUTTER + (t - from) / win * wide;

    $('tip').hidden = true;
    // Time: a line per second, or per five or ten when they would crowd.
    const every = [0.2, 1, 5, 10].find(s => s * wide / win >= 60) ?? 10;
    const top = canvas($('axis'), w, AXIS);
    top.textAlign = 'center';
    for (let k = Math.ceil(from / every); k * every <= to; k++) {
      const at = x(k * every);
      g.strokeStyle = color('--grid'); g.beginPath(); g.moveTo(at, 0); g.lineTo(at, h); g.stroke();
      if (at < w - 26) { top.fillStyle = color('--soft'); top.fillText(clock(k * every, every < 1 ? 1 : 0), Math.max(at, GUTTER + 22), 32); }
    }
    top.strokeStyle = color('--line'); top.beginPath(); top.moveTo(0, AXIS - .5); top.lineTo(w, AXIS - .5); top.stroke();

    // Annotations: a line through all channels, the text above them.
    top.textAlign = 'left';
    let free = 0;
    for (const n of now.notes) {
      if (n.at + n.lasts < from || n.at > to) continue;
      const at = Math.max(x(n.at), GUTTER);
      if (n.lasts > 0) { g.fillStyle = color('--mark'); g.globalAlpha = .08; g.fillRect(at, 0, x(Math.min(n.at + n.lasts, to)) - at, h); g.globalAlpha = 1; }
      g.strokeStyle = color('--mark'); g.beginPath(); g.moveTo(at, 0); g.lineTo(at, h); g.stroke();
      if (at >= free) { top.fillStyle = color('--mark'); top.fillText(n.text, at + 3, 12); free = at + top.measureText(n.text).width + 14; }
    }

    // Traces. Head electrodes share the chosen sensitivity; everything else gets its own scale, written beside it.
    const perUv = MM / num('sens'), up = num('up');
    last = { from, win, wide, row, lines: [], up };
    got.lines.forEach((line, k) => {
      const c = line.channel, v = line.values, mid = (k + .5) * row;
      const eeg = c.kind === 'scalp' || c.kind === 'bipolar';
      let lo = Infinity, hi = -Infinity, sum = 0;
      for (const y of v) { lo = Math.min(lo, y); hi = Math.max(hi, y); sum += y; }
      // Without a low cut an electrode's constant offset would push it off the screen.
      const zero = !v.length ? 0 : eeg ? (l.low ? 0 : sum / v.length) : (lo + hi) / 2;
      const scale = eeg ? perUv : hi > lo ? .85 * row / (hi - lo) : 0;
      // Only head electrodes follow the negative-up custom.
      const y = q => mid - (eeg ? up : 1) * (q - zero) * scale;
      last.lines.push({ line, c });
      g.fillStyle = color('--ink'); g.textAlign = 'left';
      g.fillText((c.plus ? c.label : c.label.replace(/^EEG\s+/i, '')), 10, eeg || row < 30 ? mid : mid - 7, GUTTER - 20);
      if (!eeg && row >= 30 && v.length) { g.fillStyle = color('--soft'); g.fillText(`range ${amount(hi - lo, c.unit)}`, 10, mid + 8, GUTTER - 20); }
      if (!v.length) return;
      g.save(); g.beginPath(); g.rect(GUTTER, 0, wide, h); g.clip();
      g.strokeStyle = color('--ink'); g.lineWidth = 1; g.lineJoin = 'round'; g.beginPath();
      if (line.pairs) for (let i = 0; i < v.length; i += 2) { const at = GUTTER + i / 2 * line.step / win * wide; i ? g.lineTo(at, y(v[i])) : g.moveTo(at, y(v[i])); g.lineTo(at, y(v[i + 1])); }
      else for (let i = 0; i < v.length; i++) { const at = GUTTER + (line.start + i * line.step) / win * wide; i ? g.lineTo(at, y(v[i])) : g.moveTo(at, y(v[i])); }
      g.stroke(); g.restore();
    });

    // A bar of known height, so the size on this screen never has to be guessed.
    if (last.lines.some(o => o.c.kind === 'scalp' || o.c.kind === 'bipolar')) {
      const uv = nice(26 / perUv), px = uv * perUv;
      top.strokeStyle = top.fillStyle = color('--ink'); top.lineWidth = 2;
      top.beginPath(); top.moveTo(12, 21 - px / 2); top.lineTo(12, 21 + px / 2); top.stroke(); top.lineWidth = 1;
      top.fillText(`${uv} µV`, 20, 21);
    }
    const lone = 'The average reference needs at least two head electrodes on screen, so the traces are as recorded.';
    if (reference === 'average' && !got.electrodes) say(lone); else if ($('say').textContent === lone) say('');
    $('montage').title = reference === 'average' && got.electrodes ? `Average of the ${got.electrodes} electrodes shown` : '';
    const real = now.clock === null ? '' : ` (${clock((now.clock + from) % 86400)})`;
    $('where').textContent = `${clock(from)}${real}`;
    $('where').title = 'Time since the start (time of day)';
    $('thumb').style.left = `${100 * from / now.total}%`; $('thumb').style.width = `${Math.min(100, 100 * win / now.total)}%`;
    for (const [k, v] of [['min', 0], ['max', Math.round(now.total)], ['now', Math.round(from)], ['text', clock(from)]]) $('bar').setAttribute(`aria-value${k}`, v);
  }

  const bench = lab(host, root, () => ({ r: rec.r, notes: rec.notes, montage: montage(), from: rec.at, to: Math.min(rec.at + num('win'), rec.total) }));
  $('analyse').onclick = () => { if (rec) bench.open(); };
  const again = () => $('pick').click();
  $('open').onclick = $('again').onclick = again;
  $('pick').onchange = e => { const [file] = e.target.files; e.target.value = ''; if (file) show(file); };
  $('try').onclick = async () => show(await openSample(), 'Made-up example');
  for (const id of ['sens', 'low', 'high', 'notch', 'up', 'montage']) $(id).onchange = draw;
  $('win').onchange = () => go(rec.at);
  $('all').onclick = () => { rec.shown = new Set(rec.r.signals); channels(); draw(); };
  $('back').onclick = () => go(rec.at - num('win'));
  $('next').onclick = () => go(rec.at + num('win'));

  const jump = e => { const r = $('bar').getBoundingClientRect(); go((e.clientX - r.left) / r.width * rec.total - num('win') / 2); };
  $('bar').onpointerdown = e => { $('bar').setPointerCapture(e.pointerId); jump(e); };
  $('bar').onpointermove = e => { if (e.buttons) jump(e); };

  host.addEventListener('keydown', e => {
    if (!rec || $('lab').open || e.ctrlKey || e.metaKey || e.altKey || e.composedPath()[0].matches('select, input')) return;
    const win = num('win'), s = $('sens');
    const act = {
      ArrowRight: () => go(rec.at + win / 10), ArrowLeft: () => go(rec.at - win / 10),
      PageDown: () => go(rec.at + win), PageUp: () => go(rec.at - win), Home: () => go(0), End: () => go(rec.total),
      ArrowUp: () => { s.selectedIndex = Math.max(0, s.selectedIndex - 1); draw(); },
      ArrowDown: () => { s.selectedIndex = Math.min(STEPS.length - 1, s.selectedIndex + 1); draw(); },
    }[e.key];
    if (act) { e.preventDefault(); act(); }
  });

  $('traces').onpointermove = e => {
    const r = $('traces').getBoundingClientRect(), px = e.clientX - r.left - GUTTER;
    const o = last?.lines[Math.floor((e.clientY - r.top) / last.row)];
    if (!o || px < 0) { $('tip').hidden = true; return; }
    const t = px / last.wide * last.win, { line, c } = o;
    let i = Math.round((t - line.start) / line.step), v;
    if (line.pairs) { i = Math.floor(t / line.step); v = [line.values[2 * i], line.values[2 * i + 1]]; } else v = [line.values[i]];
    if (v[0] === undefined) { $('tip').hidden = true; return; }
    // Several samples can share one column of pixels: then say from where to where they go.
    const what = v.length > 1 && amount(v[0], c.unit) !== amount(v[1], c.unit) ? `${amount(v[0], c.unit)} to ${amount(v[1], c.unit)}` : amount(v[0], c.unit);
    $('tip').textContent = `${c.label}  ${what}  at ${clock(last.from + t, 2)}`;
    $('tip').hidden = false;
    const tip = $('tip').getBoundingClientRect();
    $('tip').style.left = `${Math.min(e.clientX + 14, innerWidth - tip.width - 8)}px`; $('tip').style.top = `${Math.max(4, e.clientY - 30)}px`;
  };
  $('traces').onpointerleave = () => { $('tip').hidden = true; };

  host.addEventListener('dragover', e => { e.preventDefault(); host.classList.add('drop'); });
  host.addEventListener('dragleave', e => { if (!host.contains(e.relatedTarget)) host.classList.remove('drop'); });
  host.addEventListener('drop', e => { e.preventDefault(); host.classList.remove('drop'); const [file] = e.dataTransfer.files; if (file) show(file); });
  new ResizeObserver(() => { if (rec) draw(); }).observe($('body'));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (rec && host.isConnected) draw(); });
  return { show, go, fail: e => { say(e.message); host.dispatchEvent(new CustomEvent('eeg-error', { detail: e })); } };
}

if (!customElements.get('eeg-viewer')) customElements.define('eeg-viewer', EegViewer);

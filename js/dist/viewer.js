/*! bleeg, MIT. Not for diagnosis. Contains Blood's standard library (MIT, Anomaly) and lines from 3Bloodicom (MIT, ThreeB); see NOTICE. */
import { open, openSample, Recording, EegError, BANDS } from './index.js';
const PAGE = "<style>:host { --paper: #fcfcfa; --side: #f3f3ef; --ink: #1b1e23; --soft: #5d636d; --line: #d9d9d3; --grid: #e6e6e0; --mark: #b3401f; --on: #1b1e23; color-scheme: light; }\n@media (prefers-color-scheme: dark) { :host { --paper: #16181b; --side: #1e2125; --ink: #e4e6e8; --soft: #9aa1aa; --line: #34383e; --grid: #272b30; --mark: #f0906c; --on: #e4e6e8; color-scheme: dark; } }\n* { box-sizing: border-box; }\n[hidden] { display: none !important; }\n:host { display: flex; flex-direction: column; min-height: 320px; container-type: inline-size; overflow: hidden; font: 14px/1.4 system-ui, sans-serif; text-align: left; color: var(--ink); background: var(--paper); }\nbutton, select { font: inherit; color: inherit; background: var(--paper); border: 1px solid var(--line); border-radius: 6px; padding: 5px 9px; min-height: 32px; }\nbutton { cursor: pointer; }\nbutton:hover, select:hover { border-color: var(--soft); }\nbutton.main { background: var(--on); color: var(--paper); border-color: var(--on); }\n:focus-visible, :host(:focus-visible) { outline: 2px solid var(--mark); outline-offset: 1px; }\nheader { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: end; padding: 10px 14px; background: var(--side); border-bottom: 1px solid var(--line); }\nheader label { display: grid; gap: 2px; font-size: 12px; color: var(--soft); }\nheader label select { font-size: 14px; color: var(--ink); }\n#name { font-weight: 600; overflow-wrap: anywhere; }\n#facts { color: var(--soft); font-size: 12px; font-variant-numeric: tabular-nums; }\n#file { flex: 1 1 180px; min-width: 0; }\n#say { padding: 8px 14px; border-bottom: 1px solid var(--line); color: var(--mark); }\nmain { flex: 1; display: flex; min-height: 0; }\n#left { flex: 1; min-width: 0; display: flex; flex-direction: column; }\n#body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; position: relative; }\ncanvas { display: block; }\naside { width: 230px; border-left: 1px solid var(--line); background: var(--side); display: flex; flex-direction: column; min-height: 0; }\naside section { display: flex; flex-direction: column; min-height: 0; flex: 1 1 50%; padding: 10px 0 0 14px; }\naside section + section { border-top: 1px solid var(--line); }\nh2 { font-size: 13px; margin: 0 0 6px; display: flex; justify-content: space-between; align-items: center; padding-right: 14px; }\nh2 button { font-size: 12px; font-weight: 400; min-height: 26px; padding: 2px 8px; }\n.list { overflow-y: auto; min-height: 0; padding: 0 14px 10px 0; }\n#marks button { display: flex; gap: 8px; width: 100%; text-align: left; border: 0; background: none; padding: 4px; min-height: 28px; border-radius: 4px; overflow-wrap: anywhere; }\n#marks button:hover { background: var(--paper); }\n#marks time { color: var(--soft); font-variant-numeric: tabular-nums; flex: none; }\n#channels label { display: flex; gap: 8px; padding: 3px 4px; align-items: baseline; }\n.none { color: var(--soft); font-size: 13px; }\nfooter { display: flex; gap: 8px; align-items: center; padding: 8px 14px; border-top: 1px solid var(--line); background: var(--side); }\n#where { font-variant-numeric: tabular-nums; min-width: 9.5em; }\n#bar { flex: 1; height: 32px; position: relative; border: 1px solid var(--line); border-radius: 6px; background: var(--paper); cursor: pointer; touch-action: none; overflow: hidden; }\n#thumb { position: absolute; top: 0; bottom: 0; background: var(--soft); opacity: .35; min-width: 4px; }\n#ticks i { position: absolute; bottom: 0; height: 40%; width: 1px; background: var(--mark); }\n#tip { position: fixed; pointer-events: none; background: var(--ink); color: var(--paper); border-radius: 5px; padding: 3px 8px; font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; z-index: 2; }\n#start { flex: 1; display: grid; place-content: center; justify-items: center; text-align: center; gap: 14px; padding: 24px; }\n#start h1 { font-size: 26px; margin: 0; }\n#start p { margin: 0; max-width: 46ch; color: var(--soft); }\n#start div { display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; }\n:host(.drop) { outline: 3px solid var(--mark); outline-offset: -3px; }\n@container (max-width: 760px) { aside { display: none; } }\ndialog { width: min(860px, 94vw); height: min(760px, 92vh); border: 1px solid var(--line); border-radius: 10px; padding: 16px 18px; background: var(--paper); color: var(--ink); }\ndialog[open] { display: flex; flex-direction: column; gap: 10px; }\ndialog::backdrop { background: rgb(0 0 0 / .45); }\n.labhead { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: end; }\n.labhead h1 { flex: 1; font-size: 18px; margin: 0; }\n.labhead label { display: grid; gap: 2px; font-size: 12px; color: var(--soft); }\n.labhead select { font-size: 14px; color: var(--ink); max-width: 300px; }\n.labplot { flex: none; min-width: 0; }\n.labnote { display: grid; gap: 2px; font-size: 12px; color: var(--soft); font-variant-numeric: tabular-nums; }\n#point { color: var(--mark); font-weight: 600; min-height: 1.4em; }\n.labtable { overflow: auto; min-height: 0; }\ntable { border-collapse: separate; border-spacing: 2px; width: 100%; font-variant-numeric: tabular-nums; }\nth { font-size: 12px; font-weight: 400; color: var(--soft); text-align: right; }\nth:first-child { text-align: left; }\nthead th { position: sticky; top: 0; background: var(--paper); padding: 4px 8px; }\ntd { text-align: right; padding: 3px 8px; border-radius: 3px; background: color-mix(in srgb, var(--mark) var(--much, 0%), var(--paper)); }\ntbody button { border: 0; background: none; min-height: 26px; padding: 2px 6px; font-size: 14px; color: var(--ink); }\ntr.on button { color: var(--mark); font-weight: 600; }\n<\/style><input id=\"pick\" type=\"file\" accept=\".edf,.bdf,.rec,.EDF,.BDF,.REC\" hidden>\n<header id=\"top\" hidden>\n  <div id=\"file\"><div id=\"name\"><\/div><div id=\"facts\"><\/div><\/div>\n  <label>Seconds shown<select id=\"win\"><option>2<option>5<option selected>10<option>15<option>20<option>30<option>60<\/select><\/label>\n  <label>Sensitivity<select id=\"sens\"><\/select><\/label>\n  <label>Low cut<select id=\"low\"><option value=\"0\">Off<option value=\"0.3\">0.3 Hz<option value=\"0.5\" selected>0.5 Hz<option value=\"1\">1 Hz<option value=\"5\">5 Hz<\/select><\/label>\n  <label>High cut<select id=\"high\"><option value=\"0\">Off<option value=\"15\">15 Hz<option value=\"30\">30 Hz<option value=\"40\">40 Hz<option value=\"70\" selected>70 Hz<\/select><\/label>\n  <label>Mains filter<select id=\"notch\"><option value=\"0\">Off<option value=\"50\" selected>50 Hz<option value=\"60\">60 Hz<\/select><\/label>\n  <label>Montage<select id=\"montage\"><\/select><\/label>\n  <label>Up means<select id=\"up\"><option value=\"-1\" selected>Negative<option value=\"1\">Positive<\/select><\/label>\n  <button id=\"analyse\">Spectrum<\/button>\n  <button id=\"again\">Open file<\/button>\n<\/header>\n<div id=\"say\" role=\"status\" hidden><\/div>\n<div id=\"start\">\n  <h1>EEG viewer<\/h1>\n  <p>Open an EDF, EDF+ or BDF recording, or drop one here. It is read on this computer and sent nowhere.<\/p>\n  <div><button class=\"main\" id=\"open\">Open a recording<\/button><button id=\"try\">Try a made-up example<\/button><\/div>\n  <p>For looking at data, not for diagnosis.<\/p>\n<\/div>\n<main id=\"view\" hidden>\n  <div id=\"left\"><canvas id=\"axis\"><\/canvas><div id=\"body\" tabindex=\"0\" aria-label=\"EEG traces\"><canvas id=\"traces\"><\/canvas><\/div><\/div>\n  <aside>\n    <section><h2>Annotations<\/h2><div class=\"list\" id=\"marks\"><\/div><\/section>\n    <section><h2>Channels <button id=\"all\">Show all<\/button><\/h2><div class=\"list\" id=\"channels\"><\/div><\/section>\n  <\/aside>\n<\/main>\n<footer id=\"foot\" hidden>\n  <button id=\"back\" title=\"Page Up\">Back<\/button><button id=\"next\" title=\"Page Down\">Next<\/button>\n  <span id=\"where\"><\/span>\n  <div id=\"bar\" role=\"slider\" tabindex=\"0\" aria-label=\"Position in the recording\"><div id=\"thumb\"><\/div><div id=\"ticks\"><\/div><\/div>\n<\/footer>\n<div id=\"tip\" hidden><\/div>\n<dialog id=\"lab\" aria-labelledby=\"labname\">\n  <div class=\"labhead\"><h1 id=\"labname\">Power spectrum<\/h1><label>Over<select id=\"over\"><\/select><\/label><button id=\"shut\">Close<\/button><\/div>\n  <div class=\"labplot\"><canvas id=\"plot\" role=\"img\" aria-label=\"Power per frequency, one line per channel; the table below has the numbers\"><\/canvas><\/div>\n  <div class=\"labnote\"><span id=\"point\"><\/span><span id=\"labsay\" role=\"status\"><\/span><\/div>\n  <div class=\"labtable\"><table id=\"bands\"><\/table><\/div>\n<\/dialog>\n";

// <eeg-viewer>: the page around the engine. Blood decides what the lines are; this only loads, paints and listens.

const GUTTER = 118, AXIS = 42, ROW = 24, MM = 96 / 25.4, MOST = 64;
const STEPS = [1, 2, 3, 5, 7, 10, 15, 20, 30, 50, 70, 100, 200, 500];
const two = n => String(n).padStart(2, '0');
const clock = (s, digits = 0) => {
  const k = 10 ** digits, r = Math.round(s * k) / k, w = Math.floor(r);
  const t = `${Math.floor(w / 3600)}:${two(Math.floor(w / 60) % 60)}:${two(w % 60)}`;
  return digits ? t + (r - w).toFixed(digits).slice(1) : t;
};
const nice = v => { const p = 10 ** Math.floor(Math.log10(v)); return [5, 2, 1].map(k => k * p).find(k => k <= v) ?? p; };
const amount = (v, unit) => unit === 'µV' && Math.abs(v) >= 1000 ? `${+(v / 1000).toPrecision(3)} mV` : `${+v.toPrecision(3)} ${unit}`;

/** Fit a canvas to its place at the screen's own sharpness, and clear it. */
function canvas(c, w, h) {
  const k = devicePixelRatio || 1;
  if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) { c.width = Math.round(w * k); c.height = Math.round(h * k); c.style.width = `${w}px`; c.style.height = `${h}px`; }
  const g = c.getContext('2d');
  g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h); g.font = '12px system-ui, sans-serif'; g.textBaseline = 'middle';
  return g;
}
/** A file's name from its address, also when that holds a stray %. */
function nameOf(src) { const n = src.split(/[?#]/)[0].split('/').pop(); try { return decodeURIComponent(n); } catch { return n; } }

class EegViewer extends HTMLElement {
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

export { EegViewer };

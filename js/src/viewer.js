import { open, Recording, EegError } from './index.js';
import { lab, several, save } from './lab.js';

// <eeg-viewer>: the page around the engine. Blood decides what the lines are; this only loads, paints and listens.

const GUTTER = 118, AXIS = 42, ROW = 24, MM = 96 / 25.4, MOST = 256;
/** What of a sensor's own unit is drawn as high as a microvolt. The engine's pictures use the same numbers. */
const PER_UV = { mag: 50, grad: 20 };
const isMeg = c => c.kind in PER_UV;
/** Electrodes, on the head or inside the skull, the differences of two, and MEG sensors. */
const isBrain = c => c.kind === 'scalp' || c.kind === 'contact' || c.kind === 'bipolar' || isMeg(c);
/** The kinds of channel in a MEG recording, in the order of their list. */
const GROUPS = [['mag', 'Magnetometer'], ['grad', 'Gradiometer'], ['scalp', 'Electrode'], ['', 'Other channel']];
const groupOf = c => GROUPS.find(([k]) => k === c.kind) ?? GROUPS[3];
const STEPS = [1, 2, 3, 5, 7, 10, 15, 20, 30, 50, 70, 100, 200, 500];
/** Real recordings to try things with. They are fetched only when somebody asks for one, so that the viewer stays small. */
const EXAMPLES = 'https://raw.githubusercontent.com/alexanderclemen/bleeg/main/examples/recordings/';
const TRY = {
  words: { name: 'Words that fit and words that don\'t', at: 44, look: { win: 10, sens: 7, low: 0.5, high: 30, notch: 60 },
    see: 'One person reads pairs of words, and half of the second words don\'t fit the first. Under Analyse, Average, compare the two at CPz: about 0.4 seconds after a word that doesn\'t fit, the voltage is more negative. This is the N400.',
    from: 'PURSUE N400, Couperus, Bukach and Reed', source: 'https://doi.org/10.18112/openneuro.ds007052.v1.1.2', licence: 'CC0', terms: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  seizure: { name: 'A seizure', at: 27, look: { win: 15, sens: 50, low: 0.5, high: 70, notch: 60 },
    see: 'An epileptic seizure from 0:00:30 to 0:02:25, marked by experts. Under Analyse, More, Time and frequency shows how it changes its rhythm.',
    from: 'CHB-MIT Scalp EEG Database, Guttag 2010, Shoeb 2009, PhysioNet', source: 'https://doi.org/10.13026/C2K01R', licence: 'ODC-BY 1.0', terms: 'https://opendatacommons.org/licenses/by/1-0/' },
  sleep: { name: 'Falling asleep', at: 2850, look: { win: 30, sens: 10, low: 0.3, high: 30, notch: 50 },
    see: 'From awake to the first REM sleep in 109 minutes, with the stages that an expert saw. Under Analyse, More, Sleep stages lets bleeg judge for itself.',
    from: 'Sleep-EDF Database Expanded, Kemp et al. 2000, PhysioNet', source: 'https://physionet.org/content/sleep-edfx/1.0.0/', licence: 'ODC-BY 1.0', terms: 'https://opendatacommons.org/licenses/by/1-0/' },
};
const two = n => String(n).padStart(2, '0');
const clock = (s, digits = 0) => {
  const k = 10 ** digits, r = Math.round(s * k) / k, w = Math.floor(r);
  const t = `${Math.floor(w / 3600)}:${two(Math.floor(w / 60) % 60)}:${two(w % 60)}`;
  return digits ? t + (r - w).toFixed(digits).slice(1) : t;
};
export const nice = v => { const p = 10 ** Math.floor(Math.log10(v)); return [5, 2, 1].map(k => k * p).find(k => k <= v) ?? p; };
const amount = (v, unit) => unit === 'µV' && Math.abs(v) >= 1000 ? `${+(v / 1000).toPrecision(3)} mV` : `${+v.toPrecision(3)} ${unit}`;

const pauseText = s => Number.isNaN(s) ? 'Pause of unknown length' : `Pause of ${s < .995 ? `${Math.round(s * 1000)} ms` : clock(s, Number.isInteger(+s.toFixed(2)) ? 0 : 2)}`;

/** Fit a canvas to its place at the screen's own sharpness, and clear it. */
export function canvas(c, w, h) {
  // Browsers paint nothing at all on a canvas that is too high.
  const k = Math.min(devicePixelRatio || 1, 32767 / h);
  if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) { c.width = Math.round(w * k); c.height = Math.round(h * k); c.style.width = `${w}px`; c.style.height = `${h}px`; }
  const g = c.getContext('2d');
  g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h); g.font = '12px system-ui, sans-serif'; g.textBaseline = 'middle';
  return g;
}
/** A table with the events of a recording. */
const isTable = f => /_events\.tsv$/i.test(f.name);
/** What somebody marked as bad by eye stands in a table that is named after the recording: night_bad.tsv for night.edf. */
export const isMarks = f => /_bad\.tsv$/i.test(f.name ?? '');
/** The files that were dropped, and for a folder, as CTF recordings are, those directly inside. */
async function dropped({ items, files }) {
  // Both lists are empty again after the first wait.
  const plain = [...files], entries = [...items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some(e => e.isDirectory)) return plain;
  const out = [], ask = (o, name) => new Promise((ok, no) => o[name](ok, no));
  for (const e of entries) {
    if (e.isFile) { out.push(await ask(e, 'file')); continue; }
    const reader = e.createReader();
    for (;;) {
      const some = await ask(reader, 'readEntries');
      if (!some.length) break;
      for (const one of some) if (one.isFile) out.push(await ask(one, 'file'));
    }
  }
  return out;
}
/** A file's name from its address, also when that holds a stray %. */
function nameOf(src) { const n = src.split(/[?#]/)[0].split('/').pop(); try { return decodeURIComponent(n); } catch { return n; } }

export class EegViewer extends HTMLElement {
  static observedAttributes = ['src'];
  #in = null; #src = null;
  connectedCallback() { this.#start(); if (this.getAttribute('src') !== this.#src) this.attributeChangedCallback(); }
  // An element that a script makes, or that the page's parser meets after the script, gets its src before it is in the page.
  attributeChangedCallback() { if (!this.isConnected) return; this.#src = this.getAttribute('src'); if (this.#src) this.#fetch(this.#src); }
  #start() {
    if (this.#in) return this.#in;
    if (!this.hasAttribute('tabindex')) this.tabIndex = 0;
    this.attachShadow({ mode: 'open' }).innerHTML = PAGE;
    return this.#in = mount(this, this.shadowRoot);
  }
  async #fetch(src) {
    const { show, fail, turns } = this.#start(), was = turns();
    // Another address was given meanwhile, or somebody opened a file, which stays.
    const late = () => src !== this.#src || turns() !== was;
    try {
      const got = await fetch(src);
      if (!got.ok) throw new EegError('not-found', `The recording could not be loaded (${got.status}).`);
      const blob = await got.blob();
      if (!late()) await show(blob, nameOf(src));
    } catch (e) { if (!late()) fail(e instanceof EegError ? e : new EegError('not-found', 'The recording could not be loaded.', e)); }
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
  /** One choice serves all kinds of sensors, so it says what it means for the first kind that is there. */
  function sensitivities(signals) {
    const kinds = Object.keys(PER_UV).filter(k => signals.some(c => c.kind === k)), unit = { mag: 'fT/mm', grad: 'fT/cm/mm' };
    for (const o of $('sens').options) {
      const all = [...kinds.map(k => `${o.value * PER_UV[k]} ${unit[k]}`), `${o.value} µV/mm`];
      o.textContent = all[0]; o.title = all.length > 1 ? all.join(', ') : '';
    }
  }

  let rec = null;      // the open recording
  let turn = 0;        // counts opened files, so late answers for an old one are dropped
  let last = null;     // what is on screen, for the pointer

  const say = t => { $('say').textContent = t; $('say').hidden = !t; };
  const num = id => Number($(id).value);
  const look = () => ({ low: num('low'), high: num('high'), notch: num('notch') });

  let own = null;      // the settings from before an example, which brings its own
  const set = look => { for (const [id, v] of Object.entries(look)) $(id).value = v; };
  async function example(key) {
    const mine = ++turn, e = TRY[key];
    say('Loading the example …');
    let blob;
    try {
      const got = await fetch(`${EXAMPLES}${key}.edf`);
      if (!got.ok) throw new Error(got.status);
      blob = await got.blob();
    } catch { if (mine === turn) say('The example could not be loaded. The examples come from the internet; your own recordings open without it.'); return; }
    if (mine === turn) await show(blob, e.name, e);
  }

  /** Marks that aren't saved would be lost with the recording. */
  const leave = () => !rec?.unsaved || confirm('The stretches that you marked as bad aren\'t saved. Go on without them?');
  /** The name for the table of marks, after the recording's own file or folder. */
  function tableName() {
    const files = [rec.r.source].flat().filter(f => !isTable(f) && !isMarks(f)), head = files.find(f => /\.(vhdr|res4|set|lay)$/i.test(f.name ?? '')) ?? files.find(f => /\.eeg$/i.test(f.name ?? '')) ?? files[0];
    return `${(rec.r.files?.[0] ?? head?.name ?? 'recording').replace(/(?<=.)\.[^.]*$/, '')}_bad.tsv`;
  }
  const table = () => new File([`onset\tduration\ttrial_type\n${rec.marks.map(n => `${n.at}\t${n.lasts}\t${n.text.replace(/[\t\r\n]/g, ' ')}\n`).join('')}`], tableName());
  /** Everything that was opened, with the marks as they are now, for analyses that read the files again. */
  const sources = () => { const all = [rec.r.source].flat(); return rec.marks.length || all.some(isMarks) ? [...all.filter(f => !isMarks(f)), ...rec.marks.length ? [table()] : []] : rec.r.source; };
  /** Put the marks among the annotations, and show both. */
  function marked(list) {
    rec.marks = list.sort((a, b) => a.at - b.at);
    rec.notes = [...rec.found, ...rec.marks].sort((a, b) => a.at - b.at);
    marks(); draw();
  }

  async function show(source, name, example) {
    const mine = ++turn;
    say('');
    try {
      const r = source instanceof Recording ? source : await open(source);
      if (mine !== turn) return;
      if (!r.signals.length) throw new EegError('no-signals', 'This file holds only annotations, no signals.');
      // The usual channels first; triggers and the like only when there is nothing else.
      const best = r.signals.filter(c => c.kind !== 'other' && !c.bad), meg = ['mag', 'grad'].map(k => best.filter(c => c.kind === k)).find(l => l.length);
      // Of MEG one kind of sensor at first, and all of it: a head map with a hole would mislead.
      const shown = new Set(meg ?? (best.length ? best : r.signals).slice(0, MOST));
      // `without` holds the components that are taken out of everything shown, or nothing.
      rec = { r, without: undefined, reading: true, total: r.seconds, at: 0, shown, notes: [], found: [], marks: r.marks.map(n => ({ ...n })), unsaved: false };
      cleaned(); $('lab').close();
      const [h, m, s] = r.time.split(/[.:]/).map(Number);
      rec.clock = !example && [h, m, s].every(Number.isFinite) ? h * 3600 + m * 60 + s : null;
      for (const id of ['top', 'view', 'foot']) $(id).hidden = false;
      $('start').hidden = true;
      const files = [source].flat().filter(f => !isTable(f) && !isMarks(f)), heads = files.filter(f => /\.(vhdr|res4|set)$/i.test(f.name));
      $('name').textContent = name || r.files?.[0] || (heads[0] ?? files.find(f => !/\.(eeg|vmrk)$/i.test(f.name)) ?? files[0]).name?.replace(/\.res4$/i, '') || 'Recording';
      const rates = [...new Set(r.signals.map(c => +c.rate.toFixed(2)))];
      $('facts').textContent = `${r.format}, ${r.signals.length} channels, ${rates.length > 3 ? `${Math.min(...rates)} to ${Math.max(...rates)}` : rates.join(' / ')} Hz, ${clock(rec.total)}${r.date && !example ? `, recorded ${r.date} at ${r.time}` : ''}`;
      if (r.cutShort) say('This file is shorter than its header says. Showing the part that is there.');
      else if (r.missing) say(`There are no annotations and no date, because they are in ${r.missing}. Open that file together with the others.`);
      else if (r.unused) say(r.unused);
      else if (r.shielded) say('Recorded with MaxShield, which distorts the signals. Run MaxFilter or MNE\'s Maxwell filter on the file before you trust what you see.');
      else if (r.continues) say(`This is only a part: the recording goes on in ${r.continues}. Open all of its files together.`);
      // These bring files along that nobody reads.
      else if (/^(Nihon|EGI)/.test(r.format)) ;
      else if (r.files ? files.length > r.files.length : files.length > 1 && heads.length !== 1) say(`Only ${$('name').textContent} is shown. Recordings are opened one at a time.`);
      // Inside the skull the waves are several times as large. A sensitivity that somebody chose stays.
      if (r.signals.some(c => c.kind === 'contact') && num('sens') === 10) $('sens').value = 50;
      if (own) { set(own); own = null; }
      if (example) { own = Object.fromEntries(Object.keys(example.look).map(id => [id, $(id).value])); set(example.look); rec.at = example.at; }
      $('about').hidden = !example;
      if (example) {
        $('see').textContent = example.see;
        $('source').textContent = example.from; $('source').href = example.source;
        $('terms').textContent = example.licence; $('terms').href = example.terms;
      }
      sensitivities(r.signals);
      const noise = r.projections.filter(p => !p.done);
      $('noisebox').hidden = !noise.length; $('noise').value = '1'; $('noise').title = noise.map(p => p.name).join(', ');
      montages(); channels(); marked(rec.marks);
      host.focus({ preventScroll: true });
      host.dispatchEvent(new CustomEvent('eeg-open', { detail: r }));
      // Annotations can sit anywhere, so the file is read once in the background.
      // A bad file opened meanwhile leaves this one on screen, so only another recording ends the reading.
      const now = rec;
      await r.notes(all => { if (rec !== now) return false; const own = new Set(r.marks.map(n => `${n.at} ${n.text}`)); rec.found = all.filter(n => !own.has(`${n.at} ${n.text}`)); marked(rec.marks); bench.heard(); });
      if (rec === now) { rec.reading = false; bench.heard(); }
      return r;
    } catch (e) {
      if (mine !== turn) return;
      say(e.message);
      host.dispatchEvent(new CustomEvent('eeg-error', { detail: e }));
    }
  }

  /** Pauses and annotations in the order of time. */
  const events = ({ r, notes }) => r.pauses.length ? [...r.pauses.map(p => ({ at: p.at, lasts: 0, text: pauseText(p.lasts), pause: true })), ...notes].sort((a, b) => a.at - b.at) : notes;

  function marks() {
    $('savemarks').hidden = !rec.unsaved;
    const all = events(rec), box = $('marks'), some = all.slice(0, 2000);
    box.replaceChildren(...some.map(n => {
      const b = document.createElement('button'), t = document.createElement('time'), s = document.createElement('span');
      t.textContent = clock(Math.floor(n.at)); s.textContent = n.text; b.append(t, s);
      b.onclick = () => go(n.at - num('win') / 4);
      if (!rec.marks.includes(n)) return b;
      const row = document.createElement('div'), off = document.createElement('button');
      row.className = 'mark'; off.textContent = '×'; off.title = 'Take this mark away'; off.setAttribute('aria-label', `Take away the mark at ${clock(n.at)}`);
      off.onclick = () => { rec.unsaved = true; marked(rec.marks.filter(m => m !== n)); };
      row.append(b, off);
      return row;
    }));
    if (!some.length || all.length > some.length) {
      const p = document.createElement('div'); p.className = 'none';
      p.textContent = some.length ? `and ${all.length - some.length} more, shown in the traces` : 'None in this file.';
      box.append(p);
    }
    // The list ends somewhere, but the bar must not look as if the annotations did.
    // The list ends somewhere, but the bar must not look as if the annotations did.
    $('ticks').replaceChildren(...[...new Set(all.map(n => Math.round(2000 * n.at / rec.total)))].map(k => { const i = document.createElement('i'); i.style.left = `${k / 20}%`; return i; }));
  }

  /** Offer the montages that this file has the electrodes for, and keep the last choice when it is still there. */
  function montages() {
    const m = $('montage'), was = m.value, { r } = rec, heads = r.signals.filter(c => c.kind === 'scalp' || c.kind === 'contact');
    m.replaceChildren(new Option('As recorded', ''));
    if (heads.length > 1) m.add(new Option('Average reference', 'average'));
    if (r.ears.length) m.add(new Option('Linked ears', 'ears'));
    if (r.montages.shafts.length) m.add(new Option('Bipolar, along each electrode', 'shafts'));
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
  function montage() { return { ...against(), projections: !$('noisebox').hidden && $('noise').value === '1' }; }
  function against() {
    const { r, shown } = rec, v = $('montage').value, ticked = r.signals.filter(c => shown.has(c));
    const pairs = r.montages[v], away = v === 'shafts' ? 'contact' : 'scalp';
    if (pairs) return { channels: [...pairs.filter(l => shown.has(l.plus) && shown.has(l.minus)), ...ticked.filter(c => c.kind !== away)] };
    // An electrode that isn't ticked may be a bad one, so it stays out of the average.
    if (v === 'average') {
      const enough = ['scalp', 'contact'].some(k => ticked.filter(c => c.kind === k).length > 1);
      return { channels: ticked, reference: enough ? 'average' : undefined, bad: r.signals.filter(c => !shown.has(c)), average: true };
    }
    return { channels: ticked, reference: v.startsWith('at ') ? r.signals.find(c => (c.kind === 'scalp' || c.kind === 'contact') && c.name === v.slice(3)) : v || undefined };
  }

  function channels() {
    const { signals } = rec.r, shafts = new Set(), meg = signals.some(isMeg);
    // MEG recordings mix hundreds of sensors, so each kind stands together and comes and goes as a whole.
    const all = meg ? GROUPS.flatMap(g => signals.filter(c => groupOf(c) === g)) : signals, partOf = c => meg ? groupOf(c)[1] : c.shaft;
    $('channels').replaceChildren(...all.flatMap(one => {
      const l = document.createElement('label'), c = document.createElement('input');
      c.type = 'checkbox'; c.checked = rec.shown.has(one);
      c.onchange = () => { c.checked ? rec.shown.add(one) : rec.shown.delete(one); draw(); };
      l.append(c, `${one.label || `Channel ${one.index + 1}`}${one.bad ? ' (bad)' : ''}`);
      const part = partOf(one);
      if (!part || shafts.has(part)) return [l];
      // A depth electrode or a grid comes and goes as a whole.
      shafts.add(part);
      const own = all.filter(o => partOf(o) === part), b = document.createElement('button');
      b.className = 'shaft'; b.textContent = meg ? several(own.length, part) : `${part}, ${several(own.length, 'contact')}`; b.title = meg ? 'Show or hide all of these but the bad ones' : 'Show or hide this electrode';
      b.onclick = () => { const on = own.some(o => rec.shown.has(o)); own.forEach(o => on ? rec.shown.delete(o) : o.bad || rec.shown.add(o)); const at = $('channels').scrollTop; channels(); $('channels').scrollTop = at; draw(); };
      return [b, l];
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
    const { channels: chosen, reference, bad, average, projections } = montage();
    const w = $('body').clientWidth, wide = Math.max(50, w - GUTTER), columns = Math.round(wide);
    const got = await now.r.lines({ without: now.without, channels: chosen, reference, bad, projections, from, to, columns, ...l });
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
    for (const n of events(now)) {
      if (n.at + n.lasts < from || n.at > to) continue;
      const at = Math.max(x(n.at), GUTTER);
      if (n.lasts > 0) { g.fillStyle = color('--mark'); g.globalAlpha = .08; g.fillRect(at, 0, x(Math.min(n.at + n.lasts, to)) - at, h); g.globalAlpha = 1; }
      const ink = color(n.pause ? '--ink' : '--mark');
      if (n.pause) { g.lineWidth = 2; g.setLineDash([6, 4]); }
      g.strokeStyle = ink; g.beginPath(); g.moveTo(at, 0); g.lineTo(at, h); g.stroke(); g.lineWidth = 1; g.setLineDash([]);
      if (at >= free) {
        // The text stands on a block of its colour, like a stamp.
        const long = top.measureText(n.text).width + 12;
        top.fillStyle = n.pause ? ink : color('--blood'); top.fillRect(at - .5, 3, long, 18);
        top.fillStyle = color(n.pause ? '--paper' : '--on'); top.fillText(n.text, at + 5.5, 12.5); free = at + long + 4;
      }
    }

    // Traces. Head electrodes share the chosen sensitivity; everything else gets its own scale, written beside it.
    const perUv = MM / num('sens'), up = num('up');
    last = { from, win, wide, row, lines: [], up };
    got.lines.forEach((line, k) => {
      const c = line.channel, v = line.values, mid = (k + .5) * row;
      const eeg = isBrain(c);
      let lo = Infinity, hi = -Infinity, sum = 0, known = 0;
      // BrainVision files can have gaps, whose values are no numbers.
      for (const y of v) if (!Number.isNaN(y)) { lo = Math.min(lo, y); hi = Math.max(hi, y); sum += y; known++; }
      // Without a low cut an electrode's constant offset would push it off the screen.
      const zero = !known ? 0 : eeg ? (l.low ? 0 : sum / known) : (lo + hi) / 2;
      const scale = eeg ? perUv / (PER_UV[c.kind] ?? 1) : hi > lo ? .85 * row / (hi - lo) : 0;
      // Only head electrodes follow the negative-up custom.
      const y = q => mid - (eeg && !isMeg(c) ? up : 1) * (q - zero) * scale;
      last.lines.push({ line, c });
      g.fillStyle = color('--ink'); g.textAlign = 'left';
      g.fillText((c.plus ? c.label : c.label.replace(/^(EEG|POL)\s+/i, '')), 10, eeg || row < 30 ? mid : mid - 7, GUTTER - 20);
      if (!eeg && row >= 30 && known) { g.fillStyle = color('--soft'); g.fillText(`range ${amount(hi - lo, c.unit)}`, 10, mid + 8, GUTTER - 20); }
      if (!v.length) return;
      if (!known) { g.fillStyle = color('--soft'); g.fillText(`Missing values${l.low || l.high || l.notch ? '; the filters spread them over the page' : ''}`, GUTTER + 8, mid); return; }
      g.save(); g.beginPath(); g.rect(GUTTER, 0, wide, h); g.clip();
      g.strokeStyle = color('--ink'); g.lineWidth = 1; g.lineJoin = 'round'; g.beginPath();
      let on = false;
      const to = (at, q) => { if (Number.isNaN(q)) { on = false; return; } on ? g.lineTo(at, y(q)) : g.moveTo(at, y(q)); on = true; };
      if (line.pairs) for (let i = 0; i < v.length; i += 2) { const at = GUTTER + i / 2 * line.step / win * wide; to(at, v[i]); to(at, v[i + 1]); }
      else for (let i = 0; i < v.length; i++) to(GUTTER + (line.start + i * line.step) / win * wide, v[i]);
      g.stroke(); g.restore();
    });

    // A bar of known height, so the size on this screen never has to be guessed.
    const units = new Map(last.lines.filter(o => isBrain(o.c)).map(o => [o.c.unit, PER_UV[o.c.kind] ?? 1]));
    // Only two fit beside the times.
    [...units].slice(0, 2).forEach(([unit, much], k) => {
      const uv = nice(26 * much / perUv), px = uv * perUv / much, left = units.size > 1 ? 6 + 56 * k : 12;
      top.strokeStyle = top.fillStyle = color('--ink'); top.lineWidth = 2;
      top.beginPath(); top.moveTo(left, 21 - px / 2); top.lineTo(left, 21 + px / 2); top.stroke(); top.lineWidth = 1;
      if (units.size === 1) return top.fillText(`${uv} ${unit}`, 20, 21);
      top.fillText(`${uv}`, left + 6, 14); top.fillText(unit, left + 6, 28);
    });
    const lone = 'The average reference needs at least two electrodes on screen, so the traces are as recorded.';
    if (average && !got.electrodes) say(lone); else if ($('say').textContent === lone) say('');
    $('montage').title = average && got.electrodes ? 'Average of the electrodes that are ticked' : '';
    // After a pause of unknown length nobody knows the time of day.
    const real = now.clock === null || Number.isNaN(now.r.pauses.findLast(p => p.at <= from)?.lasts) ? '' : ` (${clock((now.clock + now.r.elapsed(from)) % 86400)})`;
    $('where').textContent = `${clock(from)}${real}`;
    $('where').title = now.r.pauses.length ? 'Recorded time without the pauses (time of day)' : 'Time since the start (time of day)';
    $('thumb').style.left = `${100 * from / now.total}%`; $('thumb').style.width = `${Math.min(100, 100 * win / now.total)}%`;
    for (const [k, v] of [['min', 0], ['max', Math.round(now.total)], ['now', Math.round(from)], ['text', clock(from)]]) $('bar').setAttribute(`aria-value${k}`, v);
  }

  /** Say above the traces when they aren't as recorded. */
  function cleaned() {
    const n = rec.without?.components.length;
    $('cleaned').hidden = !n;
    $('cleanedsay').textContent = n ? `${several(n, 'component')} removed` : '';
  }
  function remove(without) { rec.without = without; cleaned(); draw(); }
  const bench = lab(host, root, () => ({ r: rec.r, source: sources(), without: rec.without, ticked: rec.r.signals.filter(c => rec.shown.has(c)), notes: rec.notes, reading: rec.reading, montage: montage(), look: look(), up: num('up'), from: rec.at, to: Math.min(rec.at + num('win'), rec.total) }), remove);
  $('uncleaned').onclick = () => { remove(undefined); $('analyse').focus(); };
  $('analyse').onclick = () => { if (rec) bench.open(); };
  const again = () => $('pick').click();
  $('open').onclick = $('again').onclick = again;
  $('pick').onchange = e => { const files = [...e.target.files]; e.target.value = ''; if (files.length && leave()) show(files); };
  for (const b of root.querySelectorAll('[data-example]')) b.onclick = () => leave() && example(b.dataset.example);
  for (const id of ['sens', 'low', 'high', 'notch', 'up', 'montage', 'noise']) $(id).onchange = draw;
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

  // Marking what is bad: with the button down or Shift held, drag over the traces.
  let from = null;
  const marking = e => e.shiftKey || $('mark').getAttribute('aria-pressed') === 'true';
  $('mark').onclick = () => { const on = $('mark').getAttribute('aria-pressed') !== 'true'; $('mark').setAttribute('aria-pressed', on); $('traces').classList.toggle('marking', on); };
  const timeAt = e => Math.max(0, Math.min(rec.total, last.from + Math.max(0, Math.min(1, (e.clientX - $('traces').getBoundingClientRect().left - GUTTER) / last.wide)) * last.win));
  const pull = e => { const x = t => GUTTER + (t - last.from) / last.win * last.wide, [a, b] = [from, timeAt(e)].sort((p, q) => p - q); $('pull').hidden = false; $('pull').style.left = `${x(a)}px`; $('pull').style.width = `${x(b) - x(a)}px`; $('pull').style.height = $('traces').style.height; return [a, b]; };
  const letGo = () => { from = null; $('pull').hidden = true; };
  $('traces').onpointerdown = e => { if (e.button || !last || !marking(e)) return; e.preventDefault(); host.focus({ preventScroll: true }); $('traces').setPointerCapture(e.pointerId); from = timeAt(e); $('tip').hidden = true; };
  $('traces').onpointerup = e => {
    if (from === null) return;
    const [a, b] = pull(e).map(t => Math.round(t * 1000) / 1000);
    letGo();
    // A click without a pull marks nothing.
    if (b - a < last.win / last.wide * 3) return;
    rec.unsaved = true; marked([...rec.marks, { at: a, lasts: Math.round((b - a) * 1000) / 1000, text: 'bad' }]);
  };
  $('traces').onpointercancel = letGo;
  $('savemarks').onclick = () => { const f = table(); save(f.name, f, 'text/tab-separated-values'); rec.unsaved = false; marks(); say(`Put ${f.name} beside the recording, and bleeg leaves out what it marks. To go on marking, open both files together.`); };
  addEventListener('beforeunload', e => { if (rec?.unsaved && host.isConnected) e.preventDefault(); });

  $('traces').onpointermove = e => {
    if (from !== null) return void pull(e);
    const r = $('traces').getBoundingClientRect(), px = e.clientX - r.left - GUTTER;
    const o = last?.lines[Math.floor((e.clientY - r.top) / last.row)];
    if (!o || px < 0) { $('tip').hidden = true; return; }
    const t = px / last.wide * last.win, { line, c } = o;
    let i = Math.round((t - line.start) / line.step), v;
    if (line.pairs) { i = Math.floor(t / line.step); v = [line.values[2 * i], line.values[2 * i + 1]]; } else v = [line.values[i]];
    if (v[0] === undefined || v.some(Number.isNaN)) { $('tip').hidden = true; return; }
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
  host.addEventListener('drop', e => { e.preventDefault(); host.classList.remove('drop'); dropped(e.dataTransfer).then(files => { if (files.length && leave()) show(files); }); });
  new ResizeObserver(() => { if (rec) draw(); }).observe($('body'));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (rec && host.isConnected) draw(); });
  return { show, go, turns: () => turn, fail: e => { say(e.message); host.dispatchEvent(new CustomEvent('eeg-error', { detail: e })); } };
}

if (!customElements.get('eeg-viewer')) customElements.define('eeg-viewer', EegViewer);

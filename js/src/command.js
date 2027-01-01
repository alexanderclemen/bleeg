import { element, save } from './lab.js';
import { isMarks } from './viewer.js';

// The command line inside the page: the same Blood program as in the terminal, given the opened files. It runs in the worker,
// where files can be read piece by piece, and draws the pictures itself.

/** Run a command in the worker. It uses nothing from around it, because the worker gets it as text. */
async function perform({ module, source, main, words }) {
  const files = [source].flat().map(f => ({ name: (f.name ?? 'recording.edf').replaceAll('\n', ' '), blob: f instanceof Blob ? f : new Blob([f]) }));
  // Only workers can read a part of a file at once. In a page that forbids them everything is read before.
  const reader = typeof FileReaderSync === 'undefined' ? null : new FileReaderSync();
  if (!reader) for (const f of files) f.bytes = new Uint8Array(await f.blob.arrayBuffer());
  const texts = new TextDecoder(), out = [];
  let x = null, said = '';
  const at = (p, n) => new Uint8Array(x.memory.buffer, p >>> 0, n >>> 0), text = (p, n) => texts.decode(at(p, n));
  const env = {
    page_find(p, n) {
      const path = text(p, n), name = path.split('/').pop();
      if (path === 'recording.ds' || path === 'recording.mff') return -2;
      const k = files.findIndex(f => f.name === name);
      return k < 0 ? files.findIndex(f => f.name.toLowerCase() === name.toLowerCase()) : k;
    },
    page_size: k => files[k].blob.size,
    page_read(k, from, p, n) {
      const got = reader ? new Uint8Array(reader.readAsArrayBuffer(files[k].blob.slice(from, from + n))) : files[k].bytes.subarray(from, from + n);
      at(p, n).set(got); return got.length;
    },
    page_names(_p, _n, p, n) { const all = new TextEncoder().encode(files.map(f => f.name).join('\n')); if (all.length <= n >>> 0) at(p, n).set(all); return all.length; },
    page_write(p, n, q, m) { out.push({ name: text(p, n), bytes: at(q, m).slice() }); },
    page_say(p, n) { said += text(p, n); },
  };
  x = (await WebAssembly.instantiate(module, { env })).exports;
  x.__wasm_call_ctors?.();
  const folder = files.some(f => /\.res4$/i.test(f.name)) ? 'recording.ds' : files.some(f => f.name === 'signal1.bin') ? 'recording.mff' : '', path = folder ? folder : `opened/${files[main].name}`;
  const all = new TextEncoder().encode([words[0], path, ...words.slice(1)].join('\n')), p = x.blood_alloc(all.length, 16) >>> 0;
  at(p, all.length).set(all);
  let code;
  try { code = x.eeg_command(p, all.length); } catch (e) { throw new Error(e instanceof RangeError || /memory/i.test(e.message) ? 'This is too much for the browser. Take a shorter part, or the command line.' : 'The analysis stopped unexpectedly.', { cause: e }); }
  said = said.replaceAll(`${path}: `, '').replaceAll('opened/', '').trim().replace(/^[a-z](?=[a-z]* )/gm, c => c.toUpperCase());
  if (code) throw new Error(said || 'The analysis failed.');
  return { said, out };
}

let compiled = null;
const program = () => compiled ??= (async () => WebAssembly.compile(await new Response(new Blob([Uint8Array.from(atob(COMMAND), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()))().catch(e => { compiled = null; throw e; });

/** What each choice asks for besides the channels, what it says about itself, and which files it can write. */
const TASKS = {
  rhythms: { fields: ['span'], save: ['csv'], about: 'Takes the spectrum apart into a background that falls steadily and the rhythms that rise above it. Give it a minute or more.' },
  timefreq: { fields: ['span', 'around', 'epoch'], save: ['csv'], about: 'Shows the strength of all frequencies over time, or how it changes around an annotation.' },
  connect: { fields: ['span', 'around', 'epoch'], save: ['csv'], about: 'Finds channels that go together with a delay, beyond luck and beyond what spreads through the head. It takes a few minutes of recording to find much.' },
  decode: { fields: ['around', 'versus', 'epoch', 'band'], save: ['csv'], about: 'Finds out whether single trials tell two annotations apart, and when. It takes ten trials of each, better thirty or more.' },
  microstates: { fields: ['span'], save: ['csv'], about: 'Finds the four patterns over the head that take turns at rest, each for a moment. It takes 8 or more electrodes, better 20, and a minute or more without blinks.' },
  sleep: { fields: [], save: ['csv', 'edf'], about: 'Gives every half minute of a whole night its stage. It picks the channels by their names. No replacement for an expert.' },
  repair: { fields: [], save: ['csv', 'copy'], about: 'Tells which electrodes on the head look broken. The copy has them made up from the others.' },
};
const SAVE = { csv: 'Save table', edf: 'Save annotations', copy: 'Save repaired copy' };

function commandView(lab) {
  const { $, root, now, say, run, clear, texts, offer, lines } = lab;
  let shown = null, address = null, broken = true;
  const task = () => $('task').value, number = id => Number($(id).value);

  /** The recording's own file among those that were opened. */
  function main() {
    const { r } = now(), files = [r.source].flat(), first = files.findIndex(f => f.name && f.name === r.files?.[0]), head = files.findIndex(f => /\.vhdr$/i.test(f.name));
    return Math.max(0, first >= 0 ? first : head >= 0 ? head : files.findIndex(f => !/_events\.tsv$/i.test(f.name) && !isMarks(f)));
  }
  /** The choice of channels and reference in the viewer, in the words of the command line. */
  function channels() {
    const { montage } = now(), out = ['--channels', lines().map(c => c.plus ? c.label : c.index + 1).join(',')], { reference, bad, projections } = montage;
    if (reference) out.push('--reference', reference.name ?? reference);
    if (bad?.length) out.push('--bad', bad.filter(c => c.kind !== 'other').map(c => c.label.trim()).join(','));
    if (projections) out.push('--projections');
    return out.flatMap((w, i) => w === '' ? [] : out[i + 1] === '' ? [] : [w]);
  }
  /** The format of a copy: that of the recording if it can be written, or else BrainVision. */
  const copyAs = () => { const { format } = now().r; return /^BDF/.test(format) ? 'bdf' : /^EDF/.test(format) ? 'edf' : 'vhdr'; };
  /** The words of the chosen command, for a result with this ending. */
  function words(ending) {
    const t = task(), { from, to, look } = now(), out = [t, `${ending === copyAs() ? 'repaired' : 'result'}.${ending}`], span = $('span').value, around = $('around').value.slice(3), versus = $('against').value.slice(3), fields = TASKS[t].fields;
    if (t === 'sleep' || t === 'repair') return out;
    out.push(...channels());
    const events = fields.includes('around') && around;
    if (events) out.push('--events', t === 'decode' ? `${around},${versus}` : around, '--before', number('early'), '--after', number('late'));
    else if (span === 'page') out.push('--from', from, '--seconds', to - from);
    else if (span === 'each') out.push('--each-note');
    else if (span.startsWith('at ')) out.push('--during', span.slice(3));
    if (t === 'decode' && $('rhythm').value) out.push('--power', $('rhythm').value);
    else if (t === 'decode') for (const k of ['low', 'high', 'notch']) if (look[k]) out.push(`--${k}`, look[k]);
    return out;
  }
  const command = async (ask, ending) => ask('command', { module: await program(), main: main(), words: words(ending).map(String) });

  function fields() {
    const t = task(), some = texts(), own = TASKS[t].fields, none = t === 'decode' && some.length < 2;
    offer($('span'), [new Option('Whole recording', 'all'), new Option('This page', 'page'), ...(some.length && t !== 'timefreq' ? [new Option('Every annotation text by itself', 'each')] : [])], t === 'timefreq' ? [] : some);
    offer($('around'), t === 'decode' ? [] : [new Option('No annotation', '')], some);
    offer($('against'), [], some);
    if ($('against').value === $('around').value && some.length > 1) $('against').selectedIndex = $('around').selectedIndex ? 0 : 1;
    const events = own.includes('around') && $('around').value !== '';
    for (const l of root.querySelectorAll('[data-field]')) l.hidden = !own.includes(l.dataset.field) || l.dataset.field === 'span' && events || l.dataset.field === 'epoch' && !events;
    $('go').disabled = none;
    for (const b of root.querySelectorAll('[data-save]')) { b.hidden = !TASKS[t].save.includes(b.dataset.save) || !shown || b.dataset.save === 'copy' && !broken; b.textContent = SAVE[b.dataset.save]; }
    $('savepicture').hidden = !shown?.picture;
    return none ? 'This needs two different annotations.' : now().reading ? 'The annotations are still being read …' : '';
  }
  function reset() {
    clear(); shown = null; $('result').replaceChildren();
    if (address) { URL.revokeObjectURL(address); address = null; }
    say(fields() || `${TASKS[task()].about}${now().without ? ' It uses the recording as it is, without taking the components out.' : ''}`);
  }
  /** A table as it was written, for the eyes. */
  function lay(text) {
    const rows = text.trim().split('\n').map(l => [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].slice(0, l.endsWith(',') ? undefined : -1).map(m => m[1].replace(/^"|"$/g, '').replaceAll('""', '"'))), head = element('thead'), body = element('tbody'), top = element('tr');
    top.append(...rows[0].map(t => element('th', t, { scope: 'col' }))); head.append(top);
    for (const [first, ...rest] of rows.slice(1)) { const tr = element('tr'); tr.append(element('th', first, { scope: 'row' }), ...rest.map(t => element('td', t !== '' && Number.isFinite(+t) ? `${+(+t).toPrecision(4)}` : t))); body.append(tr); }
    $('table').replaceChildren(element('caption', 'Result'), head, body);
  }
  function start() {
    reset();
    const t = task(), ending = t === 'repair' ? 'csv' : 'svg';
    if (t !== 'sleep' && t !== 'repair' && !lines().length) return say('No voltages are on screen.');
    if (now().reading) return say('The annotations are still being read …');
    run(ask => command(ask, ending), ({ said, out }) => {
      const text = new TextDecoder().decode(out[0].bytes);
      shown = { picture: ending === 'svg' ? out[0].bytes : null };
      if (shown.picture) {
        address = URL.createObjectURL(new Blob([out[0].bytes], { type: 'image/svg+xml' }));
        $('result').replaceChildren(element('img', undefined, { src: address, alt: $('task').selectedOptions[0].text }));
      } else lay(text);
      broken = t !== 'repair' || !/^No electrode looks broken/.test(said); fields(); say(said || (t === 'rhythms' ? 'Dashed: the background. Blue: rhythms, with their middle in Hz.' : ''));
    }, () => { fields(); });
  }
  function keep(what) {
    const copy = what === 'copy', ending = copy ? copyAs() : what;
    // The picture stays while the other file is made.
    run(ask => command(ask, ending), ({ said, out }) => { for (const { name, bytes } of out) save(copy ? name.split('/').pop() : `${task()}.${ending}`, bytes, ending === 'csv' ? 'text/csv' : undefined); say(said || 'Saved.'); });
  }

  $('task').onchange = reset;
  for (const id of ['span', 'around', 'against', 'early', 'late', 'rhythm']) $(id).onchange = reset;
  $('go').onclick = start;
  $('savepicture').onclick = () => save(`${task()}.svg`, shown.picture, 'image/svg+xml');
  for (const b of root.querySelectorAll('[data-save]')) b.onclick = () => keep(b.dataset.save);
  return { show() {}, run: reset, heard() { if (!shown && !$('lab').hasAttribute('aria-busy')) reset(); }, forget() { shown = null; } };
}
export { commandView, perform };

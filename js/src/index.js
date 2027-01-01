import { boot, EegError, lookOf, unitOf } from './engine.js';
import { gather, across } from './brainvision.js';
import { fromBlocks, rowOf } from './meg.js';
import { cutEpochs, averageEpochs, windowsOfTrials } from './epochs.js';
import { takeApart } from './ica.js';
import { keep } from './keep.js';

/** Start the engine. `open` does this by itself. */
export async function load() { await boot(); }

/** Open a recording from a File, a Blob or bytes, or from a list with the files of a BrainVision, EEGLAB, CTF or divided FIF recording, and the table with its events (BIDS `events.tsv`). Only the parts that are needed are read. */
export async function open(source) {
  const engine = await boot(), { blob, start, facts: more, table, marks } = await gather(engine, source);
  const facts = { ...JSON.parse(engine.text('eeg_open', start, blob.size)), ...more }, head = more ? start : start.slice(0, facts.header);
  const clock = facts.interrupted ? await clockOf(engine, blob, head, facts) : facts.pauses ? Float64Array.from([facts.begin, ...facts.pauses.flat()], v => v ?? NaN) : facts.blocks.length ? Float64Array.from([facts.begun, ...facts.stops.flat()], v => v ?? NaN) : null;
  const whole = clock && !facts.blocks.length ? await bytesOf(new Blob(more ? [head, '\0bleeg pauses\0', clock] : [head, clock])) : head;
  const recording = new Recording(engine, blob, whole, facts, clock, table && await eventsOf(engine, whole, blob.size, table), marks && await marksIn(engine, whole, blob.size, marks));
  /** What was opened, to open it once more somewhere else, such as in a worker. */
  recording.source = source;
  return recording;
}

/** The events of a table, or why it can't be used. One without events takes nothing away. */
async function eventsOf(engine, head, size, { name, blob }) {
  try {
    if (!blob) throw new EegError('not-events', 'Its name belongs to another recording.');
    if (blob.size > 1 << 26) throw new EegError('not-events', 'This table is too long.');
    const notes = JSON.parse(engine.text('eeg_event_table', head, size, await bytesOf(blob, 0, blob.size)));
    return notes.length ? { name, notes: notes.sort((a, b) => a.at - b.at) } : undefined;
  } catch (e) { if (!(e instanceof EegError)) throw e; return { unused: `${name} isn't used. ${e.message}` }; }
}

/** What somebody marked as bad by eye. A table that can't be read is an error, because what it marks would be taken for good. */
async function marksIn(engine, head, size, table) {
  const { notes = [], unused } = await eventsOf(engine, head, size, table) ?? {};
  if (unused) throw new EegError('not-events', unused);
  return notes.map(n => ({ ...n, text: /^\s*bad/i.test(n.text) ? n.text : `bad ${n.text}` }));
}

/**
 * What the engine wants behind the header of an interrupted recording: when the first record starts, and three numbers
 * per pause. Every record tells its own start, so the whole file is read once.
 */
async function clockOf(engine, blob, head, facts) {
  const starts = new Float64Array(facts.records);
  let at = 0;
  for await (const part of piecesOf(blob, facts)) {
    const n = part.length / facts.size;
    engine.call('eeg_starts', head, blob.size, part, { out: starts.subarray(at, at + n) });
    at += n;
  }
  return engine.sized(Float64Array, 1 << 10, 'eeg_pauses', head, blob.size, starts).slice();
}

/** A made-up recording to try things with. No person was measured. */
export async function openSample() {
  return open((await boot()).sized(Uint8Array, 0, 'eeg_sample'));
}

/** The largest header that the engine accepts, with 8192 channels. */
export const MOST_HEADER = 256 * 8193;
export const bytesOf = async (blob, a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());
/** Whole records, a few megabytes at a time. */
async function* piecesOf(blob, { header, size, records }) {
  const step = Math.max(1, Math.floor((8 << 20) / size));
  for (let a = 0; a < records; a += step) yield await bytesOf(blob, header + a * size, header + Math.min(a + step, records) * size);
}
const NOTHING = 0xffffffff;
/** fT/cm as (fT/cm)². */
const squared = unit => unit.includes('/') ? `(${unit})²` : `${unit}²`;
const json = v => new TextEncoder().encode(JSON.stringify(v));
/** The usual bands with their edges in Hz. A band holds its lower edge and not its upper one. */
export const BANDS = { delta: [1, 4], theta: [4, 8], alpha: [8, 13], beta: [13, 30], gamma: [30, 45] };

/** The power of a spectrum from one frequency up to, not including, another, in µV²: bandPower(s, 70, 150) for high gamma. */
export function bandPower({ hz, power }, low, high) {
  let sum = 0;
  for (let k = 0; k < hz.length; k++) if (hz[k] >= low - 1e-6 && hz[k] < high - 1e-6) sum += power[k];
  return high > low && high <= hz.at(-1) + 1e-6 ? sum * hz[1] : NaN;
}

const pairs = list => Array.from({ length: list.length / 2 }, (_, i) => [list[2 * i], list[2 * i + 1]]);
/** Several arrays of one length behind each other. */
function flat(list) { const n = list[0].length, out = new Float64Array(n * list.length); list.forEach((v, i) => out.set(v, i * n)); return out; }

export class Recording {
  #engine; #blob; #head; #facts; #held = null; #base = null; #codes = null; #table = null; #jumps = [];
  constructor(engine, blob, head, facts, clock, table, marks = []) {
    this.#engine = engine; this.#table = table?.notes ?? null; this.#blob = blob; this.#facts = facts; this.#head = head;
    this.format = facts.format; this.date = facts.date; this.time = facts.time; this.cutShort = facts.short; this.missing = facts.missing;
    /** Of a divided FIF recording the next file, when it wasn't given: then this is only the part before it. */
    this.continues = facts.continues;
    /** The names of the files that make up a FIF recording, in their order. */
    this.files = facts.files;
    /** Recorded with MaxShield, which distorts the signals until MaxFilter or the like has been at them. */
    this.shielded = facts.shielded;
    /** Patterns of outside noise that a MEG recording describes, to take out with `projections: true`; `done` when the file is without them already. */
    this.projections = facts.projections;
    /** The name of the table from which the annotations come, if they do, or why one that was given isn't used. */
    this.events = table?.name; this.unused = table?.unused;
    /** What the table of marks calls bad, which is among the annotations too. */
    this.marks = marks;
    this.seconds = facts.records * facts.span;
    this.channels = facts.channels.map((c, index) => ({ index, ...c, place: c.place.length ? { x: c.place[0], y: c.place[1], z: c.place[2] } : null }));
    /** The channel whose codes mark the events of an EDF, BDF or MEG recording, such as BioSemi's Status. */
    this.trigger = facts.trigger === null ? undefined : this.channels[facts.trigger];
    /** The channels that hold signals and not annotations. */
    this.signals = this.channels.filter(c => c.kind !== 'notes');
    const lines = pairs => pairs.map(([a, b]) => this.#difference(a, b));
    /** Bipolar montages as lines to give as `channels`; empty when the file doesn't have the electrodes. */
    this.montages = { longitudinal: lines(facts.longitudinal), transverse: lines(facts.transverse), shafts: lines(facts.shafts) };
    /** Both ear or mastoid electrodes, or none. */
    this.ears = facts.ears.map(i => this.channels[i]);
    // Where true time and recorded time part: from `at` on, `start` is the true time.
    this.#jumps = [{ at: 0, start: clock?.[0] ?? 0 }];
    /** Where an interrupted recording stood still: { at, lasts }, `at` in recorded time like all times here. */
    this.pauses = [];
    for (let i = 1; i < clock?.length; i += 3) {
      const at = clock[i] * facts.span;
      this.#jumps.push({ at, start: clock[i + 2] });
      this.pauses.push({ at, lasts: clock[i + 1] });
    }
  }

  /** The continuous runs between the pauses as pairs of start and end, in seconds or, with a sample rate, in samples. */
  runs(rate) {
    const edges = [...this.#jumps.map(j => j.at), this.seconds].map(t => rate ? Math.round(t * rate) : t);
    return edges.slice(1).map((b, i) => [edges[i], b]);
  }
  /** Seconds that had really passed at a recorded time since the start time in the header; at a pause, after it. */
  elapsed(t) { const j = this.#jumps.findLast(j => j.at <= t) ?? this.#jumps[0]; return j.start + (t - j.at); }

  #records(first, count) { const { header, size } = this.#facts; if (this.#facts.blocks.length) return fromBlocks(this.#blob, this.#facts, first, count); if (this.#facts.across) return bytesOf(across(this.#blob, this.#facts, first, count)); return bytesOf(this.#blob, header + first * size, header + (first + count) * size); }
  #difference(a, b) { const plus = this.channels[a], minus = this.channels[b]; return { label: `${plus.name}-${minus.name}`, name: `${plus.name}-${minus.name}`, unit: plus.unit, kind: 'bipolar', rate: plus.rate, plus, minus }; }
  /** A line from what the caller names: a channel or a difference, its index, or its name. */
  #line(which) {
    if (typeof which === 'object') return which;
    if (typeof which === 'string') {
      const out = new Uint32Array(2);
      if (this.#engine.call('eeg_find', this.#head, this.#blob.size, new TextEncoder().encode(which), { out })) return out[1] === NOTHING ? this.channels[out[0]] : this.#difference(out[0], out[1]);
    }
    return this.channels[which];
  }
  /** Names as the caller gives them, where "mag", "grad" and "eeg" stand for all good channels of a kind. */
  #named(channels) {
    return channels.flatMap(c => {
      const kind = { mag: 'mag', grad: 'grad', eeg: 'scalp' }[c];
      if (!kind || this.#line(c)) return [c];
      const all = this.signals.filter(s => s.kind === kind && !s.bad);
      if (!all.length) throw new EegError('no-such-channel', `This recording has no good channels of the kind ${c}.`);
      return all;
    });
  }
  /** The lines to compute, for the caller and for the engine. */
  #montage({ channels, reference, bad = [], projections }) {
    const known = c => { const l = this.#line(c); if (!l || l.kind === 'notes') throw new EegError('no-such-channel', `There is no signal called ${c?.label ?? c}.`); return l; };
    const gone = [bad].flat().map(known);
    const lines = (channels && this.#named([channels].flat()).map(known)) ?? this.signals.filter(c => !c.bad && !gone.includes(c));
    if (projections && !this.projections.some(p => !p.done)) throw new EegError('no-projections', 'This recording holds no projections to take out.');
    const against = reference === 'ears' ? this.ears : reference === 'average' ? gone : !reference ? [] : [reference].flat().map(known);
    // Without them nothing would be subtracted, and nobody would notice.
    if (reference === 'average' && !['scalp', 'contact'].some(k => this.signals.filter(c => c.kind === k && !c.bad && !gone.includes(c)).length > 1)) throw new EegError('no-such-channel', "An average reference needs two or more electrodes, and no such names are recognised in this recording. Name the electrodes instead.");
    if (reference === 'ears' && !against.length) throw new EegError('no-such-channel', 'This recording has no pair of ear electrodes.');
    if (against.some(c => c.plus)) throw new EegError('no-such-channel', 'A reference has to be single electrodes.');
    return [lines, new Uint32Array(lines.flatMap(l => l.plus ? [l.plus.index, l.minus.index] : [l.index, NOTHING])), new Uint32Array(against.map(c => c.index))];
  }
  /** Filters and reference as the engine takes them, followed by the components to take out. */
  #look({ without, ...filters }) {
    const look = lookOf(filters);
    if (!without) return look;
    // One number or a set would also do; anything else is refused below, so that nothing stays in without a word.
    const { ica, components: c } = without, components = c?.[Symbol.iterator] ? [...c] : [c], n = ica.labels.length;
    if (!components.length) return look;
    if (ica.channels.some((c, i) => this.channels[c]?.label !== ica.labels[i])) throw new EegError('no-such-channel', 'These components come from a recording with other channels.');
    const [, , refs] = this.#montage({ channels: ica.channels, reference: ica.reference, bad: ica.bad }), gone = [...new Set(components)];
    for (const k of gone) if (!(Number.isInteger(k) && k >= 0 && k < ica.components)) throw new EegError('no-such-component', `There is no component ${k}. They are numbered 0 to ${ica.components - 1}.`);
    return Float64Array.from([
      ...look, n, refs.length, gone.length, (ica.reference === 'average' ? 1 : 0) + (ica.projections ? 2 : 0), ...ica.channels, ...refs, ...ica.mean,
      ...gone.flatMap(k => [...ica.unmixing.subarray(k * n, (k + 1) * n)]), ...ica.channels.flatMap((_, i) => gone.map(k => ica.mixing[i * ica.components + k])),
    ]);
  }
  /** The records for a window, with what the filters need around it. The last ones stay in memory. */
  async #load(from, to, look) {
    if (!(from >= 0 && to > from)) throw new EegError('bad-window', 'The end has to come after the start, and the start can\'t be before 0.');
    const out = new Float64Array(2);
    this.#engine.call('eeg_plan', this.#head, this.#blob.size, from, Math.min(to, this.seconds), look, { out });
    const [first, count] = out;
    if (this.#held?.first !== first || this.#held.count !== count) this.#held = { first, count, part: await this.#records(first, count) };
    return this.#held;
  }

  /** Samples from one time up to, not including, another; voltages in microvolts. */
  async samples({ from = 0, to = this.seconds, ...filters } = {}) {
    const [lines, chosen, refs] = this.#montage(filters), look = this.#look(filters), end = Math.min(to, this.seconds);
    const { first, part } = await this.#load(from, end, look);
    const all = this.#engine.sized(Float64Array, 1 << 16, 'eeg_values', this.#head, this.#blob.size, part, first, chosen, refs, from, end, look);
    let at = 0;
    return lines.map(({ label, unit, kind, rate }) => {
      const n = all[at], values = all.slice(at + 1, at + 1 + n);
      at += n + 1;
      return { label, unit: unitOf({ unit, kind }, filters.power), rate, start: Math.ceil(from * rate - 1e-6) / rate, values };
    });
  }

  /**
   * Lines ready for painting, at most two numbers per column of pixels: plain samples, or with `pairs` the lowest and
   * highest value of each column. `electrodes` is how many went into the reference.
   */
  async lines({ from, to, columns, ...filters }) {
    const [lines, chosen, refs] = this.#montage(filters), look = this.#look(filters), stride = 4 + 2 * columns;
    if (!lines.length) return { electrodes: 0, lines: [] };
    const { first, part } = await this.#load(from, to, look), out = new Float32Array(lines.length * stride);
    const electrodes = this.#engine.call('eeg_draw', this.#head, this.#blob.size, part, first, chosen, refs, from, to, look, columns, { out });
    return { electrodes, lines: lines.map((channel, k) => { const o = out.subarray(k * stride, (k + 1) * stride); return { channel, pairs: o[0] === 2, start: o[2], step: o[3], values: o.subarray(4, 4 + o[1]) }; }) };
  }

  /** What a MEG recording says itself, and the events on its trigger channel, for which all of it is read once. */
  #coded() {
    return this.#codes ??= (async () => {
      const { told, markers = [], size, records } = this.#facts, out = [...told, ...markers], c = this.trigger;
      if (c) {
        const x = new Float64Array(records), step = Math.max(1, Math.floor((8 << 20) / size)), one = new Uint32Array([c.index, NOTHING]), look = lookOf(), none = new Uint32Array(0);
        if (this.#facts.across) this.#engine.call('eeg_row', this.#head, this.#blob.size, c.index, await bytesOf(rowOf(this.#blob, this.#facts, c.index)), { out: x });
        else for (let a = 0; a < records; a += step) {
          const n = Math.min(step, records - a), got = this.#engine.sized(Float64Array, n + 8, 'eeg_values', this.#head, this.#blob.size, await this.#records(a, n), a, one, none, a / c.rate, (a + n) / c.rate, look);
          x.set(got.subarray(1), a);
        }
        out.push(...JSON.parse(this.#engine.text('eeg_triggers', x, c.rate)));
      }
      return out.sort((a, b) => a.at - b.at);
    })().catch(e => { this.#codes = null; throw e; });
  }
  #notes(part, clocks) { return JSON.parse(this.#engine.text('eeg_notes', this.#head, this.#blob.size, part, clocks ? 1 : 0)); }

  /** All annotations: { at, lasts, text }, in recorded seconds from the first sample. `found` hears of them piece by piece. */
  async notes(found) {
    const { marks } = this, and = all => marks.length ? [...all, ...marks.map(n => ({ ...n }))].sort((a, b) => a.at - b.at) : all;
    const all = and(await this.#own(found && (some => found(and(some)))));
    if (marks.length) found?.(all);
    return all;
  }
  async #own(found) {
    let all = [];
    if (this.#table) { all = this.#table.map(n => ({ ...n })); found?.(all); return all; }
    // BrainVision markers were read when the recording was opened.
    if (this.#facts.blocks.length) { all = await this.#coded(); if (all.length) found?.(all); return all; }
    if (this.#facts.notes) { all = this.#facts.notes.map(n => ({ ...n })).sort((a, b) => a.at - b.at); if (all.length) found?.(all); return all; }
    const c = this.trigger, codes = [];
    if (this.signals.length === this.channels.length && !c) return all;
    // The first record may start a fraction of a second after the time in the header.
    // Of interrupted recordings the engine knows that already.
    this.#base ??= this.#facts.interrupted ? 0 : this.#notes(await this.#records(0, 1), true)[0]?.at ?? 0;
    for await (const part of piecesOf(this.#blob, this.#facts)) {
      // In whole nanoseconds, so that 8.204 - 0.25 is 7.954 and falls on the same sample as in the command line.
      const got = this.#notes(part, false).map(n => ({ ...n, at: this.#base ? Math.round((n.at - this.#base) * 1e9) / 1e9 : n.at }));
      // Programs that copy the codes into annotations often leave the channel there.
      if (c && !all.length && !got.length) codes.push(this.#engine.sized(Float64Array, Math.round(part.length / this.#facts.size * c.rate * this.#facts.span), 'eeg_codes', this.#head, this.#blob.size, part, c.index));
      if (!got.length) { if (c && found?.(all) === false) return all; continue; }
      all = all.concat(got).sort((a, b) => a.at - b.at);
      if (found?.(all) === false) break;
    }
    if (codes.length && !all.length) {
      const x = new Float64Array(codes.reduce((n, p) => n + p.length, 0));
      codes.reduce((at, p) => { x.set(p, at); return at + p.length; }, 0);
      all = JSON.parse(this.#engine.text('eeg_status', x, c.rate));
      if (all.length) found?.(all);
    }
    return all;
  }

  /**
   * The stretches that annotations beginning with "bad" mark, as pairs of start and end, which analyses leave out.
   * `asked` are texts that somebody wants to look at: in a list of words "bad" can be a word.
   */
  async bad(notes, skip = true, asked = []) {
    if (!skip) return new Float64Array(0);
    // The codes on a trigger channel are numbers and mark nothing.
    if (!notes && !this.marks.length && !this.#table && !this.#facts.notes && !this.#facts.blocks.length && this.signals.length === this.channels.length) return new Float64Array(0);
    const some = (notes ?? await this.notes()).filter(n => /^\s*bad/i.test(n.text) && !asked.includes(n.text)).map(({ at, lasts = 0, text }) => ({ at, lasts, text }));
    return some.length ? this.#engine.sized(Float64Array, 1 << 10, 'eeg_bad', json(some)).slice() : new Float64Array(0);
  }

  /** When the annotations with this text hold: for their own length, or until the next one. Pairs of start and end. */
  async stretches(text, notes) {
    const got = this.#engine.sized(Float64Array, 1 << 10, 'eeg_stretches', json(notes ?? await this.notes()), new TextEncoder().encode(text), this.seconds);
    return pairs(got);
  }

  /**
   * Power per frequency after Welch, from half overlapping segments of about `segment` seconds; by default of every
   * voltage. `during` keeps to the time while an annotation holds. `bands` are the sums in µV², NaN above half the sample rate.
   */
  async spectrum({ channels, from = 0, to = this.seconds, during, notes, segment = 4, skipBad = true, ...filters } = {}) {
    const lines = this.#montage({ channels: channels ?? this.#volts(filters), ...filters })[0], out = new Array(lines.length), runs = this.runs(), gone = await this.bad(notes, skipBad && !/^\s*bad/i.test(during ?? ''));
    const spans = (during === undefined ? [[from, to]] : await this.stretches(during, notes)).map(([a, b]) => [Math.max(a, from), Math.min(b, to, this.seconds)]).filter(([a, b]) => b > a)
      // No segment may run across a pause.
      .flatMap(([a, b]) => {
        const out = [];
        for (let i = Math.max(0, runs.findLastIndex(([c]) => c <= a)); i < runs.length && runs[i][0] < b; i++) out.push([Math.max(a, runs[i][0]), Math.min(b, runs[i][1])]);
        return out;
      })
      .flatMap(span => gone.length ? pairs(this.#engine.sized(Float64Array, 1 << 6, 'eeg_unspoiled', Float64Array.from(span), gone)) : [span]);
    for (const rate of new Set(lines.map(l => l.rate))) {
      const same = lines.filter(l => l.rate === rate), n = this.#engine.call('eeg_segment', rate, segment), bins = n / 2 + 1, each = bins + 5;
      const sum = new Float64Array(same.length * each), got = new Float64Array(sum.length);
      let segments = 0;
      for (const [a, b] of spans) for (const [c, d] of pairs(this.#engine.sized(Float64Array, 1 << 10, 'eeg_pieces', a, b, rate, n))) {
        const part = await this.samples({ ...filters, channels: same, from: c, to: d });
        const k = this.#engine.call('eeg_welch', flat(part.map(p => p.values)), same.length, rate, n, { out: got });
        for (let i = 0; i < sum.length; i++) sum[i] += k * got[i];
        segments += k;
      }
      if (!segments) throw new EegError('too-short', 'No stretch of time is as long as one segment.');
      const hz = Float64Array.from({ length: bins }, (_, k) => k * rate / n);
      same.forEach((l, i) => {
        const all = sum.slice(i * each, (i + 1) * each).map(v => v / segments);
        lines.forEach((m, k) => { if (m === l) out[k] = { label: l.label, unit: `${squared(l.unit)}/Hz`, rate, segments, hz, power: all.subarray(0, bins), bands: Object.fromEntries(Object.entries(BANDS).map(([b, [low]], j) => [b, low < rate / 2 ? all[bins + j] : NaN])) }; });
      });
    }
    return out;
  }

  /** What `epochs` and `average` work on: by default every voltage. */
  #voltages(how) { return this.#montage({ ...how, channels: how.channels ?? this.#volts(how) })[0]; }
  #volts({ bad = [] }) { const gone = [bad].flat().map(c => this.#line(c)); return this.signals.filter(c => c.kind !== 'other' && !c.bad && !gone.includes(c)); }
  /** The time around every annotation with one of these texts, as epochs × lines × samples. `reject` is the largest peak to peak in µV. */
  async epochs(how = {}) { return cutEpochs(this.#engine, this, this.#voltages(how), how); }
  /** The mean of those epochs and its standard error, as lines × samples; not a number where there is none. */
  async average(how = {}) { return averageEpochs(this.#engine, this, this.#voltages(how), how); }
  /** One row per event with the mean over `windows` of seconds, such as [[0.3, 0.5]], for mixed models in R and the like. */
  async trials(how = {}) { return windowsOfTrials(this.#engine, this, this.#voltages(how), how); }
  /** Take the recording apart into components (ICA). Give blinks or heartbeats among them as `without` to leave them out. */
  async ica(how = {}) {
    const all = this.#volts(how), some = (...kinds) => all.filter(c => kinds.includes(c.kind)), heads = [some('mag'), some('grad'), some('scalp', 'bipolar'), some('contact'), some('volts')].find(l => l.length) ?? [], lines = channels => channels && this.#montage({ channels: [channels].flat() })[0];
    return takeApart(this, lines(how.channels) ?? heads, { ...how, eog: lines(how.eog), ecg: lines(how.ecg) });
  }

  /** A page of traces as SVG text. */
  async toSVG({ from = 0, to = from + 10, width = 1200, row = 32, scale = 100, negativeUp = true, ...filters } = {}) {
    const [, chosen, refs] = this.#montage(filters), look = this.#look(filters), end = Math.min(to, this.seconds);
    const { first, part } = await this.#load(from, end, look);
    const notes = (await this.notes()).filter(n => n.at >= from && n.at <= end);
    return this.#engine.text('eeg_svg', this.#head, this.#blob.size, part, first, chosen, refs, look, new Float64Array([from, end, width, row, scale, negativeUp ? 1 : 0]), json(notes));
  }

  /**
   * A copy with these channels, filters and reference as BrainVision, whatever format this has: three Files, named after `name`.
   * By default every channel but the sensors of an MEG. Nothing of a patient gets in, and the time of recording only while `dated`.
   */
  async toBrainVision(how = {}) { return keep(this.#engine, this.#head, this.#blob.size, this, this.#montage({ ...how, channels: how.channels ?? this.#montage(how)[0].filter(c => c.kind !== 'mag' && c.kind !== 'grad') })[0], how); }

  /** A copy as a Blob without patient, staff, equipment and date in the header. Annotations stay unless `removeNotes`. */
  async deidentify({ keepDate = false, removeNotes = false } = {}) {
    const { header, size, records } = this.#facts, out = new Uint8Array(header);
    this.#engine.call('eeg_clean_header', this.#head, this.#blob.size, keepDate ? 1 : 0, { out });
    if (!removeNotes) return new Blob([out, this.#blob.slice(header, header + records * size)]);
    const parts = [out];
    for await (const part of piecesOf(this.#blob, this.#facts)) { this.#engine.call('eeg_clean_notes', this.#head, this.#blob.size, { out: part }); parts.push(new Blob([part])); }
    return new Blob(parts);
  }
}

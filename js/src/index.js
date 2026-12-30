import { boot, EegError } from './engine.js';

/** Start the engine. `open` does this by itself. */
export async function load() { await boot(); }

/** Open a recording from a File, a Blob or bytes. Only the parts that are needed are read. */
export async function open(source) {
  const engine = await boot();
  const blob = source instanceof Blob ? source : new Blob([source]);
  // The largest header that the engine accepts, with 8192 channels.
  const start = await bytesOf(blob, 0, 256 * 8193);
  return new Recording(engine, blob, start, JSON.parse(engine.text('eeg_open', start, blob.size)));
}

/** A made-up recording to try things with. No person was measured. */
export async function openSample() {
  return open((await boot()).sized(Uint8Array, 0, 'eeg_sample'));
}

const bytesOf = async (blob, a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());
const lookOf = ({ low = 0, high = 0, notch = 0, reference } = {}) => new Float64Array([low, high, notch, reference === 'average' ? 1 : 0]);
const NOTHING = 0xffffffff;
const json = v => new TextEncoder().encode(JSON.stringify(v));
/** The usual bands with their edges in Hz. A band holds its lower edge and not its upper one. */
export const BANDS = { delta: [1, 4], theta: [4, 8], alpha: [8, 13], beta: [13, 30], gamma: [30, 45] };

const pairs = list => Array.from({ length: list.length / 2 }, (_, i) => [list[2 * i], list[2 * i + 1]]);
/** Several arrays of one length behind each other. */
function flat(list) { const n = list[0].length, out = new Float64Array(n * list.length); list.forEach((v, i) => out.set(v, i * n)); return out; }

export class Recording {
  #engine; #blob; #head; #facts; #held = null; #base = null;
  constructor(engine, blob, start, facts) {
    this.#engine = engine; this.#blob = blob; this.#facts = facts; this.#head = start.slice(0, facts.header);
    this.format = facts.format; this.date = facts.date; this.time = facts.time; this.cutShort = facts.short;
    this.seconds = facts.records * facts.span;
    this.channels = facts.channels.map((c, index) => ({ index, ...c }));
    /** The channels that hold signals and not annotations. */
    this.signals = this.channels.filter(c => c.kind !== 'notes');
    const lines = pairs => pairs.map(([a, b]) => this.#difference(a, b));
    /** Bipolar montages as lines to give as `channels`; empty when the file doesn't have the electrodes. */
    this.montages = { longitudinal: lines(facts.longitudinal), transverse: lines(facts.transverse) };
    /** Both ear or mastoid electrodes, or none. */
    this.ears = facts.ears.map(i => this.channels[i]);
  }

  #records(first, count) { const { header, size } = this.#facts; return bytesOf(this.#blob, header + first * size, header + (first + count) * size); }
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
  /** The lines to compute, for the caller and for the engine. */
  #montage({ channels, reference }) {
    const known = c => { const l = this.#line(c); if (!l || l.kind === 'notes') throw new EegError('no-such-channel', `There is no signal called ${c?.label ?? c}.`); return l; };
    const lines = (channels ?? this.signals).map(known);
    const against = reference === 'ears' ? this.ears : !reference || reference === 'average' ? [] : [reference].flat().map(known);
    if (reference === 'ears' && !against.length) throw new EegError('no-such-channel', 'This recording has no pair of ear electrodes.');
    if (against.some(c => c.plus)) throw new EegError('no-such-channel', 'A reference has to be single electrodes.');
    return [lines, new Uint32Array(lines.flatMap(l => l.plus ? [l.plus.index, l.minus.index] : [l.index, NOTHING])), new Uint32Array(against.map(c => c.index))];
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
    const [lines, chosen, refs] = this.#montage(filters), look = lookOf(filters), end = Math.min(to, this.seconds);
    const { first, part } = await this.#load(from, end, look);
    const all = this.#engine.sized(Float64Array, 1 << 16, 'eeg_values', this.#head, this.#blob.size, part, first, chosen, refs, from, end, look);
    let at = 0;
    return lines.map(({ label, unit, rate }) => {
      const n = all[at], values = all.slice(at + 1, at + 1 + n);
      at += n + 1;
      return { label, unit, rate, start: Math.ceil(from * rate - 1e-6) / rate, values };
    });
  }

  /**
   * Lines ready for painting, at most two numbers per column of pixels: plain samples, or with `pairs` the lowest and
   * highest value of each column. `electrodes` is how many went into the reference.
   */
  async lines({ from, to, columns, ...filters }) {
    const [lines, chosen, refs] = this.#montage(filters), look = lookOf(filters), stride = 4 + 2 * columns;
    if (!lines.length) return { electrodes: 0, lines: [] };
    const { first, part } = await this.#load(from, to, look), out = new Float32Array(lines.length * stride);
    const electrodes = this.#engine.call('eeg_draw', this.#head, this.#blob.size, part, first, chosen, refs, from, to, look, columns, { out });
    return { electrodes, lines: lines.map((channel, k) => { const o = out.subarray(k * stride, (k + 1) * stride); return { channel, pairs: o[0] === 2, start: o[2], step: o[3], values: o.subarray(4, 4 + o[1]) }; }) };
  }

  /** Read whole records a few megabytes at a time. */
  async *#pieces() {
    const { size, records } = this.#facts, step = Math.max(1, Math.floor((8 << 20) / size));
    for (let a = 0; a < records; a += step) yield await this.#records(a, Math.min(step, records - a));
  }
  #notes(part, clocks) { return JSON.parse(this.#engine.text('eeg_notes', this.#head, this.#blob.size, part, clocks ? 1 : 0)); }

  /** All annotations: { at, lasts, text }, in seconds from the first sample. `found` hears of them piece by piece. */
  async notes(found) {
    let all = [];
    if (this.signals.length === this.channels.length) return all;
    // The first record may start a fraction of a second after the time in the header.
    this.#base ??= this.#notes(await this.#records(0, 1), true)[0]?.at ?? 0;
    for await (const part of this.#pieces()) {
      const got = this.#notes(part, false).map(n => ({ ...n, at: n.at - this.#base }));
      if (!got.length) continue;
      all = all.concat(got).sort((a, b) => a.at - b.at);
      if (found?.(all) === false) break;
    }
    return all;
  }

  /** When the annotations with this text hold: for their own length, or until the next one. Pairs of start and end. */
  async stretches(text, notes) {
    const got = this.#engine.sized(Float64Array, 1 << 10, 'eeg_stretches', json(notes ?? await this.notes()), new TextEncoder().encode(text), this.seconds);
    return pairs(got);
  }

  /**
   * Power per frequency after Welch, from half overlapping segments of about `segment` seconds; by default of every
   * voltage. `during` keeps to the time while an annotation holds. `bands` are the sums in µV².
   */
  async spectrum({ channels, from = 0, to = this.seconds, during, notes, segment = 4, ...filters } = {}) {
    const lines = this.#montage({ channels: channels ?? this.signals.filter(c => c.kind !== 'other'), ...filters })[0], out = new Array(lines.length);
    const spans = (during === undefined ? [[from, to]] : await this.stretches(during, notes)).map(([a, b]) => [Math.max(a, from), Math.min(b, to, this.seconds)]).filter(([a, b]) => b > a);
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
        lines.forEach((m, k) => { if (m === l) out[k] = { label: l.label, unit: `${l.unit}²/Hz`, rate, segments, hz, power: all.subarray(0, bins), bands: Object.fromEntries(Object.keys(BANDS).map((b, j) => [b, all[bins + j]])) }; });
      });
    }
    return out;
  }

  /** A page of traces as SVG text. */
  async toSVG({ from = 0, to = from + 10, width = 1200, row = 32, scale = 100, negativeUp = true, ...filters } = {}) {
    const [, chosen, refs] = this.#montage(filters), look = lookOf(filters), end = Math.min(to, this.seconds);
    const { first, part } = await this.#load(from, end, look);
    const notes = (await this.notes()).filter(n => n.at >= from && n.at <= end);
    return this.#engine.text('eeg_svg', this.#head, this.#blob.size, part, first, chosen, refs, look, new Float64Array([from, end, width, row, scale, negativeUp ? 1 : 0]), json(notes));
  }

  /** A copy as a Blob without patient, staff, equipment and date in the header. Annotations stay unless `removeNotes`. */
  async deidentify({ keepDate = false, removeNotes = false } = {}) {
    const { header, size, records } = this.#facts, out = new Uint8Array(header);
    this.#engine.call('eeg_clean_header', this.#head, this.#blob.size, keepDate ? 1 : 0, { out });
    if (!removeNotes) return new Blob([out, this.#blob.slice(header, header + records * size)]);
    const parts = [out];
    for await (const part of this.#pieces()) { this.#engine.call('eeg_clean_notes', this.#head, this.#blob.size, { out: part }); parts.push(new Blob([part])); }
    return new Blob(parts);
  }
}

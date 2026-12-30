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
const lookOf = ({ low = 0, high = 0, notch = 0, average = false } = {}) => new Float64Array([low, high, notch, average ? 1 : 0]);

export class Recording {
  #engine; #blob; #head; #facts; #held = null; #base = null;
  constructor(engine, blob, start, facts) {
    this.#engine = engine; this.#blob = blob; this.#facts = facts; this.#head = start.slice(0, facts.header);
    this.format = facts.format; this.date = facts.date; this.time = facts.time; this.cutShort = facts.short;
    this.seconds = facts.records * facts.span;
    this.channels = facts.channels.map((c, index) => ({ index, ...c }));
    /** The channels that hold signals and not annotations. */
    this.signals = this.channels.filter(c => c.kind !== 'notes');
  }

  #records(first, count) { const { header, size } = this.#facts; return bytesOf(this.#blob, header + first * size, header + (first + count) * size); }
  /** By name, or a head electrode by its place: "O1" also finds "EEG O1-Ref". */
  #find(name) {
    const i = this.channels.findIndex(c => c.label.toLowerCase() === name);
    return i >= 0 ? i : this.channels.findIndex(c => c.kind === 'scalp' && c.label.toLowerCase().replace(/^eeg/, '').split('-')[0].trim() === name);
  }
  #pick(channels) {
    const list = (channels ?? this.signals).map(c => typeof c === 'object' ? c.index : typeof c === 'number' ? c : this.#find(c.trim().toLowerCase()));
    for (const [k, i] of list.entries()) if (!this.channels[i] || this.channels[i].kind === 'notes') throw new EegError('no-such-channel', `There is no signal called ${channels[k]?.label ?? channels[k]}.`);
    return new Uint32Array(list);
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
  async samples({ channels, from = 0, to = this.seconds, ...filters } = {}) {
    const chosen = this.#pick(channels), look = lookOf(filters), end = Math.min(to, this.seconds);
    const { first, part } = await this.#load(from, end, look);
    const all = this.#engine.sized(Float64Array, 1 << 16, 'eeg_values', this.#head, this.#blob.size, part, first, chosen, from, end, look);
    let at = 0;
    return [...chosen].map(i => {
      const { label, unit, rate } = this.channels[i], n = all[at], values = all.slice(at + 1, at + 1 + n);
      at += n + 1;
      return { label, unit, rate, start: Math.ceil(from * rate - 1e-6) / rate, values };
    });
  }

  /**
   * Lines ready for painting, at most two numbers per column of pixels: plain samples, or with `pairs` the lowest and
   * highest value of each column. `electrodes` is how many went into the average reference.
   */
  async lines({ channels, from, to, columns, ...filters }) {
    const chosen = this.#pick(channels), look = lookOf(filters), stride = 4 + 2 * columns;
    if (!chosen.length) return { electrodes: 0, lines: [] };
    const { first, part } = await this.#load(from, to, look), out = new Float32Array(chosen.length * stride);
    const electrodes = this.#engine.call('eeg_draw', this.#head, this.#blob.size, part, first, chosen, from, to, look, columns, { out });
    return { electrodes, lines: [...chosen].map((i, k) => { const o = out.subarray(k * stride, (k + 1) * stride); return { channel: this.channels[i], pairs: o[0] === 2, start: o[2], step: o[3], values: o.subarray(4, 4 + o[1]) }; }) };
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

  /** A page of traces as SVG text. */
  async toSVG({ channels, from = 0, to = from + 10, width = 1200, row = 32, scale = 100, negativeUp = true, ...filters } = {}) {
    const chosen = this.#pick(channels), look = lookOf(filters), end = Math.min(to, this.seconds);
    const { first, part } = await this.#load(from, end, look);
    const notes = (await this.notes()).filter(n => n.at >= from && n.at <= end);
    return this.#engine.text('eeg_svg', this.#head, this.#blob.size, part, first, chosen, look, new Float64Array([from, end, width, row, scale, negativeUp ? 1 : 0]), new TextEncoder().encode(JSON.stringify(notes)));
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

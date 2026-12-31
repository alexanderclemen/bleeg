// Calls into the Blood engine. Everything is copied in and freed again after each call.
let booting = null, engine = null;

const NAMES = ['not-edf', 'cut-short', 'bad-header', 'interrupted', 'no-data', 'bad-window', 'too-small', 'mixed-rates', 'bad-epoch', 'no-places', 'bad-map', 'too-few', 'bad-shape', 'overlap', 'flat', 'not-signals', 'odd-layout', 'averages', 'wrong-length', 'not-markers', 'only-edf', 'bad-band', 'no-raw', 'odd-fif', 'not-ctf', 'odd-matlab', 'not-eeglab', 'not-events', 'late-events', 'not-sound', 'mixed-parts', 'odd-parts', 'no-samples'];
/** The only error that the library throws for a file it can't handle. `message` is fit to show to a person. */
export class EegError extends Error {
  constructor(code, message, cause) { super(message, cause && { cause }); this.name = 'EegError'; this.code = code; }
}

/** Filters as the engine takes them. `notch` can be several frequencies, and `power` is the band whose strength is asked for. */
export function lookOf({ low = 0, high = 0, notch = 0, reference, projections, power } = {}) {
  const hums = [notch].flat(), band = power ?? [0, 0];
  if (hums.length > 8 || !hums.every(hz => hz >= 0)) throw new EegError('bad-band', 'A mains filter takes up to eight frequencies in Hz, such as 50, 100 and 150.');
  if (power && !(band.length === 2 && band[0] > 0 && band[1] > band[0])) throw new EegError('bad-band', 'Give `power` as two frequencies in Hz, the lower one first, such as [70, 150].');
  return new Float64Array([low, high, hums[0] ?? 0, (reference === 'average' ? 1 : 0) + (projections ? 2 : 0), ...Array.from({ length: 7 }, (_, i) => hums[i + 1] ?? 0), ...band]);
}
/** The unit of a line, which is another once it shows power. */
export const unitOf = ({ unit, kind }, power) => power && kind !== 'other' ? 'dB' : unit;

const unpack = async t => new Uint8Array(await new Response(new Blob([Uint8Array.from(atob(t), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
/** Start the engine once and hand it out. */
export const boot = () => booting ||= (async () => engine = new Engine(await WebAssembly.compile(await unpack(ENGINE))))().catch(e => { booting = null; throw e; });

class Engine {
  constructor(module) { this.module = module; this.fresh(); }
  fresh() { this.x = new WebAssembly.Instance(this.module, {}).exports; this.x.__wasm_call_ctors?.(); }

  /** Numbers go in as they are, typed arrays are copied in, and `{ out }` is copied in and back out. */
  raw(name, args) {
    const x = this.x, held = [], outs = [], flat = [];
    const take = n => { const m = Math.max(n, 16), p = x.blood_alloc(m, 16) >>> 0; if (!p) throw new EegError('no-memory', 'Not enough memory for this part of the recording.'); held.push([p, m]); return p; };
    try {
      for (const a of args) {
        if (typeof a === 'number') { flat.push(a); continue; }
        const src = a.out || a, p = take(src.byteLength);
        new Uint8Array(x.memory.buffer, p, src.byteLength).set(new Uint8Array(src.buffer, src.byteOffset, src.byteLength));
        if (a.out) outs.push([a.out, p]);
        flat.push(p, src.length);
      }
      const got = x[name](...flat);
      for (const [o, p] of outs) o.set(new o.constructor(x.memory.buffer, p, o.length));
      for (const [p, m] of held) x.blood_free(p, m);
      return got;
    } catch (e) {
      // A copy that stopped in the middle can't be trusted, so a fresh one takes over and only this call fails.
      this.fresh();
      throw e instanceof EegError ? e : new EegError('engine', 'Something went wrong while reading this file.', e);
    }
  }
  call(name, ...args) {
    const n = this.raw(name, args);
    if (n >= 0) return n;
    const out = new Uint8Array(400), k = this.raw('eeg_why', [n, { out }]);
    throw new EegError(NAMES[-1 - n] || 'engine', new TextDecoder().decode(out.subarray(0, k)));
  }
  /** Call something that tells how much room it needed. */
  sized(Kind, room, name, ...args) {
    for (;;) {
      const out = new Kind(room), n = this.call(name, ...args, { out });
      if (n <= room) return out.subarray(0, n);
      room = n;
    }
  }
  text(name, ...args) { return new TextDecoder().decode(this.sized(Uint8Array, 1 << 16, name, ...args)); }
}

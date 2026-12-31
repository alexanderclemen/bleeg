// Made-up MEG recordings as Files, with the few parts of each format that hold something.

const join = parts => { const all = parts.map(p => typeof p === 'string' ? new TextEncoder().encode(p) : new Uint8Array(p.buffer ?? p)), out = new Uint8Array(all.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of all) { out.set(p, at); at += p.length; } return out; };
/** Numbers with the highest byte first. */
const big = (set, wide) => (...v) => { const d = new DataView(new ArrayBuffer(wide * v.length)); v.forEach((x, i) => d[set](i * wide, x)); return d; };
const i16 = big('setInt16', 2), i32 = big('setInt32', 4), f32 = big('setFloat32', 4), f64 = big('setFloat64', 8);
const text = (s, n) => { const out = new Uint8Array(n); out.set(new TextEncoder().encode(s)); return out; };
/** Pseudorandom numbers from -0.5 to 0.5, always the same. */
export function noise(seed = 1) { let s = seed; return () => { s = s * 48271 % 2147483647; return s / 2147483647 - .5; }; }

export const RATE = 250, SITES = [[-60, 50, 60], [60, 50, 60], [-60, -50, 70], [60, -50, 70], [0, 0, 110], [0, 90, 40]];
/** What every channel of the FIF recording measures: two gradiometers and a magnetometer at each of six places, an electrode, and the triggers. */
export const NAMES = [...SITES.flatMap((_, i) => [`MEG 0${i + 1}12`, `MEG 0${i + 1}13`, `MEG 0${i + 1}11`]), 'EEG 001', 'STI 014'];

/** 1000 samples of all channels at 250 Hz as they stand in the file, in T/m, T, V, and codes; the magnetometers share a pattern of noise. Codes 1 and 2 come in turns from sample 100, every 100. */
export function values(seed = 1) {
  const next = noise(seed), n = 1000;
  return Array.from({ length: n }, (_, i) => NAMES.map((name, c) => {
    if (name === 'STI 014') return i >= 100 && i % 100 < 10 ? 1 + (i / 100 + 1 & 1) : 0;
    if (name === 'EEG 001') return next() * 1e-4;
    return c % 3 === 2 ? next() * 1e-12 + Math.sin(i / 7) * 1e-11 : next() * 1e-10;
  }));
}
export const tag = (kind, type, d = new Uint8Array(0)) => { const b = join([d]); return join([i32(kind, type, b.length, 0), b]); };
const block = (kind, ...inside) => join([tag(104, 3, i32(kind)), ...inside, tag(105, 3, i32(kind))]);

/** A FIF file with the samples `from` to `to`, in buffers of 100; `next` names the file in which it goes on, and `gap` is how many buffers were skipped before sample 500. */
export function fif({ x = values(), from = 0, to = x.length, next, gap = 0, shield = false, bads = 'MEG 0513', name = 'made_raw.fif' } = {}) {
  const channel = (n, i) => {
    const mag = n.startsWith('MEG') && n.endsWith('1'), grad = n.startsWith('MEG') && !mag, [X, Y, Z] = i < 18 ? SITES[Math.floor(i / 3)] : [0, 0, 0];
    return tag(203, 30, join([i32(i + 1, i + 1, n.startsWith('MEG') ? 1 : n.startsWith('EEG') ? 2 : 3), f32(1, 1), i32(mag ? 3024 : grad ? 3012 : 1), f32(X / 1000, Y / 1000, Z / 1000, 1, 0, 0, 0, 1, 0, 0, 0, 1), i32(mag ? 112 : grad ? 201 : 107, 0), text(n, 16)]));
  };
  const mags = NAMES.filter(n => n.startsWith('MEG') && n.endsWith('1')), buffers = [];
  for (let a = from; a < to; a += 100) {
    if (gap && a === 500) buffers.push(tag(301, 3, i32(gap)));
    buffers.push(tag(300, 4, f32(...x.slice(a, Math.min(a + 100, to)).flat())));
  }
  return new File([
    tag(100, 31, new Uint8Array(20)), tag(101, 3, i32(-1)),
    block(100,
      block(101, tag(200, 3, i32(NAMES.length)), tag(201, 4, f32(RATE)), tag(204, 3, i32(1554076800, 500000)), ...NAMES.map(channel),
        // No turning and no moving between the scanner and the head.
        tag(222, 35, join([i32(1, 4), f32(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0), f32(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)])),
        block(359, tag(3507, 10, bads)),
        block(313, block(314, tag(206, 10, 'room-v1'), tag(3411, 3, i32(1)), tag(3414, 3, i32(1)), tag(3417, 10, mags.join(':')), tag(3415, 4, f32(...mags.map(() => 1 / Math.sqrt(mags.length)))), tag(3560, 3, i32(0))))),
      block(3810, tag(3568, 4, f32(1.5)), tag(3569, 4, f32(2)), tag(206, 10, 'eyes closed')),
      block(shield ? 119 : 102, tag(208, 3, i32(from)), ...buffers, ...(next ? [block(118, tag(115, 3, i32(2)), tag(118, 10, next))] : []))),
    tag(108, 0),
  ], name);
}

/** A CTF folder's files: 4 trials of 250 samples of five sensors, a trigger and the clock. The clock can jump by `gap` seconds in the middle, and the last trial be `empty`. */
export function ctf({ gap = 0, empty = false, name = 'made' } = {}) {
  const names = ['UPPT001', 'SCLK01-177', ...SITES.slice(0, 5).map((_, i) => `MLC1${i + 1}-177`)], n = names.length, long = 250, trials = 4;
  const head = new Uint8Array(1844 + 5 + 2), put = (at, d) => head.set(join([d]), at);
  put(0, 'MEG42RS'); put(778, '10:15:00'); put(1033, '29-Feb-2024'); put(1288, i32(long)); put(1292, i16(n)); put(1296, f64(RATE)); put(1836, i32(5)); put(1844, 'hello');
  const about = names.map((s, i) => { const d = new Uint8Array(1328), set = (at, v) => d.set(join([v]), at); set(0, i16(i === 0 ? 11 : i === 1 ? 17 : 5)); set(8, f64(i < 2 ? 1 : 1e9)); set(16, f64(i === 0 ? 1 : i === 1 ? 12000 : 1000)); if (i > 1) { const [X, Y, Z] = SITES[i - 2]; set(688, f64(Y / 10, -X / 10, Z / 10)); } return d; });
  const next = noise(3), rows = [];
  for (let t = 0; t < trials; t++) for (let c = 0; c < n; c++) rows.push(i32(...Array.from({ length: long }, (_, i) => {
    const at = t * long + i, off = empty && t === trials - 1;
    return off ? 0 : c === 0 ? (i >= 100 && i < 110 ? 7 : 0) : c === 1 ? 48 * (at + 1) + (t >= 2 ? 12000 * gap : 0) : c * 1000 + Math.round(next() * 100);
  })));
  const marks = 'PATH OF DATASET:\n/made\n\n\nNUMBER OF MARKERS:\n1\n\n\nCLASSGROUPID:\n3\nNAME:\ntone\nCOMMENT:\n\nCOLOR:\nblue\nNUMBER OF SAMPLES:\n2\nLIST OF SAMPLES:\nTRIAL NUMBER\t\tTIME FROM SYNC POINT (in seconds)\n                  +0\t\t\t\t     +0.4\n                  +2\t\t\t\t     +0.4\n\n\n';
  return [new File([head, ...names.map(s => text(s, 32)), ...about], `${name}.res4`), new File(['MEG41CP\0', ...rows], `${name}.meg4`), new File([marks], 'MarkerFile.mrk'), new File(['MLC15\n'], 'BadChannels'), new File(['nothing of use'], 'made.hist')];
}

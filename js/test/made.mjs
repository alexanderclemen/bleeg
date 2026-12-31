// A made-up EDF+ recording for the tests: noise, a wave after every "a" and its opposite after every "b" that is
// strongest at Cz, and blinks at the front.

const DEEP = { Fp1: 1, Fp2: 1, F7: .6, F3: .5, Fz: .5, F4: .5, F8: .6 }, WAVE = { Cz: 1, C3: .7, C4: .7, Fz: .5, Pz: .6 };
export const HEADS = ['Fp1', 'Fp2', 'F7', 'F3', 'Fz', 'F4', 'F8', 'C3', 'Cz', 'C4', 'P3', 'Pz', 'P4', 'O1', 'O2'];
/** Two depth electrodes, of five and four contacts. */
export const INSIDE = ['LAH1', 'LAH2', 'LAH3', 'LAH4', 'LAH5', "F'1", "F'2", "F'3", "F'4", 'ECG'];

/** `notes` are { at, text } with less than 100 of them in one second. */
export function made(labels = HEADS, notes = trials(), seconds = 60, rate = 100) {
  const names = [...labels, 'EDF Annotations'], last = labels.length, each = (f, n) => names.map((l, i) => String(f(i === last, l)).padEnd(n)).join('');
  const texts = Array.from({ length: seconds }, (_, s) => Buffer.from([`+${s}\x14\x14\0`, ...notes.filter(n => Math.floor(n.at) === s).map(n => `+${n.at}\x14${n.text}\x14\0`)].join('')));
  const room = 2 * Math.ceil(Math.max(...texts.map(t => t.length)) / 2), say = (v, n) => String(v).padEnd(n);
  const parts = [Buffer.from([
    say(0, 8), say('X X X X', 80), say('Startdate X X X X', 80), '01.01.01', '00.00.00', say(256 * (names.length + 1), 8), say('EDF+C', 44), say(seconds, 8), say(1, 8), say(names.length, 4),
    each((_, l) => l, 16), each(() => '', 80), each(n => n ? '' : 'uV', 8), each(n => n ? -1 : -500, 8), each(n => n ? 1 : 500, 8), each(() => -32768, 8), each(() => 32767, 8), each(() => '', 80), each(n => n ? room / 2 : rate, 8), each(() => '', 32),
  ].join(''), 'latin1')];
  let seed = 1;
  const noise = () => (seed = seed * 48271 % 2147483647) / 2147483647 * 2 - 1, waves = notes.filter(n => n.text === 'a' || n.text === 'b');
  // Sources that several electrodes share, as in a head.
  const mix = labels.map((_, i) => labels.map((_, j) => Math.exp(-Math.abs(i - j) / 2)));
  for (let s = 0; s < seconds; s++) {
    const x = new Int16Array(last * rate);
    for (let k = 0; k < rate; k++) {
      const t = s + k / rate, blink = Math.exp(-(((t % 4.7) - 2) ** 2) / .01) * 200, own = labels.map(noise);
      const wave = waves.reduce((sum, n) => { const d = t - n.at; return d > .1 && d < .5 ? sum + (n.text === 'a' ? -15 : 15) * Math.sin((d - .1) / .4 * Math.PI) : sum; }, 0);
      labels.forEach((l, i) => { const v = own.reduce((sum, q, j) => sum + (last > 40 ? (i === j) * q : mix[i][j] * q), 0) * 4 + (DEEP[l] ?? .05) * blink + (WAVE[l] ?? .1) * wave; x[i * rate + k] = Math.round(v * 65.535); });
    }
    const t = Buffer.alloc(room); texts[s].copy(t);
    parts.push(Buffer.from(x.buffer), t);
  }
  return Buffer.concat(parts);
}
/** Twelve times "a" and twelve times "b", taking turns. */
export const trials = () => Array.from({ length: 24 }, (_, i) => ({ at: 3 + i * 2.3, text: i % 2 ? 'b' : 'a' }));

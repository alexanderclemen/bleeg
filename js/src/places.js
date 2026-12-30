import { boot, EegError } from './engine.js';

const utf8 = s => new TextEncoder().encode(s);

/** Where an electrode of the 10-20 or 10-10 system sits, in metres from the middle of the head, or null. */
export async function place(name) {
  const engine = await boot(), out = new Float64Array(3);
  return engine.call('eeg_place', utf8(name), { out }) ? { x: out[0], y: out[1], z: out[2] } : null;
}

/** Which electrodes are next to each other, as pairs of indices into `names`. */
export async function neighbours(names) {
  const got = (await boot()).sized(Uint32Array, 1 << 10, 'eeg_neighbours', utf8(JSON.stringify(names)));
  return Array.from({ length: got.length / 2 }, (_, i) => [got[2 * i], got[2 * i + 1]]);
}

/** A map of the head seen from above as SVG text, from one value per electrode. */
export async function topography(values, names, { title = '', unit = '', limit, kind = 'signed', size = 320 } = {}) {
  const engine = await boot(), power = kind === 'power';
  if (!power && kind !== 'signed') throw new EegError('bad-map', 'A map is either signed or power.');
  const [low, high] = limit === undefined ? [0, 0] : Array.isArray(limit) ? limit : [power ? 0 : -limit, limit];
  if (limit !== undefined && !(high > low)) throw new EegError('bad-map', 'The colour scale of a map has to end above where it starts.');
  return engine.text('eeg_topography', Float64Array.from(values), utf8(JSON.stringify(names)), new Float64Array([power ? 1 : 0, low, high, size]), utf8(title), utf8(unit));
}

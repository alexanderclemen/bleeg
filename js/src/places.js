import { boot, EegError } from './engine.js';

const utf8 = s => new TextEncoder().encode(s);

/** Where an electrode of the 10-20 or 10-10 system sits, in metres from the middle of the head, or null. */
export async function place(name) {
  const engine = await boot(), out = new Float64Array(3);
  return engine.call('eeg_place', utf8(name), { out }) ? { x: out[0], y: out[1], z: out[2] } : null;
}

const KINDS = ['scalp', 'mag', 'grad'];
/** Names, places and kinds for the engine. Channels of a recording that knows its places can stand in for names. */
function sensors(list) {
  const names = list.map(c => c?.label ?? c), known = list.some(c => c?.place);
  return { names: utf8(JSON.stringify(names)), spots: Float64Array.from(known ? list.flatMap(c => c?.place ? [c.place.x, c.place.y, c.place.z] : [NaN, NaN, NaN]) : []), kinds: Uint32Array.from(list, c => { const k = KINDS.indexOf(c?.kind); return k < 0 ? 9 : k; }) };
}

/** Which electrodes or sensors are next to each other, as pairs of indices into `names`: names, or the channels of a MEG recording. */
export async function neighbours(names) {
  const { names: list, spots, kinds } = sensors(names), got = (await boot()).sized(Uint32Array, 1 << 10, 'eeg_neighbours', list, spots, kinds);
  return Array.from({ length: got.length / 2 }, (_, i) => [got[2 * i], got[2 * i + 1]]);
}

/** A map of the head seen from above as SVG text, from one value per electrode. For MEG give the channels in place of names, all of one kind; the two gradiometers at one place are joined to their root mean square. */
export async function topography(values, names, { title = '', unit = '', limit, kind = 'signed', size = 320 } = {}) {
  const engine = await boot(), power = kind === 'power';
  if (!power && kind !== 'signed') throw new EegError('bad-map', 'A map is either signed or power.');
  const { names: list, spots } = sensors(names), planar = spots.length > 0 && names.some(c => c?.kind === 'grad');
  if (new Set(names.filter(c => c?.place).map(c => c.kind)).size > 1) throw new EegError('bad-map', 'A map shows one kind of sensor. Choose magnetometers, gradiometers or electrodes.');
  const [low, high] = limit === undefined ? [0, 0] : Array.isArray(limit) ? limit : [power ? 0 : -limit, limit];
  if (limit !== undefined && !(high > low)) throw new EegError('bad-map', 'The colour scale of a map has to end above where it starts.');
  return engine.text('eeg_topography', Float64Array.from(values), list, spots, new Float64Array([power ? 1 : 0, low, high, size, planar ? 1 : 0]), utf8(title), utf8(unit));
}

// What a seizure looks like from far away: 22 children and young adults, one seizure each, EDF.
//
//   node seizures.mjs FOLDER
//
// Data: PhysioNet CHB-MIT Scalp EEG Database 1.0.0, ODC-BY 1.0, https://doi.org/10.13026/C2K01R; Shoeb 2009 (MIT, PhD thesis); Goldberger et al. 2000.
// Power from 1 to 30 Hz in windows of 4 seconds, the mean of all bipolar lines as log10, against the time from 3 to 1 minutes before the seizure.
// This is a description of recordings whose seizures were marked by experts. It is no detector, and bleeg isn't for diagnosis.
import { readFileSync } from 'node:fs';
import { bandPower, place, topography } from '../../js/dist/index.js';
import { againstZero, figure, files, GREY, mean, middle, moving, numbers, opened, range, RED, run, save, savePage, spread, sum } from './common.mjs';

const BEFORE = 180, AFTER = 60, STEP = 4;
/** Whose seizure is shown spreading over the head. Of the 22 it is one where this shows well; in many the power rises everywhere at once. */
const SHOWN = 'chb05', WINDOW = 2, SPAN = 15;
/** The rows of the heatmap: from front to back along the left, the middle and the right, then below the temples. */
const ROWS = ['FP1-F7 F7-T7 T7-P7 P7-O1', 'FP1-F3 F3-C3 C3-P3 P3-O1', 'FZ-CZ CZ-PZ', 'FP2-F4 F4-C4 C4-P4 P4-O2', 'FP2-F8 F8-T8 T8-P8 P8-O2', 'T7-FT9 FT9-FT10 FT10-T8'].map(g => g.split(' '));

/** Start and end of the first seizure of 20 seconds or more with three minutes before it, from the summary beside the recording. */
function onset(path) {
  const [folder, name] = path.split('/').slice(-2), part = readFileSync(path.replace(name, `${folder}-summary.txt`), 'utf8').split(`File Name: ${name}`)[1].split('File Name:')[0];
  const at = [...part.matchAll(/Seizure.*?Time: *(\d+)/g)].map(m => +m[1]);
  for (let i = 0; i < at.length; i += 2) if (at[i] >= BEFORE && at[i + 1] - at[i] >= 20) return [at[i], at[i + 1]];
}

/** Power second by second for every pair of electrodes, in dB against three to one minutes before: a row of values per pair, from SPAN seconds before the start. */
async function closely(recording, start, end) {
  const channels = ROWS.flat().map(name => recording.signals.find(s => s.label === name));
  const from = async (a, b, step) => { const out = []; for (let t = a; t < b; t += step) out.push((await recording.spectrum({ channels, from: t, to: t + WINDOW, segment: WINDOW })).map(s => 10 * Math.log10(bandPower(s, 1, 30) + 1e-3))); return out; };
  const usual = middle(await from(start - BEFORE, start - 60, WINDOW)), all = await from(start - SPAN - WINDOW / 2, end + SPAN - WINDOW / 2, 1);
  return usual.map((u, k) => all.map(v => v[k] - u));
}

/** A function that draws a map of the head from one value per pair of electrodes. A pair sits halfway between the two. */
async function mapper(options) {
  const names = ROWS.flat(), places = await Promise.all(names.map(async label => { const [a, b] = await Promise.all(label.split('-').map(place)); return { label, place: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 } }; }));
  // The middle between the two temples is inside the head, so that pair is only in the heatmap.
  return values => topography(values.map((v, i) => names[i] === 'FT9-FT10' ? NaN : v), places, { unit: 'dB', ...options });
}
const largest = lines => Math.ceil(Math.max(...lines.flat().map(Math.abs)));

/** Eight maps of the head, each the mean of SPAN seconds, above the heatmap. */
async function drawSpread(lines, long) {
  const limit = largest(lines), draw = await mapper({ limit }), maps = [];
  for (let k = 0; k < 8; k++) maps.push({ title: `${(k - 1) * SPAN} to ${k * SPAN} s`, svg: await draw(lines.map(l => mean(l.slice(k * SPAN, (k + 1) * SPAN)))) });
  return spread(maps, lines, { groups: ROWS, start: -SPAN, limit, marks: [0, long], xlabel: 'Time after the marked start of the seizure, s', title: `One seizure of ${long} seconds: power 1 to 30 Hz against the minutes before` });
}

/** One head for every second. Neighbouring seconds are blended, so that it moves instead of flickering. */
async function drawMoving(lines, long) {
  const smooth = lines.map(l => l.map((_, i) => { const w = [1, 2, 3, 2, 1].map((v, k) => [v, l[i + k - 2]]).filter(([, v]) => v !== undefined); return sum(w.map(([a, v]) => a * v)) / sum(w.map(([a]) => a)); }));
  const limit = largest(smooth), draw = await mapper({ limit, size: 640 }), frames = [];
  for (let i = 0; i < smooth[0].length; i++) frames.push(await draw(smooth.map(l => l[i])));
  return moving(frames, { means: middle(smooth).map(v => v / limit), start: -SPAN, long, limit, title: 'One seizure spreading over the head',
    note: 'Power from 1 to 30 Hz between neighbouring electrodes on the scalp, in dB against three to one minutes before, blended over five seconds. The colour of the bar is the mean of all pairs. It shows where signals reach the scalp, not where in the brain they begin. Not for diagnosis. Data: chb05 of the CHB-MIT Scalp EEG Database, PhysioNet, ODC-BY 1.0. Computed with bleeg.',
    search: 'A map of the head seen from above that shows how the power of the EEG changes during one epileptic seizure, second by second. It plays by itself, and a bar under it moves through time by hand. Dark, with colours from blue to red. Also a topographic map, topomap or brain heatmap animation.' });
}

async function person(path) {
  const recording = await opened(path), [start, end] = onset(path), course = [];
  // Some files hold empty lines called "-" and a pulse channel; T8-P8 is there twice.
  const channels = recording.signals.filter(c => c.kind === 'bipolar');
  for (let from = start - BEFORE; from < start + AFTER; from += STEP) {
    const there = from + STEP <= recording.seconds;
    course.push(there ? mean((await recording.spectrum({ channels, from, to: from + STEP })).map(s => Math.log10(bandPower(s, 1, 30) + 1e-3))) : NaN);
  }
  const usual = mean(course.slice(0, 30));
  return { course: course.map(v => v - usual), start, long: end - start, lines: path.includes(`/${SHOWN}/`) ? await closely(recording, start, end) : null };
}

await run(import.meta.url, {
  person, jobs: () => files('chbmit/*/*.edf'),
  async main(got, paths) {
    const all = got.map(g => g.course.map(v => 10 * v)), t = all[0].map((_, i) => i * STEP + STEP / 2 - BEFORE), over = (a, b) => all.map(x => mean(x.filter((_, i) => t[i] > a && t[i] < b)));
    console.log(`${got.length} people, seizures of ${range(got.map(g => g.long))} seconds`);
    await againstZero('power in the first 20 seconds of the seizure, against 3 to 1 minutes before', over(0, 20), 'dB');
    await againstZero('the same for the last 20 seconds before it', over(-20, 0), 'dB');
    numbers([0, 11].map(i => ({ path: paths[i], start: got[i].start, values: got[i].course })));
    save(figure([{ title: `Grey: each of ${got.length} people. Red: their mean`, xlabel: 'Time after the marked start of the seizure, s', zero: true, xlim: [-BEFORE, AFTER],
      draw: [...all.map(y => ({ x: t, y, color: GREY, width: 1, opacity: .55 })), { x: t, y: t.map((_, i) => mean(all.map(x => x[i]).filter(Number.isFinite))), color: RED, width: 3 }] }], { ylabel: 'Power 1 to 30 Hz, dB' }), 'seizures');
    const one = got.find(g => g.lines);
    if (one) {
      save(await drawSpread(one.lines, one.long), 'seizures-spread');
      savePage(await drawMoving(one.lines, one.long), 'seizure-moving');
    }
  },
});

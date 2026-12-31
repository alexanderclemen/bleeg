// What a seizure looks like from far away: 22 children and young adults, one seizure each, EDF.
//
//   node seizures.mjs FOLDER
//
// Data: PhysioNet CHB-MIT Scalp EEG Database 1.0.0, ODC-BY 1.0, https://doi.org/10.13026/C2K01R; Shoeb 2009 (MIT, PhD thesis); Goldberger et al. 2000.
// Power from 1 to 30 Hz in windows of 4 seconds, the mean of all bipolar lines as log10, against the time from 3 to 1 minutes before the seizure.
// This is a description of recordings whose seizures were marked by experts. It is no detector, and bleeg isn't for diagnosis.
import { readFileSync } from 'node:fs';
import { bandPower } from '../../js/dist/index.js';
import { againstZero, figure, files, GREY, mean, numbers, opened, range, RED, run, save } from './common.mjs';

const BEFORE = 180, AFTER = 60, STEP = 4;

/** Start and end of the first seizure of 20 seconds or more with three minutes before it, from the summary beside the recording. */
function onset(path) {
  const [folder, name] = path.split('/').slice(-2), part = readFileSync(path.replace(name, `${folder}-summary.txt`), 'utf8').split(`File Name: ${name}`)[1].split('File Name:')[0];
  const at = [...part.matchAll(/Seizure.*?Time: *(\d+)/g)].map(m => +m[1]);
  for (let i = 0; i < at.length; i += 2) if (at[i] >= BEFORE && at[i + 1] - at[i] >= 20) return [at[i], at[i + 1]];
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
  return { course: course.map(v => v - usual), start, long: end - start };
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
  },
});

// Reading from the EEG which light someone looks at. 11 people, BrainVision, a lamp that flickers at 10, 12 or 15 Hz.
//
//   node flicker.mjs FOLDER
//
// Data: OpenNeuro ds008081 (REAL-ErgoSSVEP), CC0, https://doi.org/10.18112/openneuro.ds008081.v1.0.2. The first 15 minutes of each recording.
// A flicker drives the back of the head at its own frequency and twice that. The guess is the light whose two frequencies stand out most
// from their neighbours, at O1, Oz and O2, in the last 4 of the 5 seconds. Nothing is learned or tuned: the rule is the same for everyone.
import { againstZero, figure, files, mean, middle, numbers, opened, RED, rows, run, save, sum } from './common.mjs';

const LIGHTS = [10, 12, 15];

/** Power at f and 2 f, each over the mean of the four values around it (0.5 and 0.75 Hz away), as log10. The values are 0.25 Hz apart. */
const ratio = (power, f) => sum([4 * f, 8 * f].map(i => Math.log10(power[i] / mean([i - 3, i - 2, i + 2, i + 3].map(k => power[k])))));

async function person(path) {
  const recording = await opened(path), out = [];
  for (const r of rows(path.replace('_eeg.vhdr', '_events.tsv')).filter(r => r.trial_type.startsWith('stim'))) {
    if (+r.onset + 5 > recording.seconds) break;
    const all = await recording.spectrum({ channels: ['O1', 'Oz', 'O2'], from: +r.onset + 1, to: +r.onset + 5, reference: 'average' });
    out.push({ light: +r.frequency, hz: all[0].hz, power: middle(all.map(s => s.power)) });
  }
  return out;
}

await run(import.meta.url, {
  person, jobs: () => files('ds008081/*/eeg/*.vhdr'),
  async main(all, paths) {
    // The recording of sub-06 ends before the first light.
    const got = all.filter(g => g.length), right = got.map(g => 100 * mean(g.map(t => LIGHTS.reduce((a, b) => ratio(t.power, b) > ratio(t.power, a) ? b : a) === t.light ? 1 : 0)));
    console.log(`${got.length} people, ${sum(got.map(g => g.length))} trials of 4 seconds; right guesses: ${mean(right).toFixed(0)} % (chance is 33 %), from ${Math.min(...right).toFixed(0)} to ${Math.max(...right).toFixed(0)} % per person`);
    await againstZero('above chance', right.map(r => r - 100 / 3), 'percentage points');
    numbers([{ path: paths[0], values: all[0].map(t => LIGHTS.map(f => ratio(t.power, f))) }]);
    const hz = got[0][0].hz.filter(f => f <= 35);
    save(figure(LIGHTS.map(light => ({ title: `Light at ${light} Hz`, xlabel: 'Hz', xticks: [0, light, 2 * light],
      draw: [{ x: hz, y: middle(got.map(g => middle(g.filter(t => t.light === light).map(t => t.power.slice(0, hz.length).map(p => 10 * Math.log10(p)))))), color: RED, width: 1.8 }] })), { ylabel: 'Power, dB (µV²/Hz)', height: 300 }), 'flicker');
  },
});

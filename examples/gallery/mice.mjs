// Not only people: how a mouse sleeps. 10 mice from five laboratories, EDF of up to three days, sleep stages from a table.
//
//   node mice.mjs FOLDER
//
// Data: OpenNeuro ds006366 (Mouse Sleep Staging Validation), CC0, https://doi.org/10.18112/openneuro.ds006366.v1.0.1; https://doi.org/10.1093/sleepadvances/zpaf025
// The first two mice of each laboratory, the first 12 hours of each. In mice, deep sleep has slow waves (1 to 4 Hz) and REM sleep a theta rhythm (here 6 to 10 Hz).
import { bandPower } from '../../js/dist/index.js';
import { againstZero, band, BONE, figure, files, GREY, mean, numbers, opened, RED, rows, run, save, sum } from './common.mjs';

const STAGES = { 1: 'Awake', 2: 'NREM sleep', 3: 'REM sleep' }, NAMES = Object.values(STAGES), HOURS = 12;

/** One note for each unbroken stretch of a stage. */
function stages(path) {
  const out = [];
  for (const r of rows(path.replace('_eeg.edf', '_events.tsv'))) {
    const at = +r.onset, lasts = +r.duration, text = STAGES[r.stage] ?? 'other', last = out.at(-1);
    if (at >= HOURS * 3600) break;
    if (last?.text === text && Math.abs(last.at + last.lasts - at) < 1e-6) last.lasts += lasts; else out.push({ at, lasts, text });
  }
  return out;
}

async function person(path) {
  const recording = await opened(path), notes = stages(path), out = {};
  for (const during of NAMES) if (notes.some(n => n.text === during)) [out[during]] = await recording.spectrum({ channels: ['EEG1'], from: 0, to: Math.min(recording.seconds, HOURS * 3600), during, notes });
  return out;
}

const share = (s, low, high) => 100 * bandPower(s, low, high) / bandPower(s, 1, 30);

await run(import.meta.url, {
  person, jobs: () => files('ds006366/*/eeg/*.edf'),
  async main(got, paths) {
    const whole = got.filter(g => Object.keys(g).length === 3);
    console.log(`${got.length} mice, ${whole.length} with all three stages; segments: ${NAMES.map(s => `${s} ${sum(whole.map(g => g[s].segments))}`).join(', ')}`);
    for (const [name, low, high, more, less] of [['slow waves, 1 to 4 Hz', 1, 4, 'NREM sleep', 'Awake'], ['theta, 6 to 10 Hz', 6, 10, 'REM sleep', 'NREM sleep']]) {
      console.log(`${name}, share of the power from 1 to 30 Hz: ${NAMES.map(s => `${s} ${mean(whole.map(g => share(g[s], low, high))).toFixed(0)} %`).join(', ')}`);
      await againstZero(`${more} minus ${less}`, whole.map(g => share(g[more], low, high) - share(g[less], low, high)), 'percentage points');
    }
    numbers([{ path: paths[4], notes: stages(paths[4]), hours: HOURS, segments: got[4]['REM sleep'].segments, values: got[4]['REM sleep'].power }]);
    const { hz } = whole[0].Awake, some = x => Array.from(x).filter((_, i) => hz[i] >= 1 && hz[i] <= 20), draw = [];
    for (const [i, s] of NAMES.entries()) draw.push(...await band(some(hz), whole.map(g => some(g[s].power).map(p => 100 * p / bandPower(g[s], 1, 30))), [GREY, BONE, RED][i], s));
    save(figure([{ title: `Mean of ${whole.length} mice and its 95 % confidence interval`, xlabel: 'Hz', draw }], { ylabel: 'Share of the power, % per Hz', legend: 'top right' }), 'mice');
  },
});

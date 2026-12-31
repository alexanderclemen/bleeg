// Only compiled, never run: npx -p typescript tsc --noEmit --strict --target es2022 --module nodenext --lib es2022,dom js/test/types.ts
import { open, openSample, place, neighbours, bandPower, topography, tTest, fdr, clusterTest, effectSize, anova, anovaClusterTest, EegError, type Samples } from '../dist/index.js';
import type { EegViewer } from '../dist/viewer.js';

export async function use(file: File, viewer: EegViewer) {
  const r = await open(file);
  if ((await open([file, new Uint8Array(4)])).format === 'BrainVision') await viewer.open([file, file]);
  const s: Samples[] = await r.samples({ channels: ['Cz', 3, r.signals[0]], from: 1, to: 2, low: 0.5, reference: ['A1', 'A2'] });
  const { lines } = await r.lines({ from: 0, to: 10, columns: 800, channels: r.montages.longitudinal, notch: 50 });
  const [p] = await r.spectrum({ channels: ['O1'], during: 'Eyes closed', segment: 2 });
  p.bands.alpha.toFixed(p.hz.length);
  const erp = await r.average({ events: ['T1', 'T2'], baseline: null, reject: 150, low: 0.5 });
  if (erp.dropped[0]?.why === 'pause') erp.mean.at(-1);
  (await r.epochs({ events: 'T1', baseline: [-0.1, 0] })).kept[0].text.trim();
  const at = (await place('Cz'))?.z ?? 0, pairs: [number, number][] = await neighbours(['Cz', 'C3']);
  const map: string = await topography(new Float64Array([1, 2, at]), ['Cz', 'C3', 'C4'], { kind: 'power', limit: [0, pairs.length], unit: '%' });
  await topography([1, 2, 3], ['Cz', 'C3', 'C4'], { title: map, limit: 5, size: 200 });
  const ica = await r.ica({ eog: 'EOG', reference: 'average', seed: 2 });
  await r.samples({ without: { ica, components: ica.blinks.found }, low: ica.mixing[0] });
  const clean: Blob = await r.deidentify({ removeNotes: true });
  const missing: number = r.pauses.reduce((s, p) => s + p.lasts, 0), [[from]] = r.runs(256);
  await r.notes(all => all.length < 10);
  await viewer.open(await openSample());
  viewer.addEventListener('eeg-open', e => e.detail.seconds);
  const a = { data: [1, 2, 3, 4], count: 2, size: 2 }, { p: chance } = await tTest(a, a, { paired: true });
  const { clusters: [c], exact } = await clusterTest(a, null, { lines: 2, neighbours: [[0, 1]], permutations: 200 });
  (await fdr(chance))[0].toFixed(exact ? c.lines[0] : c.members[0]);
  const { 'group:word': both } = await anova([[a, a], [a, a]], { within: { word: 2 } }), { f } = await anovaClusterTest([a, a], { effect: 'group' }), { dLow } = await effectSize(a, a, { level: .9 });
  (await r.trials({ events: 'a', windows: [.3, .5] })).toCSV('one').at((both?.df[0] ?? 0) + f[0] + dLow[0]);
  const [deep] = await r.samples({ channels: r.montages.shafts, bad: ['LAH1'], notch: [50, 100], power: [70, 150] });
  bandPower((await r.spectrum())[0], 70, 150).toFixed(deep.values.length + r.channels[0].shaft.length);
  const meg = r.signals.filter(c => c.kind === 'mag' && !c.bad && c.place), m = await r.average({ events: '5', channels: ['mag', 'grad'], projections: r.projections.some(q => !q.done), reject: { mag: 4000, grad: 3000 } });
  await topography(m.mean.subarray(0, meg.length), meg, { unit: m.lines[0].unit }); (await neighbours(meg)).length.toFixed(r.trigger?.index); r.continues?.trim();
  // @ts-expect-error: the end and the columns are needed here
  await r.lines({ from: 0 });
  return [missing, from, s[0].values.length, lines[0].channel.label, clean.size, (await r.toSVG({ scale: 50 })).length, EegError.name];
}

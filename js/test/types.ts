// Only compiled, never run: npx -p typescript tsc --noEmit --strict --target es2022 --module nodenext --lib es2022,dom js/test/types.ts
import { open, openSample, EegError, type Samples } from '../dist/index.js';
import type { EegViewer } from '../dist/viewer.js';

export async function use(file: File, viewer: EegViewer) {
  const r = await open(file);
  const s: Samples[] = await r.samples({ channels: ['Cz', 3, r.signals[0]], from: 1, to: 2, low: 0.5, reference: ['A1', 'A2'] });
  const { lines } = await r.lines({ from: 0, to: 10, columns: 800, channels: r.montages.longitudinal, notch: 50 });
  const [p] = await r.spectrum({ channels: ['O1'], during: 'Eyes closed', segment: 2 });
  p.bands.alpha.toFixed(p.hz.length);
  const clean: Blob = await r.deidentify({ removeNotes: true });
  await r.notes(all => all.length < 10);
  await viewer.open(await openSample());
  viewer.addEventListener('eeg-open', e => e.detail.seconds);
  // @ts-expect-error: the end and the columns are needed here
  await r.lines({ from: 0 });
  return [s[0].values.length, lines[0].channel.label, clean.size, (await r.toSVG({ scale: 50 })).length, EegError.name];
}

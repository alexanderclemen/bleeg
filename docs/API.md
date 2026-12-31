# The JavaScript API and the viewer

Two ways in: ES modules (`index.js`, `viewer.js`) or plain script tags (`index.script.js`, `viewer.script.js`), which put everything under
`window.EEG`. The exact types are in [`index.d.ts`](../js/src/index.d.ts) and [`viewer.d.ts`](../js/src/viewer.d.ts).

## Library

`open(source)` takes a File, a Blob or bytes and gives a `Recording`. For BrainVision give a list of the three files (.vhdr, .vmrk, .eeg) in any order. Of a
File only the parts that are needed are read, so long recordings don't have to fit in memory. An EDF+D file is read once when it is opened, to find its pauses. `openSample()` gives a made-up one.

| `Recording` | |
|---|---|
| `format`, `date`, `time`, `seconds`, `cutShort` | from the header; `cutShort` when the file holds less than it promises |
| `channels`, `signals` | all channels, and those that aren't annotations: `label`, `unit`, `filters`, `kind`, `rate`, and for a contact inside the skull `shaft`, its electrode |
| `missing` | the name of a BrainVision marker file that wasn't given; then there are no annotations and no date |
| `pauses`, `runs(rate?)`, `elapsed(t)` | where an interrupted recording stood still, its continuous runs, and the seconds that had really passed at a recorded time |
| `montages`, `ears` | bipolar lines to give as `channels` (`longitudinal`, `transverse`, and `shafts` along each electrode inside the skull), and both ear electrodes; empty when the file lacks them |
| `samples({ channels, from, to, ...filters })` | the samples of a stretch of time, voltages in µV |
| `lines({ channels, from, to, columns, ...filters })` | the same made ready for painting, at most two numbers per column of pixels |
| `notes(found?)` | the annotations. Reads the whole file, in pieces; `found` hears of each piece and may return `false` to stop |
| `spectrum({ channels, from, to, during, notes, segment, ...filters })` | power per frequency (Welch) in µV²/Hz, and `bands` in µV² (NaN for a band above half the sample rate); `during` keeps to the time while an annotation holds |
| `stretches(text, notes?)` | when the annotations with this text hold, as pairs of start and end |
| `epochs({ events, before, after, baseline, reject, channels, notes, ...filters })` | the time around every annotation with one of these texts, epochs × lines × samples; 0.2 s before to 0.8 s after |
| `average(…)` | the mean of those epochs and its standard error, with the same options |
| `trials({ events, windows, …the options of epochs })` | one row per event with the mean over `windows` of seconds, such as `[[0.3, 0.5]]`; `toCSV(name)` writes the table for mixed models in R |
| `ica({ channels, from, to, components, seed, eog, ecg, ...filters })` | independent components, by default of all head electrodes above 1 Hz, and which look like blinks or heartbeats |
| `toSVG({ channels, from, to, width, row, scale, negativeUp, ...filters })` | a page of traces |
| `deidentify({ keepDate, removeNotes })` | a cleaned copy as a Blob, for EDF and BDF |

Filters are `low`, `high` and `notch` in Hz (0 is off); `notch` can be a list such as `[50, 100, 150]`. `reference` is `'average'`, `'ears'`, or one or more electrodes whose mean is subtracted from
the head electrodes. The average is that of all head electrodes, whichever are chosen, or for contacts inside the skull of all contacts; `bad` names channels to leave out. `without: { ica, components: ica.blinks.found }`
leaves components of an ICA out of anything that takes filters. Components count from 0 here and from 1 on the command line and in the viewer. A channel is given as the object itself, its index from 0, or its name; `O1` also finds `EEG O1-Ref`, and `Fp1-F7` is the
difference of the two. Without `channels` you get every signal. `samples` without `to` reads to the end, which can be a lot.

`samples`, `epochs`, `average` and `trials` take `power: [70, 150]` and then give, instead of the voltage, how strong these frequencies are from moment to moment, in dB of 1 µV².
`reject` looks at voltages and can't be used with it.

All times are seconds of recorded signal from the first sample, without the pauses. Annotations are moved to match.

These work on arrays and need no recording:

| Function | |
|---|---|
| `tTest(a, b?, { paired })` | t, two-sided p and degrees of freedom: against 0, two groups (Welch) or pairs |
| `bandPower(spectrum, low, high)` | the power of one line of `spectrum` in a band of your own, in µV² |
| `fdr(p)` | p adjusted after Benjamini and Hochberg |
| `clusterTest(a, b?, { lines, neighbours, threshold, permutations, seed, paired })` | the cluster permutation test |
| `effectSize(a, b?, { paired, level })` | the difference, Cohen's d and Hedges' g, with 95 % intervals |
| `anova(groups, { within })` | analysis of variance: F, p, partial eta squared, and p after Greenhouse and Geisser, for every effect |
| `anovaClusterTest(groups, { within, effect, …the options of clusterTest })` | the cluster permutation test of one of these effects |
| `neighbours(names)`, `place(name)` | which electrodes are next to each other, and where one sits |
| `topography(values, names, { title, unit, kind, limit, size })` | a map of the head as SVG |

A table for the tests is `{ data, count, size }`, one measurement after the other:

```js
const table = e => ({ data: e.data, count: e.count, size: e.lines.length * e.times.length });
const a = await recording.epochs({ events: 'T1' }), b = await recording.epochs({ events: 'T2' });
const pairs = await neighbours(a.lines.map(l => l.label));
const { clusters } = await clusterTest(table(a), table(b), { lines: a.lines.length, neighbours: pairs });
```

For an analysis of variance, give one table per group of people. With factors inside people, `within` names them (two at most) and each group is a list of
tables, one per condition with the same people in the same order; the last factor changes fastest. This asks whether two groups differ in what a word does:

```js
const design = { within: { word: 2 } }, groups = [[youngReal, youngNonsense], [oldReal, oldNonsense]];
const { group, word, 'group:word': both } = await anova(groups, design);
const { clusters } = await anovaClusterTest(groups, { ...design, effect: 'group:word', lines: 64, neighbours: pairs });
```

Everything that can go wrong with a file throws an `EegError` with a `code` and a `message` that can be shown to people.

## Viewer

`<eeg-viewer src="…">` fills the space that you give it. Without `src` it offers to open a file.

- `viewer.open(source, name)` shows a File, bytes, the list of three BrainVision files or a `Recording`; `viewer.goTo(seconds)` moves.
- `eeg-open` fires with the recording as `detail`, `eeg-error` with the error.
- It follows the light or dark setting of the system.

**Analyse** has three views. Average uses the filters, montage and ticked channels of the viewer; "Test the difference" compares two annotations with 1000 shuffles.
A long file has to be read to its end once before its annotations can be averaged.
Spectrum uses no filters. ICA takes the ticked head electrodes of the whole recording, and the components that you remove are gone from traces,
spectrum and average until you put them back. The file itself never changes.

`src` can't load BrainVision, because it is one address and those are three files.

Keys: left and right move a tenth of the window, Page Up and Page Down a whole one, Home and End jump, up and down change the sensitivity.

With more than 64 channels it starts with the first 64; the list on the right has the rest. Triggers, oxygen and the like start hidden.
Below a width of 760 pixels the lists are hidden, so channels can't be chosen on a phone. Head
electrodes share one sensitivity; every other channel fills its own row, with its range written beside it. `µV/mm` assumes a screen of 96 dots
per inch, so go by the bar in the corner.

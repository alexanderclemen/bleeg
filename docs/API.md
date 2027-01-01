# The JavaScript API and the viewer

Two ways in: ES modules (`index.js`, `viewer.js`) or plain script tags (`index.script.js`, `viewer.script.js`), which put everything under
`window.EEG`. The exact types are in [`index.d.ts`](../js/src/index.d.ts) and [`viewer.d.ts`](../js/src/viewer.d.ts).

## Library

`open(source)` takes a File, a Blob or bytes and gives a `Recording`. For BrainVision give a list of the three files (.vhdr, .vmrk, .eeg) in any order, for EEGLAB the `.set` file, with its `.fdt` if there is one, for Persyst the `.lay` and the `.dat`, for Nihon Kohden the `.EEG` with its `.21E` (names) and `.LOG` (events), for CTF and EGI (.mff) a list of the files in the folder, and for a FIF recording in several files a list of these. A table with the events (BIDS `…_events.tsv`) can be in the list too. Of a
File only the parts that are needed are read, so long recordings don't have to fit in memory. An EDF+D file is read once when it is opened, to find its pauses. `openSample()` gives a made-up one.

| `Recording` | |
|---|---|
| `format`, `date`, `time`, `seconds`, `cutShort` | from the header; `cutShort` when the file holds less than it promises |
| `channels`, `signals` | all channels, and those that aren't annotations: `label`, `unit`, `filters`, `kind`, `rate`, for a contact inside the skull `shaft`, its electrode, `bad` when the file says so, and for MEG `place`. Bad channels only take part when they are named |
| `missing` | the name of a BrainVision marker file that wasn't given; then there are no annotations and no date |
| `marks` | what was marked as bad by eye, from `NAME_bad.tsv` of the viewer if that was opened together with the recording; `notes()` has it too |
| `trigger`, `events`, `unused` | the channel with the event codes; the name of the table from which the annotations come; why a table that was given isn't used |
| `projections`, `shielded`, `files`, `continues` | of MEG and EEGLAB: patterns of outside noise that the file describes, whether MaxShield distorts the signals, the files that were used, and the next one when it wasn't given |
| `pauses`, `runs(rate?)`, `elapsed(t)` | where an interrupted recording stood still, its continuous runs, and the seconds that had really passed at a recorded time |
| `montages`, `ears` | bipolar lines to give as `channels` (`longitudinal`, `transverse`, and `shafts` along each electrode inside the skull), and both ear electrodes; empty when the file lacks them |
| `samples({ channels, from, to, ...filters })` | the samples of a stretch of time, voltages in µV, magnetometers in fT, gradiometers in fT/cm |
| `lines({ channels, from, to, columns, ...filters })` | the same made ready for painting, at most two numbers per column of pixels |
| `notes(found?)` | the annotations: from the table of events if there is one, else from the file, else the codes on its trigger channel. Reads the whole file, in pieces; `found` hears of each piece and may return `false` to stop |
| `spectrum({ channels, from, to, during, notes, segment, ...filters })` | power per frequency (Welch) in µV²/Hz, and `bands` in µV² (NaN for a band above half the sample rate); `during` keeps to the time while an annotation holds |
| `stretches(text, notes?)` | when the annotations with this text hold, as pairs of start and end |
| `epochs({ events, before, after, baseline, reject, channels, notes, ...filters })` | the time around every annotation with one of these texts, epochs × lines × samples; 0.2 s before to 0.8 s after |
| `average(…)` | the mean of those epochs and its standard error, with the same options |
| `trials({ events, windows, …the options of epochs })` | one row per event with the mean over `windows` of seconds, such as `[[0.3, 0.5]]`; `toCSV(name)` writes the table for mixed models in R |
| `ica({ channels, from, to, components, seed, eog, ecg, ...filters })` | independent components, by default of all head electrodes above 1 Hz, and which look like blinks or heartbeats |
| `toSVG({ channels, from, to, width, row, scale, negativeUp, ...filters })` | a page of traces |
| `toBrainVision({ name, dated, channels, from, to, notes, ...filters })` | a copy of any recording but MEG as three Files: header, samples and markers |
| `bad(notes?)` | the stretches that annotations beginning with "bad" mark. Epochs, `spectrum` and `ica` leave them out, unless you give `skipBad: false` |
| `deidentify({ keepDate, removeNotes })` | a cleaned copy as a Blob, for EDF and BDF |

For MEG, `projections: true` beside the filters takes out the outside noise that the file describes, and in `channels` the names `'mag'`, `'grad'` and `'eeg'` stand for all good channels of a kind.
The unit of each result tells what it is in.

Filters are `low`, `high` and `notch` in Hz (0 is off); `notch` can be a list such as `[50, 100, 150]`. `reference` is `'average'`, `'ears'`, or one or more electrodes whose mean is subtracted from
the head electrodes. The average is that of all head electrodes, whichever are chosen, or for contacts inside the skull of all contacts; `bad` names channels to leave out. `without: { ica, components: ica.blinks.found }`
leaves components of an ICA out of anything that takes filters. Components count from 0 here and from 1 on the command line and in the viewer. A channel is given as the object itself, its index from 0, or its name; `O1` also finds `EEG O1-Ref`, and `Fp1-F7` is the
difference of the two. Without `channels` you get every signal. `samples` without `to` reads to the end, which can be a lot.

`samples`, `epochs`, `average` and `trials` take `power: [70, 150]` and then give, instead of the voltage, how strong these frequencies are from moment to moment, in dB of 1 µV².
`reject` looks at voltages and can't be used with it. Each kind of MEG sensor needs its own limit: `reject: { mag: 4000, grad: 3000, eeg: 100 }`.

All times are seconds of recorded signal from the first sample, without the pauses. Annotations are moved to match.

These work on arrays and need no recording:

| Function | |
|---|---|
| `tTest(a, b?, { paired })` | t, two-sided p and degrees of freedom: against 0, two groups (Welch) or pairs |
| `bandPower(spectrum, low, high)` | the power of one line of `spectrum` in a band of your own, in µV² |
| `follow(signals, lines, { rate, before, after, spans, ridge, permutations, seed })` | how lines of samples follow signals that go on, such as the loudness of speech: the response at every delay, and how well it predicts |
| `loudness(sound, { rate, from, seconds })`, `smooth(samples, { rate, low, high, notch })` | the loudness of a WAV file, and the filters of a recording for any samples |
| `fdr(p)` | p adjusted after Benjamini and Hochberg |
| `clusterTest(a, b?, { lines, neighbours, threshold, permutations, seed, paired })` | the cluster permutation test |
| `tfce(a, b?, { lines, neighbours, permutations, seed, paired })` | the same without a threshold: a score and a p for every value |
| `effectSize(a, b?, { paired, level })` | the difference, Cohen's d and Hedges' g, with 95 % intervals |
| `anova(groups, { within })` | analysis of variance: F, p, partial eta squared, and p after Greenhouse and Geisser, for every effect |
| `anovaClusterTest(groups, { within, effect, …the options of clusterTest })` | the cluster permutation test of one of these effects |
| `neighbours(names)`, `place(name)` | which electrodes are next to each other, and where one sits; for MEG give `neighbours` the channels in place of names |
| `topography(values, names, { title, unit, kind, limit, size })` | a map of the head as SVG; for MEG give the channels, all of one kind |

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

- `viewer.open(source, name)` shows a File, bytes, the list of the files of one recording or a `Recording`; `viewer.goTo(seconds)` moves.
- `eeg-open` fires with the recording as `detail`, `eeg-error` with the error.
- It follows the light or dark setting of the system.

**Analyse** has four views. Average uses the filters, montage and ticked channels of the viewer; "Test the difference" compares two annotations with 1000 shuffles.
A long file has to be read to its end once before its annotations can be averaged.
Spectrum uses no filters. ICA takes the ticked head electrodes of the whole recording, and the components that you remove are gone from traces,
spectrum and average until you put them back. The file itself never changes.

**More** holds rhythms and their background, time and frequency, connections, decoding, microstates, sleep stages and broken electrodes. These are the commands of the [command line](BLOOD.md#the-command-line), which the page carries in itself, so both write the same tables and pictures. They use the ticked channels and the montage,
but not the filters, except decoding from voltages; components that were removed stay in. Sleep stages and broken electrodes always look at the whole recording as it is. For very long recordings with many channels take a part, or use the command line, which is two to four times as fast.

<picture>
<source media="(prefers-color-scheme: dark)" srcset="ica-dark.png">
<img src="ica.png" alt="ICA in the viewer: component 2 has a forehead map and is ticked as a blink">
</picture>

*ICA of subject 1, run 4 of the [EEG Motor Movement/Imagery Dataset](https://physionet.org/content/eegmmidb/1.0.0/) (Schalk et al. 2004; Goldberger et
al. 2000, PhysioNet), [ODC-BY 1.0](https://opendatacommons.org/licenses/by/1-0/). The viewer proposes component 2 as blinks.*

**MEG** starts with the good magnetometers, and the buttons above each kind of sensor in the list show or hide it. One sensitivity serves all: 1 µV, 50 fT and 20 fT/cm are drawn equally high. When the file describes
outside noise it is taken out, and "Outside noise" puts it back. An analysis takes one kind of sensor at a time. Of a CTF recording drop the folder, or choose all files in it.

`src` can't load recordings that are several files, such as BrainVision, because it is one address.

Keys: left and right move a tenth of the window, Page Up and Page Down a whole one, Home and End jump, up and down change the sensitivity.

With more than 64 channels it starts with the first 64; the list on the right has the rest. Triggers, oxygen and the like start hidden.
Below a width of 760 pixels the lists are hidden, so channels can't be chosen on a phone. Head
electrodes share one sensitivity; every other channel fills its own row, with its range written beside it. `µV/mm` assumes a screen of 96 dots
per inch, so go by the bar in the corner.

# The JavaScript API and the viewer

Two ways in: ES modules (`index.js`, `viewer.js`) or plain script tags (`index.script.js`, `viewer.script.js`), which put everything under
`window.EEG`. The exact types are in [`index.d.ts`](../js/src/index.d.ts) and [`viewer.d.ts`](../js/src/viewer.d.ts).

## Library

`open(source)` takes a File, a Blob or bytes and gives a `Recording`. Of a File only the parts that are needed are read, so long recordings
don't have to fit in memory. `openSample()` gives a made-up one.

| `Recording` | |
|---|---|
| `format`, `date`, `time`, `seconds`, `cutShort` | from the header; `cutShort` when the file holds less than it promises |
| `channels`, `signals` | all channels, and those that aren't annotations: `label`, `unit`, `filters`, `kind`, `rate` |
| `montages`, `ears` | bipolar lines to give as `channels` (`longitudinal`, `transverse`), and both ear electrodes; empty when the file lacks them |
| `samples({ channels, from, to, ...filters })` | the samples of a stretch of time, voltages in µV |
| `lines({ channels, from, to, columns, ...filters })` | the same made ready for painting, at most two numbers per column of pixels |
| `notes(found?)` | the annotations. Reads the whole file, in pieces; `found` hears of each piece and may return `false` to stop |
| `spectrum({ channels, from, to, during, notes, segment, ...filters })` | power per frequency (Welch) in µV²/Hz, and `bands` in µV²; `during` keeps to the time while an annotation holds |
| `stretches(text, notes?)` | when the annotations with this text hold, as pairs of start and end |
| `toSVG({ channels, from, to, width, row, scale, negativeUp, ...filters })` | a page of traces |
| `deidentify({ keepDate, removeNotes })` | a cleaned copy as a Blob |

Filters are `low`, `high` and `notch` in Hz (0 is off). `reference` is `'average'`, `'ears'`, or one or more electrodes whose mean is subtracted from
the head electrodes. A channel is given as the object itself, its index from 0, or its name; `O1` also finds `EEG O1-Ref`, and `Fp1-F7` is the
difference of the two. Without `channels` you get every signal. `samples` without `to` reads to the end, which can be a lot.

Everything that can go wrong with a file throws an `EegError` with a `code` and a `message` that can be shown to people.

## Viewer

`<eeg-viewer src="…">` fills the space that you give it. Without `src` it offers to open a file.

- `viewer.open(source, name)` shows a File, bytes or a `Recording`; `viewer.goTo(seconds)` moves.
- `eeg-open` fires with the recording as `detail`, `eeg-error` with the error.
- It follows the light or dark setting of the system.

Keys: left and right move a tenth of the window, Page Up and Page Down a whole one, Home and End jump, up and down change the sensitivity.

With more than 64 channels it starts with the first 64; the list on the right has the rest. Triggers, oxygen and the like start hidden. Head
electrodes share one sensitivity; every other channel fills its own row, with its range written beside it. `µV/mm` assumes a screen of 96 dots
per inch, so go by the bar in the corner.

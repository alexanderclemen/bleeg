# Blood, the command line and building

## The package

The library is the package `bleeg` in `core/`. It asks for no capabilities: it can't touch files, the network or the clock. `ica` needs `std.tasks.Tasks`, through which the caller decides about processors. The comments above
each function are the reference.

| File in `core/src` | |
|---|---|
| `edf.blood` | header, samples, annotations: `parse`, `Recording.samples`, `Recording.notes`, `Recording.find` |
| `montage.blood` | what is measured against what: `Montage`, `Recording.longitudinal`, `Recording.transverse`, `Recording.ears` |
| `contacts.blood` | contacts inside the skull: `Recording.implanted`, `Recording.shafts` |
| `trace.blood` | filters, lines for the screen: `Recording.values`, `Recording.draw` |
| `power.blood` | the power of a band over time |
| `spectrum.blood` | power per frequency: `welch`, `Spectrum.band`, `stretches` |
| `pauses.blood` | interrupted recordings: `Recording.settle`, `Recording.elapsed` |
| `brainvision.blood` | BrainVision headers and markers: `is_brainvision`, `brainvision_files`, `Recording.markers` |
| `keep.blood` | any recording as BrainVision: `Kept.header`, `Recording.kept_markers`, `frames` |
| `follow.blood`, `sound.blood` | how the brain follows what goes on: `follow`, `Follow.page`; the loudness of a WAV file: `sound`, `Sound.loudness` |
| `answers.blood`, `gaze.blood`, `curves.blood` | for a whole study: trials with a right answer and peaks (`answered`, `peak_in`), eyes taken out by regression (`Gaze`), the picture of means (`curves`) |
| `marks.blood` | stretches marked as bad: `bad_spans`, `unspoiled`, `spoiled` |
| `eeglab.blood`, `matlab.blood`, `hdf.blood`, `known.blood` | EEGLAB: `eeglab` finds the samples, channels and events in a MATLAB 5 or 7.3 (HDF5) file and asks for the parts of the file that it needs |
| `shelf.blood` | Nihon Kohden, Persyst, EGI: `shelved` asks for the parts of the files that it needs and makes a header for `parse` |
| `fif.blood`, `ctf.blood`, `meg.blood` | MEG: headers and places of the samples in FIF files and CTF folders, trigger codes, projections |
| `events.blood` | codes on a trigger channel and tables of events: `Recording.codes`, `status_events`, `events_name`, `Recording.event_table` |
| `epochs.blood` | epochs and their mean: `plan_epochs`, `epochs`, `Mean`, `window_means` |
| `stats.blood`, `effect.blood`, `anova.blood` | `t_test`, `fdr`, `holm`, `cluster_test`; `effects`; `anova`, `anova_clusters` |
| `measures.blood` | many measures of a long recording at once: `measure`, `measure_names` |
| `tangents.blood` | a line against its own past and its rhythms against each other: `tangents` |
| `alike.blood` | how alike patterns are within people and between them: `alike` |
| `forecast.blood` | whether measures foretell seizures, and how good a forecast is: `foretell`, `score_forecast` |
| `ica.blood` | independent components: `ica` |
| `links.blood` | which channels go together: `waves`, `Waves.row` with the squared wPLI, the coherence and its delayed part, `luck`, and the picture `nets` |
| `microstates.blood` | patterns that take turns: `strong_patterns`, `microstates`, `Microstates.followed`, `Stays`, `states_picture` |
| `sleep.blood`, `sleep_weights.blood` | stages of sleep: `Recording.night_lines`, `Waves.sleep_numbers`, `sleep_inputs`, `sleeper().stages`, `hypnogram`, `stages_edf` |
| `timefreq.blood` | all frequencies over time with Morlet wavelets, and the picture of them: `Grid.measure`, `Grid.decibels`, `Grid.page` |
| `repair.blood` | bad electrodes: `signs` and `odd_ones` find them, `Recording.mend` and `Recording.repair` make them up |
| `places.blood`, `topography.blood` | electrode places, `neighbours`, and maps of the head: `topography` |
| `picture.blood` | a page as SVG: `Recording.svg` |
| `clean.blood` | taking the person out: `Recording.clean_header`, `Recording.clean_notes` |
| `sample.blood` | the made-up example |

`wasm/` is the door to JavaScript, `cli/` the commands, `terminal/` makes the program of them and `web/` the part of the viewer, `python/` the Python package around the same engine, `tools/` puts `js/dist` together, `bench/` times the library.

What isn't Blood: `js/src` loads pieces of the file, paints on a canvas and handles buttons and keys.

## The command line

`bleeg` alone lists every command and option. `csv` needs channels of one sample rate; choose them with `--channels`.

`spectrum` and `bands` cut the signal into segments of four seconds that overlap by half, take away each one's mean, weight it with a Hamming window and
average the powers. Bands are delta 1 to 4, theta 4 to 8, alpha 8 to 13, beta 13 to 30 and gamma 30 to 45 Hz; the shares are of 1 to 45 Hz.
`bleeg bands night.edf stages.csv --each-note --notes scoring.edf` gives one row per sleep stage and channel.

`average` and `epochs` cut around annotations: `--events T1,T2`. `average` gives one mean per text, or one of all with `--together`. The number of
epochs kept and dropped, and why, appears on the terminal and not in the table.

Annotations come from the file, or else from its trigger channel (BioSemi's Status). A table with a name of the BIDS standard beside the recording (`sub-01_task-x_events.tsv` for `sub-01_task-x_eeg.bdf`) goes before both.
What somebody [marked as bad by eye](STUDY.md#marking-trials-by-eye) in the viewer, `x_bad.tsv` beside `x.edf`, is added to them.
`--notes` takes any other table that ends in `.tsv`; with the recording itself it takes the events that are in there.

`--reference ears` finds A1 and A2, M1 and M2, LM and RM, or EARL and EARR.

Inside the skull (iEEG), `--montage shafts` sets every contact against the next one on its electrode, `--reference average` takes the mean of all contacts, and `--bad LAH3,LAH4`
leaves channels out of both and of the table. `--notch 50,100,150` removes the multiples of the mains hum as well. `--bands high=70:150` measures a band of your own.
`csv`, `average`, `epochs`, `trials`, `effect` and `compare` take `--power 70:150`: instead of the voltage, how strong these frequencies are from moment to moment, in dB of 1 µV². The band is
cut into parts of about 10 Hz, each is shifted to 0 Hz and low-passed (Butterworth, fourth order, forwards and backwards), and the decibels of all parts are averaged.

`compare` tests whether two events differ, and roughly where. Neighbouring electrodes are joined into clusters, bipolar lines aren't. All clusters are listed, also those with a large p.
A mass above 0 means that the first event is higher. With three events or more it is an analysis of variance and the mass a sum of F.

`trials FILE OUT --events A,B --window 0.3:0.5` writes the mean of every channel over that time, one row per event. Dropped events keep their row, so the
table fits a list of trials from elsewhere row by row. `effect` takes the same options and tells how large the difference is: in µV, as Cohen's d and as Hedges' g, with 95 %
intervals. Choose the window before you look at the data, or the effect comes out too large.
Both work on one recording. For many people use `group`, or join the tables in R for a mixed model ([example](../examples/README.md#mixed-models-in-r)).

`group OUT TABLE TABLE ...` tests over people. It reads one table per person that `average`, `bands`, `follow` or `timefreq` wrote, and the name of the result comes first:

```
bleeg group result.csv person-*.csv --events A,B --window 0.3:0.5                              # two events of every table
bleeg group result.csv asleep-*.csv --against awake-*.csv --column "alpha (µV²)" --log         # two tables per person, in the same order
bleeg group result.csv patients-*.csv --against others-*.csv --separate --events A --clusters  # different people; search all channels and moments
bleeg group result.csv maps-*.csv --events A,B --clusters --tfce                               # whole maps of timefreq
```

A row holds the mean difference with its 95 % interval, d, g, t and p, and in how many people it is above 0. The p isn't corrected for the number of rows; `--clusters` takes care of
that, over channels, moments and, for tables of `timefreq`, frequencies. With `--tfce` it needs no threshold: every value counts by how high it and its surroundings stand and how far they reach (threshold-free cluster enhancement), here and in `compare`. Choose the window first here too. [Example](../examples/README.md#a-test-over-people)

`study RECIPE OUT FOLDER` does all of this for a whole study, from the recordings to the test over people: [A whole study in one go](STUDY.md).

`alike OUT TABLE TABLE ... --people 1,1,2,2` tells how alike the patterns over the head are, within one person and between people, such as those of several seizures. It takes tables of
`bands`, one per recording or stretch of time, and `--against` the tables of a calm time to look at the change:

```
bleeg alike result.csv seizure-*.csv --against calm-*.csv --people 1,1,1,2,2,2 --column "alpha (µV²)"
```

It works in dB, and r is 1 for the same shape and 0 for none in common, however strong the two are. The table has a row for every two recordings; the means and p are shown on the terminal. For p the recordings are
dealt out to the people at random, 1000 times or `--permutations`.

`ica FILE OUT.csv` writes the components with their maps, `ica FILE OUT.edf --remove blinks` a copy without them. A copy keeps its format,
so its name has to end like the original's: `.edf` or `.bdf`. `map` draws the tables of `bands`, `average` and `ica`.

`timefreq` shows all frequencies over time in one map for each channel: time to the right, frequency upwards, power in colours. A name that ends in `.svg` gives the picture, `.csv` the numbers.

```
bleeg timefreq night.edf seizure.svg --from 2966 --seconds 90 --baseline 2700:2900 --mean     # a part of the recording against a calm one
bleeg timefreq task.edf hands.svg --events T1,T2 --before 1 --after 3 --channels C3,C4        # the mean over the epochs of each event
```

![A seizure: from its start on, most frequencies are stronger than before](timefreq.svg)

*Child 1 of the [CHB-MIT database](https://physionet.org/content/chbmit/1.0.0/), recording 3, which has a seizure from 0:49:56 to 0:50:36. Mean of 23 channels against 200 seconds before.*

It lays Morlet wavelets of five cycles (`--cycles`) on the signal, from 2 to 45 Hz (`--frequencies`). They need signal on both sides, 1.6 s at 2 Hz. Epochs without it are left out, and moments too close to an end or a pause stay white, or empty in the table.
Around events the power is averaged over the epochs first and then set against the time before the event, or `--baseline A:B`. Without events, and without `--baseline`, the map shows the power itself in dB of 1 µV² per Hz.
`--mean` averages the decibels of all chosen channels. The colours end at the 99th percentile, unless you set `--limit`. A map tells nothing about chance: `compare --power 8:12` tests one band.

`sleep` gives every half minute of a night its stage: wake, N1, N2, N3 or REM.

```
bleeg sleep night.edf stages.svg                                              # a picture
bleeg sleep night.edf stages.csv --channels C4-M1,C3-M2 --eog E1,E2 --emg Chin  # a table with how likely each stage is
bleeg sleep night.edf stages.edf                                              # annotations, which other commands take:
bleeg bands night.edf bands.csv --each-note --notes stages.edf
```

![The course of a night: wake, REM, N1, N2 and N3 as steps](sleep.svg)

*Patient 1 of the [Haaglanden Medisch Centrum sleep staging database](https://physionet.org/content/hmc-sleep-staging/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).*

It takes up to six electrodes of the head (one is enough), the eyes and the chin, and says which it chose. Give it the whole night, because each half minute is judged against the rest. A small network that learned from 209 nights scored by
experts does that. On 150 other nights it agreed with the experts on 78 to 85 % of the half minutes, [about as much as other programs](COMPARED.md#sleep). Experts agree with each other on about 83 %. N1 is mistaken most of the time.

`rhythms` takes the spectrum apart into a background, which falls steadily from slow to fast, and the rhythms that rise above it.

```
bleeg rhythms rest.edf rhythms.svg --reference average --channels Fz,Cz,Pz,Oz
bleeg rhythms rest.edf rhythms.csv --reference average --each-note            # a row for every channel and annotation text
bleeg map rhythms.csv peaks.svg --column "alpha (dB)"                         # how far alpha rises, over the head
```

![Four spectra with a dashed line under each; alpha rises above it as a hill at 10 Hz](rhythms.svg)

*Subject 1 of the [EEG Motor Movement/Imagery Dataset](https://physionet.org/content/eegmmidb/1.0.0/) with closed eyes, against the average of 64 electrodes.*

Power in the alpha band, as `bands` gives it, also grows when all frequencies grow, or when the background becomes flatter with age or sleep. Here each has its own number: `slope` and `offset` for the background, and for each band the highest hill's
middle in Hz, how many dB it rises above the background, and its width. No hill, no numbers. The method is that of [Donoghue and others (2020)](https://doi.org/10.1038/s41593-020-00744-x), known as FOOOF or specparam, with a straight line, hills 1 to 8 Hz wide, at most six, each
1 dB or higher. It looks from 2 to 40 Hz (`--frequencies`). Give it a minute or more for each row. Filters inside this range would bend the line, so they are refused.

`microstates` finds the few patterns over the head that take turns at rest, each for less than a tenth of a second or so.

```
bleeg microstates rest.edf states.svg
bleeg microstates rest.edf states.csv --each-note                             # a row for every state and annotation text
bleeg microstates other.edf other.csv --maps states.csv                       # the same patterns in another recording
```

![Four maps of the head called A to D, the share of the time and the length of each, and four seconds in which they take turns](microstates.svg)

*Subject 1 of the [EEG Motor Movement/Imagery Dataset](https://physionet.org/content/eegmmidb/1.0.0/) with closed eyes, 64 electrodes.*

The patterns are found at the moments when the voltages are furthest apart over the head, whichever way round they are ([Pascual-Marqui and others, 1995](https://doi.org/10.1109/10.391164)), in the best of 100 searches. Then every moment gets the pattern most like it, and
what lasts less than 30 ms goes to its neighbours. Four patterns are called A to D after those [usually found](https://doi.org/10.1016/j.neuroimage.2017.11.062); with another number (`--states`) they are counted, the strongest first. The table holds how much of the time each takes, its mean length, how often
it begins and its map. It looks from 2 to 20 Hz (`--low`, `--high`). To compare people or conditions, use the same maps for all with `--maps`. Blinks are strong patterns too, so take them out first with `ica`.

`decode` finds out whether single trials tell two events apart, and when.

```
bleeg decode task.edf when.svg --events T0,T1 --reference average             # voltages, moment by moment
bleeg decode task.edf hands.svg --events T1,T2 --reference average --power 8:30 --before 2 --after 6   # a rhythm
bleeg decode task.edf trials.csv --events T1,T2 --reference average --power 8:30 --after 4 --window 0.5:3.5
```

![A curve that rises above the line of luck a quarter of a second after the event and falls back after three](decode.svg)

*Subject 7 of the [EEG Motor Movement/Imagery Dataset](https://physionet.org/content/eegmmidb/1.0.0/) imagines closing the left fist (T1) or the right one (T2) for four seconds; three runs, 64 electrodes against the average.*

It learns from four fifths of the trials and judges the last fifth, five times, so no trial is judged by what learned from it. The result says how often the right one is picked of two trials, one of each event: 50 % is luck. The line of
luck comes from 1000 tries with shuffled events, of which 95 % stay below it at all moments. With `--power` it learns from how strong a rhythm is and how the channels share it, which is what imagined movements change. `--window` gives one result
and a table with the answer for every trial. It takes ten trials of each event, better thirty or more. Epochs must not overlap, and the events should come in mixed order; bleeg warns when they come in blocks.

`connect` shows which channels go together in each band: a head with a line for every pair that does, or a table with a row for every pair.

```
bleeg connect rest.edf net.svg --reference average                            # pieces of two seconds of the whole recording
bleeg connect rest.edf net.csv --each-note --reject 150                       # every annotation text by itself
bleeg connect task.edf net.svg --events T1,T2 --before 0 --after 2            # around events
```

![Lines between electrodes, in alpha and beta](links.svg)

*Subject 1, run 3 of the [EEG Motor Movement/Imagery Dataset](https://physionet.org/content/eegmmidb/1.0.0/), two minutes, twelve electrodes against the average.*

Every source in the brain reaches many electrodes at once, so neighbours always look alike. The usual measure here, the weighted phase lag index, therefore counts only what arrives with a delay. It is squared and freed of its bias, so
unconnected pairs lie around 0 and may fall below. A pair is drawn when it goes together beyond luck: pieces of the signal are turned around in time at random, 1000 times, and the pair has to be stronger than the strongest of all pairs
and bands in 95 % of these. `--measure coh` shows the ordinary coherence, which knows no such test. It takes a few minutes of recording to find much, and a line says neither who leads nor that there is a nerve between the two.

`follow FILE OUT --sound story.wav --at 12.5` asks how the brain follows a sound that goes on, such as a story: the response to loudness at every delay (temporal response function). `--at` is when the sound starts, or `--events` names the annotation
at its start; when a channel recorded the sound, name that channel instead of a file. `--words words.csv` adds words: a table with the column `onset` in seconds from the start of the sound, and any columns of numbers, such as how rare or how surprising each word is.
Every one gets a response of its own, freed of what the others explain.

    bleeg follow story.vhdr response.svg --sound story.wav --at 0 --words words.csv --reference average

Each tenth of the time is predicted from the other nine, and the correlation of these predictions with the recording tells how good they are. Turning the recording around in time, 200 times, shows what luck does. `--fit` writes a table with both for every channel. The table of
responses has the form that `average` writes, so `group` tests it over people: `bleeg group result.csv anna.csv ben.csv cleo.csv --events loudness --clusters`.

`repair FILE OUT.csv` tells which electrodes on the head look broken, and `repair FILE OUT.edf` writes a copy in which these are made up from the others, or those named with `--bad A,B`. All else in
the copy stays as it is. Look at the table and at the traces before you trust it with your data.

An electrode is judged against all others in windows of four seconds, at most 150 of them spread over the recording, after a high-pass of 1 Hz. In a window it is bad when it is

- flat: it varies by less than 0.1 µV or a twentieth of what the others do,
- noisy: above 40 Hz it is more than four times as strong as the others, and stronger than its own slower activity,
- much too large: more than four times as large as the others,
- unlike all others: it correlates with none of them by 0.4 or more.

It counts as broken when that holds for at least half of the time. This needs eight electrodes or more. What it would have shown follows from the good ones by spherical splines, for which its place has to be known by its name.

MEG: name the first `.fif` file, or the `.ds` folder. `--channels mag`, `grad` or `eeg` chooses all good channels of a kind, `--projections` takes out the outside noise that `info` lists, and `--reject mag=4000,grad=3000`
gives each kind its limit. The sensors have no standard places, so `map` and its `--places RECORDING` take them from the recording.

`save FILE OUT.vhdr` writes a copy of any recording but MEG as BrainVision, with the channels, filters, reference and part of the recording that you ask for. It is three files that belong together. `ica … --remove`, `repair` and `clean` write
the same when their result ends in `.vhdr`. Annotations and pauses come along; nothing of the patient does.

Stretches that annotations beginning with "bad" mark (`BAD_muscle`) stay out of epochs, spectra, bands, rhythms, connections, microstates and `ica`; `--keep-bad` uses them all the same.

Of a BrainVision recording name the `.vhdr`; the other two files have to lie beside it under the names that it gives. Of an EEGLAB recording name the `.set`; a `.fdt` has to lie beside it. Name the `.EEG` of Nihon Kohden, the `.lay` of Persyst, and the folder of a CTF (.ds) or EGI (.mff) recording. A recording has to be a real file, not a pipe. [Examples with their results](../examples/README.md)

### Days of recording

`measures` goes through a long recording piece by piece, on all processors, and writes one row for each piece: what all channels share, then 58 measures of every channel.

```
bleeg measures days.edf days.csv --length 60 --every 600
```

This looks at one minute out of ten. Finished pieces are kept in `days.csv.part` until the table is complete, so when a run stops, repeat the same line and it goes on where it was.
Every channel is set against the average of all chosen ones; `--reference none` leaves them as they are. No piece runs across a pause.

| Name | What it tells |
|---|---|
| `delta_db`, … `ripple_db` | power in seven bands, in dB of 1 µV²/Hz: the usual ones and, away from the mains, 53–97 Hz (`high`) and 103–145 Hz (`ripple`); at 60 Hz mains 63–117 and 123–175 |
| `…_spread_db`, `…_persistence` | how much it changes from second to second, and how much one second is like the next |
| `delta_with_theta`, … | whether two bands of a line rise and fall together |
| `slope`, `memory_ms` | how steeply power falls with frequency, and how long the signal stays like itself |
| `line_length`, `skewness`, `kurtosis`, `irreversibility`, `disorder_8ms`, `disorder_31ms` | shape of the waves |
| `spikes`, `large_spikes`, `ripples`, `spindles` | short events per minute, those that stand 6, 10, 5 and 3 times above the usual size of their band. Artefacts count too |
| `delta_phase_high`, `theta_phase_high`, `slow_phase_spindle`, `slow_phase_high` | how far fast activity keeps to a phase of slow waves |
| `…_power_together`, `…_coherence`, `correlation`, `…_dimensions` | what lines share, on average over all pairs, and in how many independent directions |
| `spike_moments`, `spike_spread`, … | sharp events of all lines pooled: how often, and over what share of the lines |

`--pairs` writes a row for every two channels instead. `--tangents` writes what helped win the
[seizure prediction contest of Melbourne University](https://github.com/epilepsyecosystem/1stplace_notsorandomanymore): every 20 seconds, how each channel goes on from
its own past and how its rhythms go together, as logarithms of matrices, so that differences between them can be added up.

`foretell` asks whether such a table, with or without `--tangents`, would have foretold the seizures of one person. `seizures.csv` has the columns `from` and `to`, in seconds of recorded time:

```
bleeg foretell days.csv risk.csv --seizures seizures.csv
```

After each seizure it learns a rule from everything up to then and uses it until the next, so it needs two or more seizures that come long after the one before. The terminal shows
the score (0.5 is a coin flip), what random quiet hours reach in place of those before seizures, and what the time since the last seizure and the time of day tell without any
EEG. A predictor is of use when it beats all of these. `risk.csv` has the risk that was told for each piece. On 1,000 made-up people without any sign, p was 0.05 or less in 2.6 %.

`score` judges any other forecast, such as a risk for each day. Its table needs the columns `risk` and `happened`, with a row for every day, and empty fields where nothing is known:

```
bleeg score days.csv
```

For luck it moves the events in a circle by seven rows or more. Of a forecast that rises and falls like clockwork p can't become small, since events moved by a whole cycle fit it again.

## Building

Blood 0.0.28 and clang with wasm-ld. On Ubuntu:

```
sudo apt install clang lld
curl -fsSL https://raw.githubusercontent.com/anomalyco/blood/HEAD/tools/install/install.sh | BLOOD_VERSION=0.0.28 sh
export PATH="$HOME/.blood/bin:$PATH"

sh build.sh                                  # js/dist: the package for browsers and Node, and eeg-viewer.html; cli/dist: the command line to download
blood build terminal -o build/bleeg       # the command line
```

Blood is early pre-alpha and changes a lot, so other versions may refuse this source. The files in `js/dist` and `cli/dist` work without it.

## Tests

```
blood test                                   # the library
node --test js/test/library.test.mjs js/test/ica.test.mjs js/test/brainvision.test.mjs js/test/meg.test.mjs js/test/eeglab.test.mjs js/test/clinic.test.mjs      # the package in Node
pytest python/tests                          # the Python package, after pip install -e "python[mne,test]"
```

`python3 tests/check_cli.py build/bleeg` and `python3 tests/check_files.py build/bleeg` try the command line with wrong options and with damaged or hostile files.

The viewer's tests need `playwright-core` and a Chromium, and the outside checks need Python; they say how at the top:
[`js/test/viewer.test.mjs`](../js/test/viewer.test.mjs), and the `compare_*.py` in
[`tests`](../tests). `compare_decode.py` sets `decode` against scikit-learn and pyRiemann, `compare_rhythms.py` sets `rhythms` against specparam, `compare_microstates.py` sets `microstates` against pycrostates, `compare_forecast.py` sets `measures`, `foretell` and `score` against the Python package, and `compare_gallery.py` the [worked examples](../examples/gallery/README.md) against MNE. `sleep_nights.py` fetches the nights from which `sleep` learned and those on which it is judged; `build/tools learn` and `build/tools judge` do the rest. `compare_links.py` sets `connect` against MNE-Connectivity and looks for connections where there are none. `compare_study.py` sets `study` against MNE and SciPy on six people of a public study. `compare_events.py` sets the events on trigger channels against MNE. `compare_timefreq.py` sets `timefreq` against MNE's wavelets. `compare_repair.py` sets `repair` against MNE and plants faults in recordings. `compare_marks.py`, `compare_keep.py`, `compare_follow.py`, `compare_tfce.py` and `compare_clinic.py` set bad stretches, copies, `follow`, `--tfce` and the formats of Nihon Kohden, Persyst and EGI against MNE. Whole questions on public recordings, answered by MNE and by bleeg, are in [`demos`](../demos).

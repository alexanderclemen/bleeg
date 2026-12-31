# bleeg next to MNE and other readers

Measured on 30 December 2026, the speed on 31 December, with bleeg 0.1.0, MNE 1.13.2, pyedflib 0.1.42 and edfio 0.4.18 (Python 3.13, NumPy 2.6, SciPy 1.18) on a Linux
machine with four cores of a Xeon at 2.1 GHz, for the speed 2.3 GHz.

## Same numbers

The scripts are in [`tests`](../tests); each fails when the tools disagree.

| | Compared with | Largest difference |
|---|---|---|
| Samples, references, montages, spectra | MNE | rounding |
| Butterworth filters, away from the ends | MNE | below 0.0001 µV |
| Epochs and averages without a high-pass, 64 channels | MNE | 1e-13 µV, the same epochs dropped |
| Epochs with a high-pass of 1 Hz | MNE | 0.00004 µV |
| Inside the skull: pairs, average without bad contacts, three notches, 254 contacts | MNE, SciPy | 1e-11 µV |
| Power of a band over time | SciPy, step by step | 2e-7 dB |
| Connections: squared wPLI, delayed and ordinary coherence | MNE-Connectivity | 1e-8 |
| Connections found in 100 made-up recordings without any, at p < 0.05 | | 3 (wPLI), 1 (delayed coherence) |
| Rhythms and background, 960 spectra: slope, middle, height | specparam | mostly 0.00003 and less; more where hills overlap |
| Microstates in 16 recordings: maps; share of time; explained | pycrostates, given the same filtered voltages | the same maps in 15; 1 point; 0.6 points |
| Decoding from voltages, 12 people, every moment | scikit-learn, step by step | rounding |
| Decoding from rhythms, 12 people | tangent space of pyRiemann with scikit-learn's LDA | right in 72.8 and 73.4 % of pairs |
| Decoding of 200 made-up event lists over rest, at p < 0.05 | | 9 (voltages), 11 (rhythm) found something |
| Measures of long recordings: power, shape, slope, coherence, correlation | NumPy, SciPy, step by step | rounding |
| Tangents: logarithms of matrices | NumPy, SciPy | 0.0001 |
| Measures: events per minute, coupling to phases | NumPy, SciPy, step by step | correlation over lines 0.997 or more |
| Interrupted EDF+D | MNE, SciPy run by run | rounding; filters below 1e-10 µV |
| BrainVision, 19 headers | MNE | rounding |
| EEGLAB, 14 public recordings from different labs: names, samples, events | MNE | rounding |
| Nihon Kohden, Persyst and EGI, 10 public test recordings: names, samples, events, pauses | MNE | rounding |
| MEG: samples, projections and events of FIF and CTF, two public recordings of 1 GB and made ones | MNE | rounding |
| Events on the trigger channel of EDF and BDF, 47 public recordings | MNE | none of MNE's missing |
| MEG: averages with a limit for the epochs | MNE | 1e-12 of the value, the same epochs |
| t-tests, adjusted p | SciPy | 1e-13 |
| Clusters and their exact p | MNE, SciPy | the same |
| Clusters without a threshold (TFCE), and clusters in maps over people: scores, masses, exact p | MNE | the same |
| Clusters without a threshold in 600 made-up groups of noise, at p < 0.05 | | 21 |
| Effect sizes and their intervals | SciPy, R (effectsize) | 1e-8 |
| Analysis of variance: one to three factors, groups of different size | MNE, SciPy, R (afex) | 1e-8 |
| Clusters of F | MNE | the same clusters, p within chance |
| Copies as BrainVision, of EDF, EEGLAB and BrainVision with pauses | MNE | 1e-7 of the value, from 32-bit floats |
| Epochs kept around stretches marked as bad | MNE | the same |
| Responses to loudness, words and their length during a public audiobook, 128 channels | MNE (`ReceptiveField`) | 1e-13 |
| Their predictions of parts left out | NumPy, step by step | 1e-16 |
| 200 made-up signals followed, at p < 0.05 | | 12 |
| Bad electrodes made up from the others (at the same places) | MNE | half a step of the file, from rounding |
| Electrode places | MNE | 0.05 mm, from rounding |

**On many kinds of files:** [`compare_openneuro.py`](../tests/compare_openneuro.py) takes one recording from every OpenNeuro dataset that has EDF, BDF or
BrainVision files, up to 24 MB of each. On 30 December 2026 these were 338 datasets. bleeg and MNE both read 323 of them, with the same samples in all.
Both refuse the other 15: in 14 the BrainVision header names a data file that was renamed since, and one BDF header is damaged. The first run, before some fixes,
found that bleeg refused files with an empty channel and left the electrodes of numbered caps out of the average reference.

### Sleep

How often `bleeg sleep` and the experts give a half minute the same stage. None of these people were among the 209 nights that it learned from, and of the third set it has seen no night at all: other electrodes, another recorder and older rules of scoring. Experts agree with each other on about 83 % ([Rosenberg and Van Hout 2013](https://doi.org/10.5664/jcsm.2350)).
The middle night of each set, and Cohen's kappa:

| Nights | One to six electrodes | with the eyes | with eyes and chin |
|---|---|---|---|
| 38 patients of a sleep clinic ([HMC](https://physionet.org/content/hmc-sleep-staging/), CC BY 4.0) | 77 %, 0.65 | 80 %, 0.72 | 82 %, 0.74 |
| 35 nights at home ([BOAS](https://openneuro.org/datasets/ds005555), CC0; three experts) | 81 %, 0.68 | 84 %, 0.71 | 85 %, 0.73 |
| 77 nights ([Sleep-EDF](https://physionet.org/content/sleep-edfx/), ODC-BY 1.0; Fpz-Cz and Pz-Oz) | 74 %, 0.63 | 78 %, 0.69 | |

[YASA](https://github.com/raphaelvallat/yasa) 0.8, a much used program that learned from other nights than these, had 79 % on 16 of the Sleep-EDF nights, on which bleeg had 79 % as well, and 74 % on 19 of the HMC nights with one electrode, eyes and chin, on which bleeg had 84 %, but
bleeg knows that clinic. Of N1 it finds a quarter to a third, and in the home nights only 40 % of N3 when it sees the eyes too.

**On EEGLAB files:** of one `.set` file from each of 152 OpenNeuro datasets, bleeg reads all but four on 31 December 2026: three name a `.fdt` file that isn't there under that name, and one is cut off.
Four that MNE stumbles over are among those it reads. For most of them only the header was compared, because their samples are large.

Where they differ:

- **High-pass below 0.3 Hz:** the two continue the signal differently beyond its ends. At 0.1 Hz single samples differ by up to 10 µV in the first
  and last five seconds, and by up to 0.2 µV from 10 to 20 seconds. Nobody knows the true values there: with a high-pass
  at f Hz, don't trust the first and last 2/f seconds, in either tool.
- **Annotations after a pause:** bleeg moves them to their samples. MNE leaves them late by the length of the pause.
- **Lengths of annotations** written with a plus sign, against the standard: bleeg reads them as lengths, MNE takes them for the time of the annotation (ds004279).
- **Annotations behind the end of the data:** bleeg lists them, MNE leaves them out.
- **Trigger codes that stand for one sample** between two others: `mne.find_events` takes them for events of their own. bleeg takes them for inputs that didn't switch in the same moment, and leaves them out.
- **Date of a FIF recording:** MNE gives the time at which the scanner was started, bleeg that of the first sample. Both in UTC, as the file has it.
- **Neighbours of MEG sensors:** bleeg flattens the helmet as it sat on the head, MNE as it is built, so about one pair of ten is another.
- **Standard error:** bleeg divides by n - 1 like SciPy, MNE's `standard_error()` by n.
- **Greenhouse and Geisser:** bleeg's epsilon is that of R. MNE leaves the effect itself in the covariances, so its corrected p is another.
- **ICA** starts at random and gives other components each time, in MNE too. The blink component matched MNE's with a correlation of 0.98 or more in three
  recordings. Of the 64 components of a two-minute recording, only 13 to 17 agreed with MNE's above 0.95, and MNE with another seed did no better (14 to 20).
- **Maps** between the electrodes: bleeg uses spherical splines, MNE another method. At the electrodes both show the measured value.

## Speed

![Five jobs on a one-hour recording with 23 channels](speed.svg)

*chb01_03 of the [CHB-MIT Scalp EEG Database](https://physionet.org/content/chbmit/1.0.0/): one hour, 23 channels, 256 Hz. Shorter is better.*

Milliseconds, the median of seven runs with the file in the disk cache:

| | bleeg | MNE | pyedflib | edfio |
|---|---:|---:|---:|---:|
| **One hour, 23 channels, 256 Hz** | | | | |
| ten seconds from the middle | 0.4 | 1.7 | 1.8 | 0.5 |
| the whole recording | 68 | 89 | 644 | 69 |
| the whole recording, filtered | 197 | 663 | | |
| the whole recording, power spectra | 205 | 637 | | |
| ICA, 23 channels | 258 (109 rounds) | 2168 (74 rounds) | | |
| start, filter ten seconds, save CSV | 7.6 | 826 | | |
| start, power spectra of the hour, save CSV | 77 | 1376 | | |
| start, ICA, save CSV | 321 | 3190 | | |
| **Two minutes, 64 channels, 160 Hz** | | | | |
| ten seconds from the middle | 0.7 | 4.5 | 3.9 | 1.0 |
| the whole recording | 1.8 | 6.9 | 40 | 3.2 |
| the whole recording, filtered | 6.6 | 43 | | |
| the whole recording, power spectra | 9.8 | 38 | | |
| load, filter, two averages of 15 epochs in all | 7.2 | 52 | | |
| cluster test, 15 epochs, 1000 orders | 48 | 609 | | |
| ICA, 64 channels | 495 (156 rounds) | 1353 (136 rounds) | | |
| start, filter ten seconds, save CSV | 12 | 828 | | |
| start, two averages, save CSV | 14 | 855 | | |
| start, ICA, save CSV | 580 | 2157 | | |

What that means (single jobs vary by 10 to 60 % between runs, so take the ratios roughly):

- **Filtering and power spectra take about a third of MNE's time** on the hour. MNE's own default, a long FIR filter, takes 413 ms for the hour,
  about twice as long as bleeg's Butterworth filter.
- **Loading a long recording is not a strength.** edfio is as fast, and the lead over MNE is small and uncertain.
- **Averages take about a seventh and the cluster test about a thirteenth of MNE's time.**
- **ICA takes about a third of MNE's time on 64 channels and an eighth on 23.** It uses all four cores; the rest of the library in this table uses one. Both start at random and need
  different numbers of rounds, so another seed changes the ratio.
- **The command line uses all cores** for spectra, bands, rhythms, time-frequency maps, connections, sleep, ICA, `repair`, `measures` and CSV. Results don't depend on how many there are.
- **Starting is where most of the difference is.** MNE spends most of a second or more on being loaded. Inside a running notebook that is gone.
- **Many contacts at a high rate** (30 seconds of 192 made-up channels at 2048 Hz, measured apart from the table): the average reference, a band-pass and three notches take 0.4 s, and 1.1 s
  or more with MNE's default filters. High gamma in eight parts takes 1.4 s, and 5.3 s with MNE's filters and Hilbert transforms.

Not measured: graphics cards, and the browser itself, where bleeg uses one core.

A third file, a [22-hour sleep recording](https://physionet.org/content/sleep-edfx/1.0.0/), isn't in the table: its channels have different sample rates.
MNE brings them all to the highest one and bleeg keeps them as they are, so the two do different work.
The numbers for it, and all peaks of memory, are in [`bench/results.jsonl`](../bench/results.jsonl).

Repeat it with [`bench/compare.py`](../bench/compare.py). EDFbrowser and EEGLAB weren't measured: one is a desktop program and the other needs MATLAB.

## What each can do

| | bleeg | MNE | pyedflib | edfio |
|---|---|---|---|---|
| Read EDF, EDF+ and BDF | yes | yes | yes | yes |
| Open interrupted recordings (EDF+D) | yes | yes | no | yes |
| Read other formats | BrainVision, EEGLAB, Nihon Kohden, Persyst, EGI, FIF, CTF | about 30 readers | no | no |
| Write a cleaned recording | EDF and BDF as they were, anything but MEG as BrainVision | EDF, BrainVision, EEGLAB, FIF | EDF, BDF | EDF |
| Skip stretches marked as bad | yes | yes | no | no |
| Band-pass, notch | yes | yes | no | no |
| Average, ear or any other reference; bipolar montages | yes | yes | no | no |
| Look at traces | in a browser, one file of 1.5 MB | window from Python | no | no |
| Remove the patient | yes | yes | by hand | yes |
| Use it without Python | in a browser, Node, command line | no | no | no |
| Power spectrum, frequency bands | yes | yes | no | no |
| Epochs, averages, evoked potentials | yes | yes | no | no |
| Artefact removal (ICA) | FastICA | FastICA, Infomax, Picard | no | no |
| Make up bad electrodes | yes | yes | no | no |
| Find bad channels | on the head | yes, EEG and MEG in other ways | no | no |
| t-tests, analysis of variance, cluster permutation test | yes | yes | no | no |
| Effect sizes with intervals; a table of trials for R | yes | the table | no | no |
| Following speech or another signal that goes on (temporal response functions) | yes, from the sound file and a table of words | yes, from arrays | no | no |
| Threshold-free clusters (TFCE); clusters in maps of time and frequency over people | yes | yes | no | no |
| Maps of the head | yes | yes | no | no |
| Connections between electrodes | yes, three measures with a test | yes, many more, in MNE-Connectivity | no | no |
| Rhythms apart from the background | yes | in specparam | no | no |
| Microstates | yes | in pycrostates | no | no |
| Decoding from single trials | yes | with scikit-learn | no | no |
| Stages of sleep | yes | in YASA | no | no |
| Time-frequency maps | yes, Morlet wavelets | yes, more methods | no | no |
| Source localisation | no | yes | no | no |
| Years of use in published research | no | yes | yes | some |

## Limits

**Measures of long recordings.** For speed the envelopes behind events and phases are kept at a quarter or a sixteenth of the sample rate and their usual size is
taken from every fourth value, so a count can differ by a few events per minute from one at the full rate. `spikes` counts sharp waves by their size alone and
doesn't know artefacts.

**Inside the skull.** Contacts are told from electrodes on the head by their names alone, by rows of numbers that no cap has. Checked against the channel lists of 16 public datasets; what is missed are mostly electrodes with one or two contacts.
Unused inputs with such names count as contacts too, so name them, and bad contacts, with `bad`. Caps with names of their own could be mistaken; among 338 public recordings only the
implanted ones changed. More than 18 contacts on one electrode are taken for a grid with rows of eight. Lists of bad channels (BIDS `channels.tsv`), places in the brain and the subtraction of white matter aren't there.

**Bad electrodes.** Tried on 32 public recordings of rest with 64 electrodes ([`compare_repair.py`](../tests/compare_repair.py)), each with six planted faults: a flat, a noisy and a disconnected electrode were found in all 32,
also when it was disconnected for 70 % of the time only, and one that was eight times too large in 28. One that was disconnected for a quarter of the time counts as good. Without planted faults 5 of the 2048 electrodes were called
broken; nobody has checked those by eye. Strong muscles at the temples can look like a noisy electrode. What is made up is an estimate that adds nothing new: its correlation with what the electrode really showed was 0.89 in the median recording, and
below 0.5 in five, so don't draw conclusions from a repaired electrode alone. The recording's own reference, if it is kept as a channel of zeros, is called flat.

**Power of a band over time** varies as slowly as the parts of 10 Hz are wide, so a sudden start looks spread over about 50 ms to both sides. Remove the mains hum inside the band with several notches.

**Time-frequency maps.** Slow waves are blurred in time and fast ones in frequency: with five cycles, a wave of 10 Hz spreads over about 80 ms to both sides and one of 2 Hz over about 400 ms. What follows an event at once therefore also leaks a little into the time before it. End the baseline earlier, such as `--baseline -0.5:-0.1`, when that matters.
`group` tests maps over people. They are in the command line and the viewer, not in JavaScript or Python.

**No source localisation.** The calculation works in Blood and agrees with MNE's, but it isn't part of bleeg. With an assumed head shape
instead of the person's MRI, a single source was found 10 to 15 mm off (median), and in one case of ten it was off by more than 18 to 28 mm. When two places were active at once, as in
the response to a sound, a single dipole landed about 5 cm from either and still explained 95 % of the voltages. Nothing in the result gives
that away. These numbers rest on one head model. Use MNE with the person's MRI.

**Epochs.** `reject` looks at every voltage among the chosen channels, also ECG and EOG. Like MNE, bleeg drops epochs under annotations that begin with "BAD", and leaves such stretches out of spectra, bands, rhythms, connections, microstates and ICA;
`--keep-bad`, `skip_bad=False` and `skipBad: false` turn that off. `measures`, `sleep`, `repair` and `timefreq` of a whole stretch use everything.

**Statistics.** The p of a cluster says that the conditions differ somewhere, not exactly where or when. Epochs have to be independent of each other, so they may not
overlap in time. Keep their numbers similar when one condition is noisier: with 8 epochs of twice the spread against 30, 9 % of tests without any difference had a p up to 0.05 instead
of 5 %. `bleeg compare` works
within one recording, so its result speaks of that recording and not of people. For a group use `bleeg group`,
or give `clusterTest` or `tTest` one average per person.

**Analysis of variance.** One factor between people and up to two inside them. Two factors between people, covariates and mixed models aren't there; for those write a
table with `trials` and use R. F takes the groups to vary alike, unlike the t-test here, which is Welch's. The cluster test of an interaction of two factors inside people flips signs, which takes the
noise to be symmetric. In 1000 maps of noise it gave 4.6 % false alarms, three groups 5.3 %, group × condition 5.0 %, and three conditions 5.0 % of 6000.

**Effect sizes.** For pairs, d is over the spread of the differences (d_z), so don't compare it with the d of two groups. For single trials it is small, because one trial is noisy.

**Connections.** They are between electrodes and not between places in the brain. A muscle or a loose electrode with a rhythm of its own can make many of them, above all beyond 20 Hz, so clean first. The reference matters: a
single electrode as reference is part of every channel. Two sources with a steady delay that both reach many electrodes give many lines, not one. Around events the response itself is part of what channels share.

**Following a sound.** The response is that of a linear model: what the brain does with one loud moment is taken to add up over all of them. Good predictions are small numbers; with speech a correlation of 0.05 to 0.1 is usual, and three minutes of one listener
are often too little to be sure. Of three people who heard the same three minutes, one was predicted better than by luck, so measure for ten minutes or more, or test over people with `group`. Signals that go together, such as loudness and the start of
words, share what they explain; compare the fit with and without one to see what it adds. Loudness is that of the whole sound and not of single pitches. One recording is learned from at a time.

**Rhythms and background.** The background is a straight line; one that bends (a knee), as often inside the skull or over a range beyond 40 Hz, isn't fitted, so look at the picture. Where hills overlap, several ways to
take them apart fit about as well: of 960 channels, the same rhythms came out as in specparam but for 28 of 2651, with middles that differ by more than 1.6 Hz in 1 % of them. Muscles make the line flatter. Rhythms aren't followed over time.

**Microstates.** Every recording gets as many patterns as asked for, whether it has them or not. In one of the 16 recordings four patterns explained only a fifth, and there each search and each program finds others; a note says so. The mean length depends on how short
states are smoothed away: `microstates` takes the shortest first, pycrostates goes from left to right and gets 13 ms more on average, so compare lengths only within one program. The filter matters as well. There is no test of which state follows which, and no maps over a group of people.

**Decoding.** It says that the signal differs, not what in the brain does: eye movements, muscles and the time in the recording tell events apart as well. Every person is learned from anew; what was learned from one isn't used for another. There are two events at a time, and
no maps of what it learned; look at `average` and `effect` for those. The mean of all trials to which `--power` compares each takes in those that are judged, though not their events.

**Sleep.** It learned from adults only; children sleep differently, and so do mice. A short nap or half a night is judged worse, because there is less to compare with. Medicines, epilepsy and
damage to the brain can change the waves that it looks for. It is no replacement for an expert, least of all for a diagnosis.

**ICA.** Without an EOG channel, sideways eye movements are mostly missed. Blinks can be split over several components, and then some stay. Look at the
maps before you remove anything. Only blinks and heartbeats are proposed. The fit uses data above 1 Hz and the removal applies to everything, so slow drifts change too.

**MEG.** Read are raw FIF files, also those that go on in further files, and CTF folders (.ds). Not read are compressed files (.fif.gz), FIF files with epochs or averages, and the formats of KIT, BTi/4D and
other scanners. Nothing in MEG can be written or de-identified. The projections in the file are the only way here to take out noise from outside. Maxwell filtering (SSS, tSSS) isn't there, and neither is
moving the head to one place. A recording made with MaxShield can't be trusted without that filter, and bleeg says so: run MaxFilter or `mne.preprocessing.maxwell_filter` first and open what it
writes. CTF signals keep the noise compensation with which they were stored. In a head map, the two gradiometers at one place become one strength without a sign.
ICA of 102 magnetometers over eight minutes at 1100 Hz took five minutes on one core and ended before it had settled. With `components` at 30 it settled in 50 seconds and found the heartbeat as well.

**BrainVision.** Text data, big-endian and UINT_16 samples are refused, and so are frequency data. Electrode positions and impedances aren't read. A break without dates, or with dates that contradict the samples, has an unknown length, and no time of day
is shown after it. Copies of any format but MEG are written as BrainVision, with 32-bit floats, so they can differ from the original in the seventh digit. They hold neither the reference, nor what the recorder filtered, nor which channels were marked as bad.

**EEGLAB.** Read are `.set` files of any MATLAB version since 5, with the samples inside or in a `.fdt` or `.dat` file. Epochs are read one after the other with a break between them, and a boundary event is a break too. An event
between two samples keeps its place. The date isn't in such a file. ICA weights, epoch fields other than the events, and what a study adds aren't read. A channel's kind comes from its type if EEGLAB was told one, otherwise from its
name. Samples packed inside the file are unpacked in memory. The Python package doesn't read `.set` files; load them with MNE and pass the arrays.

**Nihon Kohden, Persyst and EGI.** Checked on the few files that MNE tests with, so other recorders and versions may hold surprises. Of Nihon Kohden the `.EEG`, `.21E` and `.LOG` are read, and events that aren't UTF-8 (Chinese, Japanese) come out garbled. Its clock has whole seconds, so
the length of a pause is only as exact as that. Of EGI the net is read from `.mff` folders, not the sensors on the second amplifier (ECG, breathing, `signal2.bin`), averages, or the older `.raw`. Persyst files with several stretches of time show the pauses between them, which MNE leaves out.

**Interrupted recordings.** No public EDF+D file with a real pause was found, so this was checked on made-up files and on a real recording with 30 seconds cut out.

**Events on the trigger channel** of EDF and BDF files (Status, Trigger) are read when the file holds no annotations. Checked against MNE and the authors' tables on the first 16 MB of a recording from each of 47 public datasets, 38 of which had events there
([`compare_events.py`](../tests/compare_events.py)). bleeg finds every event that MNE's `find_events` does when that is told which inputs count, and some more: a code that follows a higher one directly, and codes that stay until the next one, where MNE
has to be told. It leaves out the upper eight inputs that are always on. A switch or light sensor on inputs of its own changes the number, so such events can have odd names.

**Events in a separate table** (BIDS `events.tsv`) are found only beside the recording and by its name, not in a folder above it. They are named by the first of these columns that says something: `trial_type`, `event_type`, `event_name`, `value`, `event_value`, `type`. For other columns
give the events as `notes` in Python and JavaScript; the [gallery](../examples/gallery/README.md) shows how. A table whose times aren't in seconds is refused when most of them lie after the end of the recording. In an interrupted recording the times are taken to leave out the pauses.

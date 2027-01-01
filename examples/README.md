# Examples

- [`alpha.mjs`](alpha.mjs): alpha rhythm second by second, in Node.
- [`viewer.html`](viewer.html): the viewer in a page of your own.
- [`recordings`](recordings/README.md): three real recordings to try, small enough to keep here.
- [`gallery`](gallery/README.md): eleven questions over groups of people, with figures, in Node.
- [`../demos`](../demos): the same questions asked of MNE and bleeg, for several people at a time.

The commands below use public recordings and were run as they stand. [Build](../docs/BLOOD.md#building) the command line first. Then:

```
export PATH="$PWD/build:$PATH"
P=https://physionet-open.s3.amazonaws.com
```

## Close your eyes

```
curl -O $P/eegmmidb/1.0.0/S001/S001R01.edf -O $P/eegmmidb/1.0.0/S001/S001R02.edf
bleeg bands S001R01.edf open.csv --channels O1,Oz,O2
bleeg bands S001R02.edf closed.csv --channels O1,Oz,O2
```

Alpha at Oz is 233 µV² (14 % of the power from 1 to 45 Hz) with open eyes and 2885 µV² (64 %) with closed eyes. It rises in all of the first 20 people of
this database, 4.5-fold on average (geometric mean).

For a map of the head, leave out `--channels` and draw the table:

```
bleeg bands S001R02.edf all.csv
bleeg map all.csv closed.svg
```

## A night by sleep stage

```
curl -O $P/sleep-edfx/1.0.0/sleep-cassette/SC4001E0-PSG.edf -O $P/sleep-edfx/1.0.0/sleep-cassette/SC4001EC-Hypnogram.edf
bleeg bands SC4001E0-PSG.edf stages.csv --each-note --notes SC4001EC-Hypnogram.edf --channels "EEG Fpz-Cz" --from 30000 --seconds 24000
```

| Stage | 1 | 2 | 3 | 4 | REM |
|---|---:|---:|---:|---:|---:|
| Delta, µV² | 58 | 159 | 396 | 820 | 38 |

The recording lasts 22 hours, so `--from` and `--seconds` choose the night. Awake shows 174 µV² there.

## A tone that doesn't fit

A BrainVision recording. Most tones have 80 dB, some have 70 dB.

```
U=https://s3.amazonaws.com/openneuro.org/ds006018/sub-013/eeg/sub-013_task-auditoryoddball_eeg
curl -O $U.eeg -O $U.vhdr -O $U.vmrk
bleeg average sub-013_task-auditoryoddball_eeg.vhdr tones.csv --events "Stimulus/S 80,Stimulus/S 70" --channels Fz --reference LM+RM --low 0.1 --high 30 --after 0.5 --reject 100
```

262 epochs of the frequent tone and 69 of the rare one are kept. From 145 to 245 ms after the marker the mean at Fz is 0.7 µV for the frequent tone and
-4.4 µV for the rare one. (The sound comes about 20 ms after its marker.) This person was chosen because the difference is clear. Over 12 people it is
-2.1 µV, and below 0 in 11 of them.

## A tone in the magnetic field

MEG from a CTF scanner with 274 sensors, 1.2 GB. The folder holds many files, so this fetches it with the [AWS command line](https://aws.amazon.com/cli/), which needs no account here.

```
D=sub-0001_task-AEF_run-01_meg.ds
aws s3 cp --no-sign-request --recursive s3://openneuro.org/ds000246/sub-0001/meg/$D $D
bleeg average $D tones.csv --events standard,deviant --channels mag --low 1 --high 40 --before 0.1 --after 0.4
bleeg map tones.csv tones.svg --at 0.1 --places $D
```

![Two maps of the head: a red and a blue patch side by side over the left ear](../docs/meg.svg)

200 frequent and 41 rare tones. After a tenth of a second the field leaves the head on one side of the left auditory cortex and enters it on the other. The strongest sensor, MLP56,
reaches 186 fT after 0.109 s for the frequent tone and 210 fT for the rare one. Without the filters, the averages of MNE are the same to twelve digits.

## Do two conditions differ?

```
curl -O $P/eegmmidb/1.0.0/S001/S001R04.edf
bleeg compare S001R04.edf fists.csv --events T1,T2 --permutations 10000
```

Eight epochs of imagining the left fist against seven of the right. All 6435 ways to divide them are compared, and one of 63 clusters has a p up to 0.05
(p = 0.015). This shows the command and proves nothing about movement: it is one person with 15 trials, and the eyes weren't corrected for.

## A test over people

Do target letters give a larger P3 than others? Fetch the recordings of 30 people with `node examples/gallery/fetch.mjs DATA oddball` (Node 22 or newer), write one table of averages per person
and condition, and test them against each other:

```
targets=$(for a in 1 2 3 4 5; do printf ",Stimulus/S $a$a"; done | cut -c2-)
others=$(for a in 1 2 3 4 5; do for b in 1 2 3 4 5; do [ $a = $b ] || printf ",Stimulus/S $a$b"; done; done | cut -c2-)
for f in DATA/ds006018/*/eeg/*visualoddball_eeg.vhdr; do
  p=$(basename $f _task-visualoddball_eeg.vhdr)
  bleeg average $f target-$p.csv --events "$targets" --together --channels Pz --reference LM+RM --low 0.1 --high 30 --reject 150
  bleeg average $f other-$p.csv --events "$others" --together --channels Pz --reference LM+RM --low 0.1 --high 30 --reject 150
done
bleeg group p3.csv target-*.csv --against other-*.csv --window 0.3:0.6
```

At Pz the target is 5.96 µV higher (95 % interval 4.76 to 7.16), in 29 of 30 people, t(29) = 10.17, p = 4e-11.

## Mixed models in R

The same tones for 12 people. Fetch their recordings as above (sub-001, 013 to 018, 020 to 024), then write one table each, with a row per tone:

```
for f in sub-*.vhdr; do
  bleeg trials $f ${f%.vhdr}.csv --events "Stimulus/S 80,Stimulus/S 70" --window 0.145:0.245 --channels Fz --reference ears --low 0.1 --high 30 --after 0.5 --reject 100
done
```

In R:

```r
library(lme4)
trials <- do.call(rbind, lapply(Sys.glob("sub-*.csv"), read.csv))
summary(lmer(Fz ~ event + (1 + event | recording), trials))
```

The frequent tone is 2.07 µV above the rare one (standard error 0.52, t = 3.9), from 3945 tones of 12 people. R leaves out the dropped ones by itself.

For one person, `bleeg effect` with the same options and `--events "Stimulus/S 70,Stimulus/S 80"` gives the size: for sub-013 -5.1 µV (95 % interval -9.3 to -0.9), d = -0.33 (-0.60 to -0.07).

## Blinks out

```
curl -o s06rc01.edf $P/erpbci/1.0.0/s06/rc01.edf
bleeg ica s06rc01.edf clean.edf --remove blinks --components 20 --reference EARL+EARR
```

One of 20 components goes: its correlation with the eye channel VEOGR is -0.91. Everything else is written as it was.

## Where the recordings come from

- EEG Motor Movement/Imagery Dataset ([eegmmidb](https://physionet.org/content/eegmmidb/1.0.0/)), Schalk et al. 2004, IEEE TBME 51:1034.
- Sleep-EDF Expanded ([sleep-edfx](https://physionet.org/content/sleep-edfx/1.0.0/)), Kemp et al. 2000, IEEE TBME 47:1185.
- ERP-based Brain-Computer Interface recordings ([erpbci](https://physionet.org/content/erpbci/1.0.0/)), Citi et al. 2010, J Neural Eng 7:056006.
- [OpenNeuro ds006018](https://openneuro.org/datasets/ds006018), Isbell et al. 2025, Scientific Data 12, doi 10.1038/s41597-025-05209-z, CC0.
- [OpenNeuro ds000246](https://openneuro.org/datasets/ds000246), the auditory example of Brainstorm: Bock, Donhauser, Tadel, Niso and Baillet, CC0.

The first three are on PhysioNet (Goldberger et al. 2000, Circulation 101:e215) under the Open Data Commons Attribution License 1.0.

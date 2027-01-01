# Eleven questions, answered with public recordings

Each script reads the recordings of a group, computes one thing that is known from the literature, tests it over people and draws it, in JavaScript
with bleeg's own engine. The windows, bands and electrodes were set before the first look at the result, and the people are the first ones in each database, not the best.
For developers, [`tests/compare_gallery.py`](../../tests/compare_gallery.py) computes a part of every script's numbers again with MNE.

```
node examples/gallery/fetch.mjs DATA oddball        # or several names, or none for all eleven (33 GB)
node examples/gallery/oddball.mjs DATA
```

This needs Node 22 or newer and nothing else. The figures go to `examples/gallery/figures`. The command line can do such tests too:
[a letter that matters, without a script](../README.md#a-test-over-people).

| | Recordings | Result |
|---|---|---|
| [Ageing](#the-alpha-rhythm-slows-with-age) | 150 people, EDF | alpha 0.08 Hz slower per ten years, r = -0.22 |
| [Sedation](#propofol-brings-alpha-to-the-front) | 20 people, BrainVision | frontal alpha 5.6 times as strong |
| [Seizures](#a-seizure-from-far-away) | 22 people, EDF | power up by 5.7 dB within 20 seconds |
| [Faces](#faces-and-the-n170) | 18 people, BDF, `events.tsv` | N170 larger by 3.4 µV |
| [Symmetry](#symmetry) | 24 people, BDF, trigger channel | 2.8 µV more negative |
| [A rare letter](#a-letter-that-matters) | 30 people, BrainVision | P3 larger by 6.0 µV |
| [Mistakes](#noticing-a-mistake) | 27 people, BrainVision | 8.0 µV more negative |
| [Nonsense](#a-sentence-that-ends-in-nonsense) | 19 people, BDF, `events.tsv` | N400 larger by 2.7 µV |
| [Flicker](#which-light-is-it) | 11 people, BrainVision | the right light of three in 78 % of trials |
| [Mice](#how-a-mouse-sleeps) | 10 mice, EDF of up to 3 days | theta in REM, slow waves in NREM sleep |
| [Seeing](#seeing-from-inside-the-skull) | 9 people with electrodes in the brain, BrainVision, `events.tsv` | high gamma up by 2.6 dB |

These are demonstrations of a tool, not new findings, and nothing here is for diagnosis.

## The alpha rhythm slows with age

![Alpha frequency against age](figures/ageing.svg)

Eyes closed, three minutes per person, 30 people from each decade. The centre of the power from 7 to 13 Hz at the back of the head falls from 10.0 Hz in the
twenties to 9.7 Hz in the sixties (p = 0.007, 95 % interval of r: -0.37 to -0.06). The effect is real and small: age tells little about one person's alpha.
[`ageing.mjs`](ageing.mjs), `spectrum`.

## Propofol brings alpha to the front

![Map of the change of alpha power](figures/sedation.svg)

Alpha power sedated against awake, both with closed eyes. It grows 5.6-fold at F3, Fz and F4 (20 of 20 people) and 1.6-fold at O1, Oz and O2 (14 of 20,
p = 0.047), so the front gains more in 19 of 20. The cluster test finds one cluster of 56 electrodes (p = 0.0002). [`sedation.mjs`](sedation.mjs), `spectrum`,
`clusterTest`, `topography`.

## A seizure from far away

![Power around the start of a seizure](figures/seizures.svg)

Mean power from 1 to 30 Hz of all bipolar lines, around the start that experts marked. The blue line is the person whose head moves below. The seizures last 20 to 171 seconds, so
the mean falls as one after the other ends. In the first 20 seconds it is 5.7 dB above the level of three to one
minutes before (19 of 22 people, p = 0.00002). In the last 20 seconds before the start there is no clear change (0.5 dB, p = 0.27). In three people the
power doesn't rise, and movement raises power too, so this is no detector. [`seizures.mjs`](seizures.mjs), `spectrum` piece by piece.

![One head from above: the colours change second by second through a seizure](figures/seizure-moving.gif)

One seizure of 115 seconds, second by second. To look at the seizures of all 22 people, download [`seizure-moving.html`](figures/seizure-moving.html) and open it. Choose a person in the
list or click a line of the chart, and that person's line turns blue while the head shows the same seizure. The bar under the head moves through time by hand. They differ a lot. In person 11 the power rises mostly on the left, in person 9 everywhere within seconds, and in person 14 it falls.
Red is more power than in the minutes before, up to 18 dB, and blue is less. Neighbouring seconds are blended here, and at the rim, beyond the outer dots, the colours are only a guess.
Loose electrodes show as sudden blue, as in persons 8 and 19.

How the seizure in the picture spreads: from 15 to 45 seconds the power at the
left temple (F7-T7) is 8 to 9 dB above the minutes before, at the right one (F8-T8) only 1 to 2 dB. After 45 seconds the right side follows, and both reach about 12 dB. At the end
it stops everywhere at once. This person (chb05) was picked from the 22 because the spread shows well; in many others the power rises everywhere at nearly the same time. The scalp
shows where the signals arrive, not where in the brain they begin.

## Faces and the N170

![Response to faces and scrambled faces](figures/faces.svg)

One run of six per person, about 100 faces and 50 scrambled ones. From 150 to 190 ms the response at the lower right of the back of the head is 3.4 µV more
negative for faces (16 of 18 people, p = 0.0005). The events come from a table, `events.tsv`, and are given as `notes`. [`faces.mjs`](faces.mjs), `average`.

## Symmetry

![Response to symmetric and random patterns](figures/symmetry.svg)

![Map of the difference](figures/symmetry-map.svg)

Symmetric patterns leave PO7 and PO8 2.8 µV more negative from 300 to 1000 ms, in all 24 people (p = 1e-7). The cluster test over all electrodes and times
finds the same from about 200 ms on (p = 0.001). The map shows the median, because one noisy electrode of one person shaped the mean. The events come from the
trigger channel of the BDF file; `triggers` in [`common.mjs`](common.mjs) shows how. [`symmetry.mjs`](symmetry.mjs), `average`, `clusterTest`, `topography`.

## A letter that matters

![Response to target letters and others](figures/oddball.svg)

Five letters come equally often, and one of them is the target. From 300 to 600 ms Pz is 6.0 µV more positive for the target (29 of 30 people, p = 5e-11).
[`oddball.mjs`](oddball.mjs), `average`.

## Noticing a mistake

![Response to wrong and right presses](figures/errors.svg)

In the first 100 ms after a wrong press FC1 and FC2 are 8.0 µV more negative than after a right one, in all 27 people (p = 4e-8). Three of the first 30
people were left out because fewer than 65 % of their presses count as correct, one of them probably with the buttons the other way round. That rule was made
after seeing the presses and before seeing the EEG. [`errors.mjs`](errors.mjs), `average` with its own baseline.

## A sentence that ends in nonsense

![Response to last words that make sense and last words that don't, at Fz, Cz and Pz](figures/nonsense.svg)

![Map of the difference](figures/nonsense-map.svg)

"He puts gas in his chest." In 1980 Marta Kutas and Steven Hillyard found that the voltage dips after a last word that makes no sense, most at about 400 ms: the N400.
Their recordings aren't public. These are newer ones of the same idea, analysed with the electrodes, the baseline and the window of 1980. From 300 to 600 ms Cz is 2.7 µV more negative after nonsense
(18 of 19 people, p = 0.00003), Fz 2.3 µV (13 of 19, p = 0.002) and Pz 2.4 µV (16 of 19, p = 0.006). The cluster test finds the same from about 290 ms on (p = 0.0002).

It isn't an exact repeat. Here people of 12 to 17 years heard the sentences and then said whether the end was right, and half of the ends were nonsense. In 1980 adults read them word by word, and a quarter were.
The difference is smaller here and largest at about 550 ms. Before this, the same window was tried on
[13 people who read Chinese sentences](https://doi.org/10.5281/zenodo.18362006) and judged them: there it showed no N400, and from 510 to 770 ms the voltage was higher after nonsense.
[`nonsense.mjs`](nonsense.mjs), `epochs`, `clusterTest`, `topography`.

## Which light is it?

![Spectra while looking at lights of 10, 12 and 15 Hz](figures/flicker.svg)

People look at a light that flickers 10, 12 or 15 times a second, and the spectrum at the back of the head shows peaks at that frequency and its double. Taking the
light whose peaks stand out most gives the right one in 78 % of 275 trials of four seconds; guessing would give 33 %. It works for everyone and not equally
well: 44 to 96 %. Nothing is trained. Of the first 12 people one has a file that ends before the first light. [`flicker.mjs`](flicker.mjs), `spectrum`.

## How a mouse sleeps

![Spectra of three stages](figures/mice.svg)

The first 12 hours of two mice from each of five laboratories. REM sleep has a theta rhythm around 7 Hz: 39 % of the power lies between 6 and 10 Hz, and 22 %
in NREM sleep (9 of 9 mice, p = 0.0004). NREM sleep has more slow waves than waking (39 and 31 %, 8 of 9, p = 0.007). One of the ten mice was recorded for half an
hour only, without REM sleep. [`mice.mjs`](mice.mjs), `spectrum` with `during` and `notes`.

## Seeing, from inside the skull

![High gamma power after a picture appears](figures/looking.svg)

Nine people had electrodes on or in the brain to find the source of their epilepsy, and looked at patterns for half a second each. High gamma power (70 to 150 Hz) shows which
places are busy. One run of 36 pictures picks the five contacts per person whose power rises most reliably. In another run it rises there by 2.6 dB between 0.1 and 0.5 s
(9 of 9 people, p = 0.009), and by 0.2 dB at all other contacts (7 of 9, p = 0.07). How much differs a lot, from 0.3 to 7.2 dB, because the electrodes were placed where
the doctors needed them. [`looking.mjs`](looking.mjs), `epochs` with `power` and `bad`.

## Where the recordings come from

| | Dataset | Licence |
|---|---|---|
| Ageing | [ds005385](https://doi.org/10.18112/openneuro.ds005385.v1.0.3), Dortmund Vital Study, Wascher et al.; [protocol](https://doi.org/10.2196/32352) | CC0 |
| Sedation | [ds005620](https://doi.org/10.18112/openneuro.ds005620.v1.0.0), Bajwa et al. | CC0 |
| Seizures | [CHB-MIT Scalp EEG Database](https://physionet.org/content/chbmit/1.0.0/), Shoeb 2009; Goldberger et al. 2000, PhysioNet, Circulation 101:e215 | ODC-BY 1.0 |
| Faces | [ds003645](https://doi.org/10.18112/openneuro.ds003645.v2.1.0), [Wakeman and Henson 2015](https://doi.org/10.1038/sdata.2015.1) | CC0 |
| Symmetry | [ds004347](https://doi.org/10.18112/openneuro.ds004347.v1.0.0), [Makin et al. 2012](https://doi.org/10.1016/j.neuropsychologia.2012.10.003) | CC0 |
| A rare letter, mistakes | [ds006018](https://doi.org/10.18112/openneuro.ds006018.v1.2.2), [Isbell et al. 2025](https://doi.org/10.1038/s41597-025-05209-z) | CC0 |
| Nonsense | [ds004940](https://doi.org/10.18112/openneuro.ds004940.v1.0.1), [Toffolo et al. 2024](https://doi.org/10.1016/j.neuroscience.2024.10.008); the experiment: [Kutas and Hillyard 1980](https://doi.org/10.1126/science.7350657) | CC0 |
| Flicker | [ds008081](https://doi.org/10.18112/openneuro.ds008081.v1.0.2), Liang and Fan | CC0 |
| Mice | [ds006366](https://doi.org/10.18112/openneuro.ds006366.v1.0.1), [Rose et al.](https://doi.org/10.1093/sleepadvances/zpaf025) | CC0 |
| Seeing | [ds004194](https://doi.org/10.18112/openneuro.ds004194.v3.0.0), [Groen et al. 2022](https://doi.org/10.1523/JNEUROSCI.1812-21.2022) | CC0 |

No recordings are kept in this repository.

# Blood, the command line and building

## The package

The library is the package `bleeg` in `core/`. It asks for no capabilities: it can't touch files, the network or the clock. The comments above
each function are the reference.

| File in `core/src` | |
|---|---|
| `edf.blood` | header, samples, annotations: `parse`, `Recording.samples`, `Recording.notes`, `Recording.find` |
| `montage.blood` | what is measured against what: `Montage`, `Recording.longitudinal`, `Recording.transverse`, `Recording.ears` |
| `trace.blood` | filters, lines for the screen: `Recording.values`, `Recording.draw` |
| `spectrum.blood` | power per frequency: `welch`, `Spectrum.band`, `stretches` |
| `picture.blood` | a page as SVG: `Recording.svg` |
| `clean.blood` | taking the person out: `Recording.clean_header`, `Recording.clean_notes` |
| `sample.blood` | the made-up example |

`wasm/` is the door to JavaScript, `cli/` the command line, `tools/` puts `js/dist` together, `bench/` times the library.

What isn't Blood: `js/src` loads pieces of the file, paints on a canvas and handles buttons and keys.

## The command line

`bleeg` alone lists every command and option. `csv` needs channels of one sample rate; choose them with `--channels`.

`spectrum` and `bands` cut the signal into segments of four seconds that overlap by half, take away each one's mean, weight it with a Hamming window and
average the powers. Bands are delta 1 to 4, theta 4 to 8, alpha 8 to 13, beta 13 to 30 and gamma 30 to 45 Hz; the shares are of 1 to 45 Hz.
`bleeg bands night.edf stages.csv --each-note --notes scoring.edf` gives one row per sleep stage and channel.

## Building

Blood 0.0.28 and clang with wasm-ld. On Ubuntu:

```
sudo apt install clang lld
curl -fsSL https://raw.githubusercontent.com/anomalyco/blood/HEAD/tools/install/install.sh | BLOOD_VERSION=0.0.28 sh
export PATH="$HOME/.blood/bin:$PATH"

sh build.sh                                  # js/dist: the package for browsers and Node, and eeg-viewer.html
blood build cli -o build/bleeg            # the command line
```

Blood is early pre-alpha and changes a lot, so other versions may refuse this source. The files in `js/dist` work without it.

## Tests

```
blood test                                   # the library
node --test js/test/library.test.mjs         # the package in Node
```

The viewer's tests need `playwright-core` and a Chromium, and the outside checks need Python; they say how at the top:
[`js/test/viewer.test.mjs`](../js/test/viewer.test.mjs), [`tests/compare_pyedflib.py`](../tests/compare_pyedflib.py),
[`tests/compare_mne.py`](../tests/compare_mne.py).

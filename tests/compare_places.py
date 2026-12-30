"""Check the electrodes' places, their neighbours and the maps of the head against MNE.

    pip install mne
    sh build.sh && blood build cli -o build/bleeg
    python3 tests/compare_places.py build/bleeg        also needs node, for js/dist
"""
import json, os, re, subprocess, sys, tempfile
import mne, numpy as np
from matplotlib.path import Path
from mne.channels.interpolation import _calc_g

mne.set_log_level("ERROR")
tool, bad = sys.argv[1], 0
package = "file://" + os.path.abspath(os.path.join(os.path.dirname(__file__), "../js/dist/index.js"))

def say(ok, text):
    global bad
    bad += not ok
    print("ok " if ok else "BAD", text)

def ask(what):
    code = f"import {{ place, neighbours }} from {json.dumps(package)}; console.log(JSON.stringify(await {what}));"
    return json.loads(subprocess.run(["node", "--input-type=module", "-e", code], check=True, capture_output=True, text=True).stdout)

# Places: MNE's montage in head coordinates, moved to the middle of the sphere.
OLDER = "T3 T4 T5 T6 M1 M2 A1 A2".split()
name = "colin27" if tuple(map(int, mne.__version__.split(".")[:2])) >= (1, 13) else "standard"
montage = mne.channels.make_standard_montage(f"{name}_1020")
names = montage.ch_names
info = mne.create_info(names, 100.0, "eeg").set_montage(montage)
theirs = np.array([ch["loc"][:3] for ch in info["chs"]])
got = ask(f"Promise.all({json.dumps(names)}.map(place))")
ours = np.array([[p["x"], p["y"], p["z"]] for p in got])
shift = np.array([-0.0010, 0.0145, 0.0386])
worst = np.abs(ours + shift - theirs).max()
say(worst < 0.00011, f"{len(names)} places: largest difference {worst * 1000:.2f} mm")
scalp = [i for i, n in enumerate(names) if n not in OLDER]
radius, centre = mne.bem._fit_sphere(theirs[scalp])
say(np.abs(centre - shift).max() < 0.0001 and abs(radius - 0.099) < 0.0001, f"sphere fitted by MNE: radius {radius * 1000:.1f} mm, centre {np.round(centre * 1000, 1)} mm")

# Neighbours.
S64 = ("FC5 FC3 FC1 FCz FC2 FC4 FC6 C5 C3 C1 Cz C2 C4 C6 CP5 CP3 CP1 CPz CP2 CP4 CP6 Fp1 Fpz Fp2 AF7 AF3 AFz AF4 AF8 F7 F5 F3 F1 Fz F2 F4 F6 F8 "
       "FT7 FT8 T7 T8 T9 T10 TP7 TP8 P7 P5 P3 P1 Pz P2 P4 P6 P8 PO7 PO3 POz PO4 PO8 O1 Oz O2 Iz").split()
S19 = "Fp1 Fp2 F7 F3 Fz F4 F8 T3 C3 Cz C4 T4 T5 P3 Pz P4 T6 O1 O2".split()
for what, some in ("64 channels", S64), ("19 channels", S19), ("every scalp place", [names[i] for i in scalp]):
    part = mne.create_info(some, 100.0, "eeg").set_montage(montage)
    matrix, _ = mne.channels.find_ch_adjacency(part, "eeg")
    want = {(int(a), int(b)) for a, b in np.argwhere(matrix.toarray()) if a < b}
    pairs = {tuple(p) for p in ask(f"neighbours({json.dumps(some)})")}
    show = lambda s: " ".join(f"{some[a]}-{some[b]}" for a, b in sorted(s)) or "none"
    say(pairs == want, f"neighbours of {what}: {len(pairs)} pairs, MNE {len(want)}; only ours: {show(pairs - want)}; only MNE's: {show(want - pairs)}")

# Maps. The outlines in the picture are taken back to the sphere, where MNE's splines have to give the outline's level.
unit = lambda p: p / np.linalg.norm(p, axis=-1, keepdims=True)
S, C, RIM, SIZE = 0.1278, 0.9918, 1.92, 4000

def spline(at, values, to):
    n = len(at)
    system = np.ones((n + 1, n + 1))
    system[:n, :n], system[n, n] = _calc_g(at @ at.T), 0
    w = np.linalg.solve(system, np.append(values, 0))
    return _calc_g(to @ at.T) @ w[:n] + w[n]

def back(points):
    """From radii of the head on the map to directions."""
    far = np.hypot(*points.T)
    angle = far * RIM
    x, y = (points / np.maximum(far, 1e-12)[:, None] * np.sin(angle)[:, None]).T
    z = np.cos(angle)
    return np.stack([x, y * C + z * S, z * C - y * S], 1)

def draw(some, values):
    with tempfile.TemporaryDirectory() as tmp:
        table, out = os.path.join(tmp, "t.csv"), os.path.join(tmp, "o.svg")
        with open(table, "w", encoding="utf-8") as f: f.write("channel,x (µV)\n" + "".join(f"{n},{float(v)!r}\n" for n, v in zip(some, values)))
        subprocess.run([tool, "map", table, out, "--size", str(SIZE)], check=True)
        with open(out, encoding="utf-8") as f: svg = f.read()
    cx, cy, r = map(float, re.search(r'<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)" fill="none"', svg).groups())
    on = lambda text: (np.array(re.findall(r"(-?[\d.]+) (-?[\d.]+)", text), float) - [cx, cy]) / [r, -r]
    outlines = {}
    colours = re.findall(r'<rect x="[^"]*" y="[^"]*" width="[^"]*" height="[^"]*" fill="(#\w+)"/>', svg)
    for colour, d in re.findall(r'<path fill="(#\w+)" fill-rule="evenodd" d="([^"]*)"', svg): outlines[colours.index(colour)] = [on(p) for p in d.split("Z") if p]
    dots = np.array([[(float(x) - cx) / r, (cy - float(y)) / r] for x, y in re.findall(r'<circle cx="([\d.]+)" cy="([\d.]+)" r="[\d.]+"><title>', svg)])
    return outlines, dots, len(colours)

rng = np.random.default_rng(1)
smooth = lambda d: 20 * d[:, 0] - 12 * d[:, 1] * d[:, 2] + 8 * d[:, 2] ** 2 - 5
places = dict(zip(names, ours))
for what, some, make in ("smooth field, 64 channels", S64, smooth), ("smooth field, 19 channels", S19, smooth), ("random values, 64 channels", S64, lambda d: rng.normal(size=len(d)) * 10), ("random values, 19 channels", S19, lambda d: rng.normal(size=len(d)) * 10):
    at = unit(np.array([places[n] for n in some]))
    values = make(at)
    outlines, dots, bands = draw(some, values)
    top = np.abs(values).max()
    level = lambda b: -top + 2 * top * b / bands
    say(np.abs(back(dots) - at).max() < 0.001, f"{what}: electrodes lie where their places say, within {np.abs(back(dots) - at).max():.0e} of the radius")
    rows = [(level(b), p[np.hypot(*p.T) < 0.998]) for b, list_ in outlines.items() for p in list_]
    want = np.concatenate([np.full(len(p), l) for l, p in rows])
    points = np.concatenate([p for _, p in rows])
    off = np.abs(spline(at, values, back(points)) - want) / (2 * top)
    limit = 0.01 if make is smooth else 0.03
    say(off.max() < limit, f"{what}: {len(points)} points of outlines against MNE's splines: mean difference {off.mean():.2%} of the scale, largest {off.max():.2%}")
    # The colour under every electrode is the one of its value, unless the value is as close to an outline as the check above allows.
    wrong = 0
    for dot, v in zip(dots, values):
        if np.hypot(*dot) > 0.99: continue
        band = max([0] + [b for b, list_ in outlines.items() if sum(Path(p).contains_point(dot) for p in list_) % 2])
        wrong += not level(band) - 2 * top * limit <= v <= level(band + 1) + 2 * top * limit
    say(wrong == 0, f"{what}: {wrong} electrodes on a colour that isn't theirs")
    if make is smooth:
        inside = np.hypot(*points.T) < np.hypot(*dots.T).max()
        off = np.abs(smooth(back(points[inside])) - want[inside]) / (2 * top)
        allowed = 0.02 if some is S64 else 0.06
        say(off.max() < allowed, f"{what}: against the true field, as far out as the electrodes reach: mean difference {off.mean():.2%} of the scale, largest {off.max():.2%}")
sys.exit(bad > 0)

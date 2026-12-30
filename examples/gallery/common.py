"""What the examples share: people side by side, triggers, statistics as text, figures, and the check against MNE."""
import csv, os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import bleeg

# Near black with one red: red is what a figure is about, bone what it is compared with, grey the rest.
PAPER, INK, SOFT, GRID, LINE = "#0a0a0a", "#f2efe9", "#a3a19b", "#232220", "#5a5853"
RED, BONE, GREY = "#dc1f3a", "#f2efe9", "#8a8a8a"

def rows(path):
    with open(path, encoding="utf-8-sig", newline="") as f: return list(csv.DictReader(f, delimiter="\t"))

def everyone(work, jobs, workers=4):
    with ProcessPoolExecutor(workers) as pool: return list(pool.map(work, jobs))

def triggers(rec, channel="Status"):
    """Notes from the trigger channel of a BioSemi recording: one wherever its lower 16 bits change to something above 0."""
    s = rec.samples(channel)
    code = s.data[0].astype(np.int64) & 0xFFFF
    at = np.flatnonzero((np.diff(code) != 0) & (code[1:] > 0)) + 1
    return [bleeg.Note(i / s.rate, 0, str(code[i])) for i in at]

def against_zero(what, x, unit):
    """One number per person, tested against 0."""
    x = np.asarray(x)
    t = bleeg.t_test(x[:, None])
    print(f"{what}: {x.mean():.3g} {unit}, above 0 in {(x > 0).sum()} of {len(x)}, t({len(x) - 1}) = {t.t.item():.2f}, p = {t.p.item():.2g}")

def agree(pairs, tolerance, what="bleeg and MNE"):
    """Stop when the same number, computed by both, differs by more than this share of the largest."""
    a, b = np.array(pairs, float).T
    off = np.abs(a - b).max() / np.abs(b).max()
    print(f"{what}: {len(a)} numbers, largest difference {off:.1e} of the largest value")
    if not off <= tolerance: sys.exit("they disagree")

def figure(wide=7.2, high=3.4, columns=1, **more):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    plt.rcParams.update({
        "font.family": ["JetBrains Mono", "DejaVu Sans Mono"], "font.size": 9, "figure.facecolor": PAPER, "axes.facecolor": PAPER, "savefig.facecolor": PAPER, "text.color": INK, "axes.labelcolor": SOFT, "xtick.color": SOFT, "ytick.color": SOFT, "axes.edgecolor": LINE, "axes.linewidth": .8, "axes.spines.left": False,
        "axes.spines.top": False, "axes.spines.right": False, "axes.grid": True, "grid.color": GRID, "grid.linewidth": .7, "axes.axisbelow": True, "axes.titlesize": 10, "axes.titlepad": 10,
        "axes.titlelocation": "left", "axes.titlecolor": INK, "lines.linewidth": 2, "lines.solid_capstyle": "round", "legend.frameon": False, "xtick.major.size": 0, "ytick.major.size": 0,
        "svg.hashsalt": "bleeg"})
    fig, axes = plt.subplots(1, columns, figsize=(wide, high), layout="constrained", **more)
    fig.get_layout_engine().set(w_pad=.12, h_pad=.12)
    return fig, axes

def moment(ax):
    """A thin line where time is 0."""
    ax.axvline(0, color=SOFT, linewidth=1, zorder=1)

def band(ax, x, y, color, label):
    """Mean over people (first axis) with its 95 % confidence interval."""
    from scipy.stats import t
    m, e = y.mean(0), y.std(0, ddof=1) / len(y) ** .5 * t.ppf(.975, len(y) - 1)
    ax.fill_between(x, m - e, m + e, color=color, alpha=.24, linewidth=0)
    ax.plot(x, m, color=color, label=label)

def place(name):
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "figures")
    os.makedirs(out, exist_ok=True)
    return os.path.join(out, name)

def save(fig, name): fig.savefig(place(name + ".png"), dpi=200)

def save_map(svg, name):
    """A map of the head on the same dark ground as the other figures. The colours of the map itself stay."""
    svg = svg.replace('fill="#fff"', f'fill="{PAPER}"').replace('fill="#1b1e23"', f'fill="{INK}"').replace('stroke="#1b1e23" stroke-width', f'stroke="{INK}" stroke-width')
    svg = svg.replace('<g stroke="#fff"', f'<g fill="{PAPER}" stroke="#fff"').replace('font-family="sans-serif"', 'font-family="JetBrains Mono,ui-monospace,Menlo,Consolas,monospace"').replace('font-size="14.0"', 'font-size="11"')
    with open(place(name + ".svg"), "w", encoding="utf-8") as f: f.write(svg)

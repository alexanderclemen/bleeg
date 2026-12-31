"""Following a sound: does bleeg find the same responses as MNE, and does luck fool it?

    python tests/compare_follow.py sub-004_task-listening_run-01_eeg.vhdr audio01.wav audio01.TextGrid build/bleeg

The files are from OpenNeuro's ds004408: somebody listens to an audiobook, and the sound starts with the recording. Exits with 1 when the loudness, the
responses at a given ridge or the predictions differ, or when far more than 5 % of made-up signals seem to be followed.
"""
import csv, multiprocessing, os, re, subprocess, sys, tempfile, warnings
import mne, numpy as np
from mne.decoding import ReceptiveField, TimeDelayingRidge
from scipy.io import wavfile
import bleeg

source, sound, grid, tool = map(os.path.abspath, sys.argv[1:5])
os.chdir(tempfile.mkdtemp())
warnings.simplefilter("ignore")
mne.set_log_level("ERROR")
wrong = 0

def check(what, off, most=0):
    global wrong
    wrong += not off <= most
    print(f"{'ok ' if off <= most else 'BAD'} {what}: {off:.2g}", flush=True)

def far(a, b): return float(np.abs(a - b).max() / np.abs(b).max()) if a.shape == b.shape else np.inf
def table(name):
    with open(name, encoding="utf-8", newline="") as f: return list(csv.reader(f))

rec, lines = bleeg.open(source), [f"{b}{n}" for b in "ABCD" for n in range(1, 33)]
rate = rec.signals[0].rate
own, w = wavfile.read(sound)
w = (w / 32768.0).reshape(len(w), -1)
loud = bleeg.loudness(sound, rate)
edges = np.arange(len(loud))[:, None] / rate + [-0.005, 0.005]
a, b = np.clip(np.ceil(np.round(edges * own, 6)), 0, len(w)).astype(int).T
sums = np.concatenate([[0], np.cumsum((w ** 2).mean(1))])
check("loudness, against NumPy", far(loud, ((sums[b] - sums[a]) / np.maximum(b - a, 1)) ** 0.3), 1e-2)

# The words of the second tier of the text grid, and how long each took as a number of its own.
tier = open(grid, encoding="utf-8").read().split('name = "word')[1]
words = [(float(a), float(b) - float(a), t) for a, b, t in re.findall(r'xmin = ([\d.]+)\s+xmax = ([\d.]+)\s+text = "([^"]*)"', tier) if t.strip() and t not in ("sp", "sil")]
with open("words.csv", "w", encoding="utf-8") as f:
    f.write("onset,word,length\n" + "".join(f"{a},{t},{d}\n" for a, d, t in words))

n = int(np.floor(len(w) / own * rate))
x = np.zeros((3, rec_n := rec.samples(["A1"]).data.shape[1])); x[0, :n] = loud[:n]
for onset, long, _ in words:
    k = round(onset * rate); x[1, k] += 1; x[2, k] += long - np.mean([d for _, d, _ in words])
step = 5
heard = bleeg.smooth(x, rate, low=1, high=15)[:, ::step]
brain = rec.samples(lines, low=1, high=15, reference="average").data[:, ::step]
slow, end = rate / step, int(np.ceil(len(w) / own * rate / step))
heard, brain = heard[:, :end], brain[:, :end]
f = bleeg.follow(heard, brain, slow, ridge=0.01, permutations=0)
subprocess.run([tool, "follow", source, "t.csv", "--sound", sound, "--at", "0", "--words", "words.csv", "--reference", "average", "--ridge", "0.01", "--permutations", "0"], check=True, capture_output=True)
got = table("t.csv")
check("command line and Python, signals", [r[0] for r in got[1::len(f.times)]] != ["loudness", "word", "length"])
check("command line and Python, responses", far(np.array([r[2:] for r in got[1:]], float).T.reshape(f.weights.shape), f.weights), 1e-6)

# In ten parts of one length, which is how MNE takes several trials.
long = end // 10 * 10
z = (heard - heard[:, :long].mean(1, keepdims=True)) / heard[:, :long].std(1, keepdims=True)
first, last = round(f.times[0] * slow), round(f.times[-1] * slow)
trials = lambda v: v[:, :long].reshape(len(v), 10, -1).transpose(2, 1, 0)
field = ReceptiveField(first / slow, last / slow, slow, estimator=TimeDelayingRidge(first / slow, last / slow, slow, alpha=0.01 * long, fit_intercept=True, edge_correction=True), scoring="corrcoef")
field.fit(trials(z), trials(brain))
check("responses to 3 signals, against MNE", far(bleeg.follow(heard[:, :long], brain[:, :long], slow, ridge=0.01, permutations=0).weights, field.coef_), 1e-6)
z = (heard - heard.mean(1, keepdims=True)) / heard.std(1, keepdims=True)

# One tenth predicted from the others, step by step.
fit = np.zeros(len(lines))
Y = brain - brain.mean(1, keepdims=True)
cuts = [end * i // 10 for i in range(11)]
def part(a, b): return np.concatenate([[np.concatenate([np.zeros(max(d, 0)), s[a:b], np.zeros(max(-d, 0))])[max(-d, 0):][:b - a] for d in range(first, last + 1)] for s in z])
parts = [part(a, b) for a, b in zip(cuts, cuts[1:])]
f = bleeg.follow(heard, brain, slow, ridge=0.01, permutations=0)
for k in range(10):
    others = [i for i in range(10) if i != k]
    G = sum(parts[i] @ parts[i].T for i in others); B = sum(parts[i] @ Y[:, cuts[i]:cuts[i + 1]].T for i in others)
    m = sum(cuts[i + 1] - cuts[i] for i in others)
    told = np.linalg.solve(G + 0.01 * m * np.eye(len(G)), B).T @ parts[k]
    fit += [np.corrcoef(p, y)[0, 1] / 10 for p, y in zip(told, Y[:, cuts[k]:cuts[k + 1]])]
check("predictions, against NumPy", np.abs(f.fit - fit).max(), 1e-8)

f = bleeg.follow(heard[:1], brain, slow)
print(f"    {f.ridge=}, best r {f.fit.max():.3f}, p {f.p.min():.3f}, response largest at {f.times[np.abs(f.weights[:, 0]).mean(0).argmax()] * 1000:.0f} ms")
check("this listener follows the story: p", f.p.min(), 0.05)
made = bleeg.smooth(np.random.default_rng(1).normal(size=(200, end)), slow, low=1, high=15)
def one(k): return bleeg.follow(made[k], brain[::16], slow, permutations=100, seed=k).p.min() < 0.05
with multiprocessing.get_context("fork").Pool() as pool: fooled = sum(pool.map(one, range(200)))
print(f"    {fooled} of {len(made)} made-up signals seem to be followed (p < 0.05)")
check("made-up signals that seem to be followed, share", fooled / len(made), 0.085)
sys.exit(1 if wrong else 0)

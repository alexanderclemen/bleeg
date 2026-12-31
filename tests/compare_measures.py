"""Check the measures of long recordings against the same definitions written step by step in NumPy and SciPy.

    pip install numpy scipy wasmtime
    PYTHONPATH=python/src python3 tests/compare_measures.py [lines.npy RATE]     lines × samples in µV; without one, on made-up signals

Counts and couplings rest on envelopes that bleeg keeps at a lower sample rate, so these agree closely and not to the last digit.
"""
import sys
import bleeg, numpy as np
from scipy import fft, linalg

HUM = 50
BANDS = [(1, 4), (4, 8), (8, 13), (13, 30), (30, HUM - 3), (HUM + 3, 2 * HUM - 3), (2 * HUM + 3, 3 * HUM - 5)]

def made_up(lines=12, seconds=60, rate=512):
    """Noise with a slope, a part that lines share, rhythms, ripples and sharp waves."""
    rng, n = np.random.default_rng(3), seconds * rate
    f = np.maximum(fft.rfftfreq(n, 1 / rate), 0.5)
    pink = lambda k: fft.irfft(fft.rfft(rng.standard_normal((k, n))) / f ** 0.9, n)
    x = pink(lines) + 0.6 * rng.random((lines, 1)) * pink(1) + 0.3 * rng.random((lines, 3)) @ pink(3)
    x *= 40 / x.std(1, keepdims=True)
    t = np.arange(n) / rate
    slow = 40 * np.sin(2 * np.pi * 1.1 * t + 2 * np.sin(0.3 * t))
    for l in range(lines):
        x[l] += slow + (3 + l * np.maximum(slow, 0) / 4) * np.sin(2 * np.pi * 75 * t)
        x[l] += 15 * rng.random() * np.sin(2 * np.pi * (6 + l) * t) * (1 + np.sin(2 * np.pi * 0.7 * t))
        for at in rng.integers(100, n - 100, 5 + 5 * l): x[l, at - 20 : at + 20] += rng.choice([-1, 1]) * 200 * np.exp(-np.abs(np.arange(-20, 20)) / 5)
        for at in rng.integers(100, n - 100, 65 - 5 * l): x[l, at - 30 : at + 30] += 25 * np.hanning(60) * np.sin(2 * np.pi * 120 * np.arange(60) / rate)
    return x, rate

def window(f, low, high, slope):
    """1 inside the band and falling in a straight line, `slope` Hz long with its middle at the edge."""
    return np.clip((f - low) / slope + 0.5, 0, 1) * np.clip((high - f) / slope + 0.5, 0, 1)

def analytic(X, w, n): return fft.ifft(np.concatenate([2 * X * w, np.zeros((len(X), n - X.shape[1]))], 1), axis=1)
def upper(m): return m[np.triu_indices(len(m), 1)]
def dimensions(m): return np.trace(m).real ** 2 / (np.abs(m) ** 2).sum()

def disorder(y, lag):
    """Entropy of the order of three samples, 1 when all six orders are as frequent."""
    a, b, c = y[:-2 * lag], y[lag:-lag], y[2 * lag:]
    p = np.bincount(4 * (a < b) + 2 * (b < c) + (a < c), minlength=8) / len(a)
    p = p[p > 0]
    return -(p * np.log(p)).sum() / np.log(6)

def reference(x, rate):
    by = max(1, int(rate // (8 * HUM)))
    x = x - x.mean(1, keepdims=True); x = x - x.mean(0)
    fs, lines = rate / by, len(x)
    out = {}
    small = x.shape[1] // by
    y = fft.irfft(fft.rfft(x, axis=1)[:, : small // 2 + 1], small) / by      # a lower sample rate without what it can't hold
    x, rate = y, fs
    X, f = fft.rfft(x, axis=1), fft.rfftfreq(small, 1 / rate)
    long = int(round(2 * fs))
    S = np.stack([fft.rfft(y[:, a : a + long] * np.hanning(long), axis=1) for a in range(0, y.shape[1] - long + 1, long // 2)], 1)
    P, g = np.abs(S) ** 2, np.arange(long // 2 + 1) / 2
    B = np.stack([np.log(P[:, :, (g >= a) & (g < b)].mean(2)) for a, b in BANDS], 2)
    out["db"] = np.median(B, 1) * 10 / np.log(10); out["spread_db"] = B.std(1) * 10 / np.log(10)
    Z = B - B.mean(1, keepdims=True); Z /= np.sqrt((Z ** 2).sum(1, keepdims=True))
    out["persistence"] = (Z[:, 1:] * Z[:, :-1]).sum(1)
    out["with"] = np.stack([upper(z.T @ z) for z in Z])
    out["correlation"] = upper(np.corrcoef(x))
    for b, (low, high) in enumerate(BANDS):
        E = Z[:, :, b] @ Z[:, :, b].T
        Y = S[:, :, (g >= low) & (g < high)].reshape(lines, -1); Y = Y / np.abs(Y).mean(0)
        K = Y @ Y.conj().T; d = np.sqrt(np.diag(K).real); K = K / np.outer(d, d)
        out[f"together{b}"], out[f"coherence{b}"] = upper(E), np.abs(upper(K))
        out[f"dimensions{b}"] = np.array([dimensions(E), dimensions(K)])
    k = (g >= 3) & (g <= 45)
    out["slope"] = -np.polyfit(np.log(g[k]), np.log(np.median(P, 1)[:, k]).T, 1)[0]
    z = x / x.std(1, keepdims=True)
    out["skewness"], out["kurtosis"] = (z ** 3).mean(1), (z ** 4).mean(1)
    n = x.shape[1]
    sharp = np.abs(analytic(X, window(f, 20, 70, 4) * (1 - window(f, HUM - 1, HUM + 1, 1)), n))
    ripple = np.abs(analytic(X, window(f, *BANDS[6], 4), n))
    def count(e, times):
        """Crossings per minute; what stays above, or comes back within 50 ms, is one event."""
        above = [np.nonzero(l > times * np.median(l))[0] for l in e]
        return np.array([(1 + (np.diff(i) > rate / 20).sum()) if len(i) else 0 for i in above]) / (n / rate / 60)
    out["spikes"], out["ripples"] = count(sharp, 6), count(ripple, 5)
    high = np.abs(analytic(X, window(f, *BANDS[5], 4), n)); spindle = np.abs(analytic(X, window(f, 11, 16, 1), n))
    phase = lambda low, top, s: (lambda p: p / np.abs(p))(analytic(X, window(f, low, top, s), n))
    lock = lambda e, u: np.abs((e * u).mean(1)) / np.sqrt((e ** 2).mean(1))
    slow = phase(.5, 1.5, .5)
    out["phase"] = np.stack([lock(high, phase(1, 4, 1)), lock(high, phase(4, 8, 1)), lock(spindle, slow), lock(high, slow)], 1)
    return out

if len(sys.argv) > 2: x, rate = np.load(sys.argv[1]).astype(float), float(sys.argv[2])
else: x, rate = made_up()
m = bleeg.measures(x, rate, hum=HUM)
x = x[:, : round(float(m.seconds[0]) * rate)]
x, want, bad = x[m.used[0]], None, 0
want = reference(x, rate)
each, pairs = m.each[0][m.used[0]], m.pairs[0][:, [u and v for u, v in zip(*(m.used[0][i] for i in np.triu_indices(len(m.labels), 1)))]]
at = {name: i for i, name in enumerate(m.names)}

def check(what, got, w, most, r=None):
    """The largest difference, or for what is only close the correlation over the lines too."""
    global bad
    got, w = np.asarray(got, float), np.asarray(w, float)
    worst, alike = np.abs(got - w).max(), np.corrcoef(got.ravel(), w.ravel())[0, 1] if r else 1
    fine = worst <= most and alike >= (r or 0)
    bad += not fine
    print(f"{'ok ' if fine else 'BAD'} {what}: largest difference {worst:.1e}" + (f", correlation {alike:.4f}" if r else "") + f" ({np.abs(w).mean():.3g} on average)")

got_db = each[:, :7]
# How dB are anchored is told in the documentation: µV² per Hz.
check("power of the bands, apart from one shared step (dB)", got_db - want["db"] - np.median(got_db - want["db"]), 0 * got_db, 0.05)
check("spread of the power (dB)", each[:, 7:14], want["spread_db"], 0.02)
check("persistence", each[:, 14:21], want["persistence"], 2e-3)
check("bands of a line together", each[:, 21:42], want["with"], 2e-3)
for name, most in (("slope", 2e-3), ("skewness", 1e-3), ("kurtosis", 1e-2)): check(name, each[:, at[name]], want[name], most)
kinds = {name: i for i, name in enumerate(m.pair_names)}
check("correlation of pairs", pairs[kinds["correlation"]], want["correlation"], 1e-4)
for b in range(7):
    check(f"{m.names[b][:-3]}: power together", pairs[b], want[f"together{b}"], 2e-3)
    check(f"{m.names[b][:-3]}: coherence", pairs[7 + b], want[f"coherence{b}"], 2e-3)
for name in ("spikes", "ripples"): check(f"{name} per minute", each[:, at[name]], want[name], 6, 0.99)
check("coupling to the phase of slow waves", each[:, at["delta_phase_high"] : at["slow_phase_high"] + 1], want["phase"], 0.02, 0.98)

def tangents(x, rate, windows):
    """Correlations of 20 seconds with their own past, coherence between the rhythms, and the logarithms of both matrices."""
    x = x - x.mean(1, keepdims=True); x = x - x.mean(0)
    n, seconds = x.shape[1], x.shape[1] / rate
    X = fft.rfft(x, axis=1)
    slower = lambda m: fft.irfft(X[:, : m // 2 + 1] * (np.arange(m // 2 + 1) < m // 2), m) * m / n
    y, z = slower(n // max(1, int(rate // 400))), slower(int(200 * seconds))
    fs, long, upper = y.shape[1] / seconds, int(y.shape[1] / seconds), lambda m: (m * np.where(np.eye(len(m)), 1, 2 ** .5))[np.triu_indices(len(m))]
    out = np.zeros((len(x), windows, 63))
    for l in range(len(x)):
        for w in range(windows):
            a, b = y[l].reshape(windows, -1)[w], z[l].reshape(windows, -1)[w]
            S = np.array([fft.rfft(a[i : i + long] * np.hanning(long)) for i in range(0, len(a) - long + 1, long // 2)])
            f, edges = np.arange(S.shape[1]), [.1, 4, 8, 15, 30, 90, 170]
            inside = [(f >= lo) & (f < hi) for lo, hi in zip(edges, edges[1:])]
            P = (np.abs(S) ** 2).sum(0); F = np.array([S[:, i].mean(1) for i in inside])
            K = np.abs(F @ F.conj().T) ** 2; K = K / np.sqrt(np.outer(np.diag(K), np.diag(K)))
            D = np.corrcoef([b[64 - d : len(b) - d] for d in (0, 1, 2, 4, 8, 16, 32, 64)])
            out[l, w] = np.r_[[np.log(P[i].mean() / P[(f >= 1) & (f < 170)].sum()) for i in inside], upper(linalg.logm(D).real), upper(linalg.logm(K).real)]
    return out
whole = len(m.labels) and int(20 * rate) * (x.shape[1] // int(20 * rate))
if whole and rate in (400, 500, 512, 800, 1000, 1024):
    t = bleeg.measures(x[:, :whole], rate, tangents=True)
    want = tangents(x[:, :whole], rate, t.tangents.shape[2])
    for name, some in (("share", slice(0, 6)), ("past", slice(6, 42)), ("rhythms", slice(42, 63))): check(f"tangents, {name}", t.tangents[0][..., some], want[..., some], 5e-3)
sys.exit(bad > 0)

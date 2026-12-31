"""Write the made-up EEGLAB recordings in this folder: python3 tests/eeglab/make.py. Needs numpy, scipy and h5py.

Four channels, 1000 samples at 100 Hz: sample k of channel c is c * 1000 + k. A second is missing before sample 500.
five.set    MATLAB 5, samples inside
packed.set  the same, packed
beside.set  the samples are in beside.fdt
epochs.set  ten epochs of 100 samples
seven.set   MATLAB 7.3, samples inside in packed pieces
"""
import os

import h5py
import numpy as np
from scipy.io import savemat

os.chdir(os.path.dirname(os.path.abspath(__file__)))
x = (np.arange(4)[:, None] * 1000 + np.arange(1000)[None]).astype("float32")
heads = [("Fp1", "EEG", 80, 26, 45), ("Cz", "EEG", 0, 0, 95), ("O2", "EEG", -80, -26, 45), ("VEOG", "EOG", [], [], [])]
chan = np.array([tuple(np.float64(v) if isinstance(v, int) else v if isinstance(v, str) else np.zeros((0, 0)) for v in c) for c in heads], dtype=[(n, "O") for n in ("labels", "type", "X", "Y", "Z")])
marks = [(101.0, 0.0, "go"), (301.0, 50.0, 7.0), (500.5, 100.0, "boundary"), (701.0, 0.0, "stop")]
event = np.array(marks, dtype=[(n, "O") for n in ("latency", "duration", "type")])
base = dict(setname="made up", nbchan=4.0, trials=1.0, pnts=1000.0, srate=100.0, xmin=0.0, xmax=9.99, icaact=np.zeros((0, 0)), chanlocs=chan[None], event=event[None])
for name, packed in (("five", False), ("packed", True)): savemat(name + ".set", {"EEG": {**base, "data": x}}, do_compression=packed)
savemat("beside.set", {**base, "data": "beside.fdt"})
x.T.astype("<f4").tofile("beside.fdt")
few = event[[0, 3]][None]
savemat("epochs.set", {"EEG": {**base, "trials": 10.0, "pnts": 100.0, "event": few, "data": x.T.reshape(10, 100, 4).transpose(2, 1, 0)}})

with h5py.File("seven.set", "w", userblock_size=512, libver=("earliest", "v108")) as f:
    e, refs = f.create_group("EEG"), f.create_group("#refs#")
    e.attrs["MATLAB_class"] = np.bytes_("struct")

    def put(at, name, v):
        if isinstance(v, str):
            d = at.create_dataset(name, data=np.array([[ord(c)] for c in v], "uint16"))
            d.attrs["MATLAB_class"], d.attrs["MATLAB_int_decode"] = np.bytes_("char"), np.int32(2)
        elif np.size(v) == 0:
            d = at.create_dataset(name, data=np.zeros(2, "uint64"))
            d.attrs["MATLAB_class"], d.attrs["MATLAB_empty"] = np.bytes_("double"), np.uint8(1)
        else:
            d = at.create_dataset(name, data=np.atleast_2d(np.float64(v)))
            d.attrs["MATLAB_class"] = np.bytes_("double")
        return d

    def rows(name, table):
        g = e.create_group(name)
        g.attrs["MATLAB_class"] = np.bytes_("struct")
        for n in table.dtype.names:
            g.create_dataset(n, data=np.array([[put(refs, f"{name}{n}{i}", v).ref] for i, v in enumerate(table[n])], dtype=h5py.ref_dtype))

    for n in ("setname", "nbchan", "trials", "pnts", "srate", "xmin", "xmax"): put(e, n, base[n])
    e.create_dataset("data", data=x.T, chunks=(300, 3), compression="gzip", shuffle=True).attrs["MATLAB_class"] = np.bytes_("single")
    rows("chanlocs", chan)
    rows("event", event)
with open("seven.set", "r+b") as f:
    f.write(b"MATLAB 7.3 MAT-file, made up".ljust(116) + bytes(8) + b"\0\2IM")

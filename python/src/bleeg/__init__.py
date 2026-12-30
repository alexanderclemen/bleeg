"""Read, filter, analyse, draw and de-identify EEG recordings (EDF, EDF+, BDF, BrainVision). Not for diagnosis.

    import bleeg
    rec = bleeg.open("night.edf")
    eeg = rec.samples(["O1", "O2"], start=30, stop=40, low=0.5)
    eeg.data        # lines × samples, in microvolts

The work is done by the same WebAssembly engine that the JavaScript library uses, run by wasmtime.
"""
from ._epochs import Average, Dropped, Epochs, Event
from ._errors import EegError
from ._ica import Ica, Likeness
from ._places import neighbours, place, topography
from ._recording import (
    Channel,
    Difference,
    Note,
    Pause,
    Recording,
    Samples,
    open,
    open_sample,
)
from ._spectrum import BANDS, Spectrum, spectrum
from ._stats import Cluster, ClusterTest, TTest, cluster_test, fdr, t_test

__all__ = [
    "BANDS",
    "Average",
    "Channel",
    "Cluster",
    "ClusterTest",
    "Difference",
    "Dropped",
    "EegError",
    "Epochs",
    "Event",
    "Ica",
    "Likeness",
    "Note",
    "Pause",
    "Recording",
    "Samples",
    "Spectrum",
    "TTest",
    "cluster_test",
    "fdr",
    "neighbours",
    "open",
    "open_sample",
    "place",
    "spectrum",
    "t_test",
    "topography",
]

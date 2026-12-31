"""Read, filter, analyse, draw and de-identify EEG and MEG recordings (EDF, EDF+, BDF, BrainVision, Nihon Kohden, Persyst, EGI, FIF, CTF). Not for diagnosis.

    import bleeg
    rec = bleeg.open("night.edf")
    eeg = rec.samples(["O1", "O2"], start=30, stop=40, low=0.5)
    eeg.data        # lines × samples, in microvolts

The work is done by the same WebAssembly engine that the JavaScript library uses, run by wasmtime.
"""
from ._epochs import Average, Dropped, Epochs, Event, Trials
from ._errors import EegError
from ._forecast import (
    ForecastScore,
    SeizureForecast,
    foretell_seizures,
    score_forecast,
)
from ._ica import Ica, Likeness
from ._measures import Measures, measures
from ._places import neighbours, place, topography
from ._recording import (
    Channel,
    Difference,
    Note,
    Pause,
    Projection,
    Recording,
    Samples,
    open,
    open_sample,
)
from ._spectrum import BANDS, Spectrum, spectrum
from ._follow import Follow, follow, loudness, smooth
from ._stats import (
    Anova,
    AnovaClusterTest,
    Cluster,
    ClusterTest,
    EffectSize,
    TTest,
    anova,
    anova_cluster_test,
    cluster_test,
    effect_size,
    fdr,
    t_test,
    Tfce,
    tfce,
)

__all__ = [
    "BANDS",
    "Anova",
    "AnovaClusterTest",
    "Average",
    "Channel",
    "Cluster",
    "ClusterTest",
    "Difference",
    "Dropped",
    "EegError",
    "EffectSize",
    "Epochs",
    "Event",
    "ForecastScore",
    "Ica",
    "Likeness",
    "Measures",
    "Note",
    "Pause",
    "Projection",
    "Recording",
    "Samples",
    "SeizureForecast",
    "Spectrum",
    "TTest",
    "Trials",
    "anova",
    "anova_cluster_test",
    "cluster_test",
    "effect_size",
    "fdr",
    "Tfce",
    "tfce",
    "follow",
    "Follow",
    "loudness",
    "smooth",
    "foretell_seizures",
    "measures",
    "neighbours",
    "open",
    "open_sample",
    "place",
    "score_forecast",
    "spectrum",
    "t_test",
    "topography",
]

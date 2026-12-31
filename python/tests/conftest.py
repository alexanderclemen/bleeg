import numpy as np
import pytest

import bleeg


def pytest_addoption(parser):
    parser.addoption("--recording", help="an EDF file whose signals share one sample rate, to compare with MNE")


@pytest.fixture
def rec():
    return bleeg.open_sample()


@pytest.fixture
def example(tmp_path):
    """The made-up example as a file."""
    path = tmp_path / "example.edf"
    path.write_bytes(bleeg.open_sample()._source.read(0, 1 << 30).tobytes())
    return path


HEAD, SIZE = 5632, 10304


def interrupted(d, starts):
    """The example's first records as an interrupted recording, with the start and the annotations of each: "+30", or
    "+30|+30.5=text"."""
    out = bytearray(d[: HEAD + SIZE * len(starts)])
    out[192:197] = b"EDF+D"
    out[236:244] = f"{len(starts):<8}".encode()
    for k, s in enumerate(starts):
        start, *notes = s.split("|")
        text = f"{start}\x14\x14\0" + "".join(n.replace("=", "\x14") + "\x14\0" for n in notes)
        out[HEAD + (k + 1) * SIZE - 64 : HEAD + (k + 1) * SIZE] = text.encode().ljust(64, b"\0")
    return bytes(out)


NIGHT_SEGMENT = "Mk1=New Segment,,1,1,0,20240229101500000000\r\n"


def night(folder, orientation="MULTIPLEXED", kind="INT_16", more="", extra="", markers=True):
    """A small BrainVision recording: 4 seconds of Cz and O1 at 250 Hz, sample i of channel c being 100 c + i % 100.
    ``more`` are further markers, ``extra`` further lines of the header."""
    dtype = {"INT_16": "<i2", "INT_32": "<i4", "IEEE_FLOAT_32": "<f4"}[kind]
    x = np.stack([100 * c + np.arange(1000) % 100 for c in (0, 1)]).astype(dtype)
    (folder / "night.eeg").write_bytes((x if orientation == "VECTORIZED" else x.T).tobytes())
    (folder / "night.vhdr").write_bytes((
        "Brain Vision Data Exchange Header File Version 1.0\r\n[Common Infos]\r\nCodepage=UTF-8\r\nDataFile=night.eeg\r\nMarkerFile=night.vmrk\r\n"
        f"DataFormat=BINARY\r\nDataOrientation={orientation}\r\nNumberOfChannels=2\r\nSamplingInterval=4000\r\n{extra}[Binary Infos]\r\nBinaryFormat={kind}\r\n"
        "[Channel Infos]\r\nCh1=Cz,,0.5,µV\r\nCh2=O1,,0.001,mV\r\n").encode())
    if markers:
        (folder / "night.vmrk").write_bytes((
            f"Brain Vision Data Exchange Marker File, Version 1.0\r\n[Common Infos]\r\nDataFile=night.eeg\r\n[Marker Infos]\r\n{NIGHT_SEGMENT}"
            f"Mk2=Stimulus,S  1,251,1,0\r\nMk3=Comment,eyes\\1 closed,501,125,0\r\n{more}").encode())
    return folder / "night.vhdr"


INSIDE = ["LAH1", "LAH2", "LAH3", "LAH4", "LAH5", "F'1", "F'2", "F'3", "F'4", "ECG"]


@pytest.fixture
def inside():
    """A made-up recording inside the skull as bytes: noise on two depth electrodes, 20 seconds at 500 Hz."""
    x = np.random.default_rng(1).integers(-3000, 3000, (20, len(INSIDE), 500)).astype("<i2")
    fields = [(16, INSIDE), (80, [""]), (8, ["uV"]), (8, [-3277]), (8, [3277]), (8, [-32768]), (8, [32767]), (80, [""]), (8, [500]), (32, [""])]
    head = f"{0:<8}{'X X X X':<80}{'Startdate X X X X':<80}01.01.0100.00.00{256 * 11:<8}{'':44}{20:<8}{1:<8}{10:<4}"
    head += "".join(f"{v:<{n}}" for n, column in fields for v in (column if len(column) > 1 else column * len(INSIDE)))
    return head.encode() + x.tobytes()

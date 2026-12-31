"""MEG recordings in FIF and CTF, made here with the few parts of each format that hold something."""
import struct

import numpy as np
import pytest

import bleeg

RATE = 250
SITES = np.array([[-60, 50, 60], [60, 50, 60], [-60, -50, 70], [60, -50, 70], [0, 0, 110], [0, 90, 40]]) / 1000
NAMES = [f"MEG 0{i + 1}1{k}" for i in range(6) for k in (2, 3, 1)] + ["EEG 001", "STI 014"]


def tag(kind, sort, data=b""):
    data = data.encode() if isinstance(data, str) else bytes(data)
    return struct.pack(">4i", kind, sort, len(data), 0) + data


def block(kind, *inside):
    return tag(104, 3, struct.pack(">i", kind)) + b"".join(inside) + tag(105, 3, struct.pack(">i", kind))


@pytest.fixture
def x():
    """1000 samples as they stand in the file: T/m, T, V and codes. The magnetometers share the noise of the room."""
    x = np.random.default_rng(1).normal(size=(20, 1000)) * np.array([[3e-11, 3e-11, 3e-13] * 6 + [3e-5, 0]]).T
    x[2:18:3] += 1e-11 * np.sin(np.arange(1000) / 7)
    for k in range(100, 1000, 100):
        x[-1, k : k + 10] = 1 + (k // 100 + 1) % 2
    return x.astype(np.float32).astype(np.float64)


def fif(path, x, start=0, follows=None):
    def channel(i, name):
        mag, meg = name.startswith("MEG") and name.endswith("1"), name.startswith("MEG")
        place = SITES[i // 3] if meg else np.zeros(3)
        return tag(203, 30, struct.pack(">3i2fi12f2i16s", i + 1, i + 1, 1 if meg else 2 if name.startswith("EEG") else 3, 1, 1, 3024 if mag else 3012 if meg else 1, *place, 1, 0, 0, 0, 1, 0, 0, 0, 1, 112 if mag else 201 if meg else 107, 0, name.encode()))

    mags = NAMES[2:18:3]
    path.write_bytes(
        tag(100, 31, bytes(20)) + tag(101, 3, struct.pack(">i", -1))
        + block(100, block(
            101, tag(200, 3, struct.pack(">i", len(NAMES))), tag(201, 4, struct.pack(">f", RATE)), tag(204, 3, struct.pack(">2i", 1554076800, 0)), *map(channel, range(20), NAMES),
            block(359, tag(3507, 10, "MEG 0513")),
            block(313, block(314, tag(206, 10, "room"), tag(3411, 3, struct.pack(">i", 1)), tag(3414, 3, struct.pack(">i", 1)), tag(3417, 10, ":".join(mags)), tag(3415, 0x40000004, np.full(6, 6**-0.5, ">f4").tobytes() + struct.pack(">3i", 6, 1, 2)))),
        ), block(
            102, tag(208, 3, struct.pack(">i", start)), *(tag(300, 4, x[:, a : a + 100].T.astype(">f4").tobytes()) for a in range(0, x.shape[1], 100)),
            *([block(118, tag(115, 3, struct.pack(">i", 2)), tag(118, 10, follows))] if follows else []),
        )) + tag(108, 0))
    return path


def ctf(folder):
    """4 trials of 250 samples of a trigger, a clock that jumps by 5 s in the middle, and five sensors."""
    folder.mkdir()
    names, head = ["UPPT001", "SCLK01-177", *(f"MLC1{i + 1}-177" for i in range(5))], bytearray(1846)
    for at, value in ((0, b"MEG42RS"), (778, b"10:15"), (1033, b"29-Feb-2024"), (1288, struct.pack(">ih2xd", 250, 7, RATE))):
        head[at : at + len(value)] = value
    for name in names:
        head += name.encode().ljust(32, b"\0")
    for i in range(7):
        about = bytearray(1328)
        struct.pack_into(">h6x2d", about, 0, *((11, 1, 1), (17, 1, 12000))[i] if i < 2 else (5, 1e9, 1000))
        if i > 1:
            right, front, up = SITES[i - 2]
            struct.pack_into(">3d", about, 688, 100 * front, -100 * right, 100 * up)
        head += about
    x = np.random.default_rng(2).integers(-9999, 9999, (4, 7, 250)).astype(">i4")
    x[:, 0] = np.where((np.arange(250) >= 100) & (np.arange(250) < 110), 7, 0)
    x[:, 1] = 48 * (1 + np.arange(1000).reshape(4, 250)) + np.array([[0], [0], [60000], [60000]])
    (folder / "made.res4").write_bytes(head)
    (folder / "made.meg4").write_bytes(b"MEG41CP\0" + x.tobytes())
    (folder / "BadChannels").write_text("MLC15\n")
    (folder / "MarkerFile.mrk").write_text("NAME:\ntone\nCOMMENT:\n\nLIST OF SAMPLES:\nTRIAL NUMBER\t\tTIME FROM SYNC POINT (in seconds)\n +0\t\t\t +0.4\n +2\t\t\t +0.4\n\n")
    return folder, x


def test_a_fif_recording_opens_with_units_kinds_bads_and_events(tmp_path, x):
    r = bleeg.open(fif(tmp_path / "a_raw.fif", x))
    assert (r.format, r.seconds, r.date, r.shielded, r.continues, r.trigger.label) == ("FIF", 4, "01.04.19", False, None, "STI 014")
    assert [(c.kind, c.unit) for c in r.channels[1:4]] == [("grad", "fT/cm"), ("mag", "fT"), ("grad", "fT/cm")]
    assert [c.label for c in r.channels if c.bad] == ["MEG 0513"]
    assert len(r.samples().labels) == 19
    s = r.samples(["mag", "eeg", "MEG 0513"], 1.98, 2.42)
    assert np.allclose(s.data, x[[2, 5, 8, 11, 14, 17, 18, 13], 495:605] * np.array([[1e15] * 6 + [1e6, 1e13]]).T, rtol=1e-6)
    assert [(n.at, n.lasts, n.text) for n in r.notes()][:2] == [(0.4, 0.04, "1"), (0.8, 0.04, "2")]
    assert "fT/cm" in r.svg(["mag", "grad"])
    with pytest.raises(bleeg.EegError) as e:
        r.deidentify(tmp_path / "b.fif")
    assert e.value.code == "only-edf"


def test_projections_and_limits(tmp_path, x):
    r = bleeg.open(fif(tmp_path / "a_raw.fif", x))
    assert r.projections == [bleeg.Projection("room", [2, 5, 8, 11, 14, 17], False)]
    mags = x[2:18:3] * 1e15
    assert np.allclose(r.samples("mag", projections=True).data, mags - mags.mean(0), rtol=1e-4, atol=1)
    assert np.allclose(r.samples("mag", projections=True, low=1).data, r.samples("mag", low=1).data - r.samples("mag", low=1).data.mean(0), atol=1)
    a = r.average("1", ["mag", "grad"], before=0.1, after=0.1, reject={"grad": 5000, "mag": 50000}, projections=True)
    assert (a.count, a.units[0], a.units[-1]) == (5, "fT", "fT/cm")
    assert r.epochs("1", "grad", reject={"grad": 1}).data.shape[0] == 0
    for wrong in (100, {"meg": 1}, {"mag": -1}):
        with pytest.raises(bleeg.EegError):
            r.epochs("1", "mag", reject=wrong)
    ica = r.ica("mag", projections=True, components=3)
    assert ica.projections and ica.components == 3
    s = r.samples("mag", without=(ica, [0]), projections=True)
    assert np.isfinite(s.data).all()


def test_sensors_have_neighbours_and_maps(tmp_path, x):
    r = bleeg.open(fif(tmp_path / "a_raw.fif", x))
    mag, grad = ([c for c in r.signals if c.kind == k] for k in ("mag", "grad"))
    pairs = bleeg.neighbours(mag)
    assert len(pairs) > 5
    assert len(bleeg.neighbours(grad)) == 4 * len(pairs) + 6
    assert "fT" in bleeg.topography(np.arange(6), mag, unit="fT")
    assert "MEG 0112 and MEG 0113" in bleeg.topography(np.arange(12), grad)
    with pytest.raises(bleeg.EegError):
        bleeg.topography(np.arange(18), mag + grad)


def test_a_divided_recording_is_one(tmp_path, x):
    whole = bleeg.open(fif(tmp_path / "a_raw.fif", x))
    first = fif(tmp_path / "b_raw.fif", x[:, :600], follows="b_raw-1.fif")
    with pytest.warns(UserWarning, match="goes on in b_raw-1.fif"):
        part = bleeg.open(first)
    assert (part.seconds, part.continues) == (2.4, "b_raw-1.fif")
    second = fif(tmp_path / "b_raw-1.fif", x[:, 600:], start=600)
    r = bleeg.open(first)
    assert (r.seconds, r.continues, r.pauses, r.notes()) == (4, None, [], whole.notes())
    assert np.array_equal(r.samples(low=1).data, whole.samples(low=1).data)
    assert r._source.is_at(second)


def test_a_ctf_folder_opens_with_its_pause(tmp_path):
    folder, x = ctf(tmp_path / "made.ds")
    for path in (folder, str(folder), folder / "made.res4"):
        r = bleeg.open(path)
        assert (r.format, r.seconds, r.date, r.time, r.pauses) == ("CTF", 4, "29.02.24", "10.15.00", [bleeg.Pause(2, 5)])
    assert [c.label for c in r.channels if c.bad] == ["MLC15"]
    assert np.allclose(r.samples(["MLC12", "MLC11"], 0.9, 1.2).data, np.moveaxis(x, 0, 1).reshape(7, -1)[[3, 2], 225:300] * 1e3)
    assert [(n.at, n.text) for n in r.notes()] == [(0.4, "tone"), (0.4, "7"), (1.4, "7"), (2.4, "tone"), (2.4, "7"), (3.4, "7")]
    with pytest.raises(bleeg.EegError, match="Open its folder"):
        bleeg.open(folder / "made.meg4")
    (folder / "made.meg4").unlink()
    with pytest.raises(bleeg.EegError, match="made.meg4"):
        bleeg.open(folder)


def test_mne_gets_the_same(tmp_path, x):
    mne = pytest.importorskip("mne")
    path = fif(tmp_path / "a_raw.fif", x)
    raw, theirs = bleeg.open(path).to_mne(["mag", "grad", "MEG 0513", "STI 014"]), mne.io.read_raw_fif(path, verbose="error")
    assert raw.info["bads"] == theirs.info["bads"]
    assert dict(zip(raw.ch_names, raw.get_channel_types())) == {n: t for n, t in zip(theirs.ch_names, theirs.get_channel_types()) if n in raw.ch_names}
    assert np.allclose(raw.get_data(), theirs.get_data(raw.ch_names), rtol=1e-9, atol=0)

"""Write the made-up recordings beside this script: Nihon Kohden, also for more than 255 inputs, Persyst and EGI. Nobody was measured for them.

    python3 tests/clinic/make.py

Each has a pause after 2 seconds, 100 samples per second, and in channel i at sample k the value 100 i + k % 50 (µV).
"""
import os, struct
import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
os.makedirs(os.path.join(here, "net.mff"), exist_ok=True)


def write(name, d):
    with open(os.path.join(here, name), "wb") as f: f.write(d if isinstance(d, bytes) else d.encode())


def x(channels, first, n): return np.array([[100 * i + k % 50 for k in range(first, first + n)] for i in range(channels)], float)


def nihon(name, inputs, wide):
    version = b"EEG-1200A V01.00" if wide else b"EEG-1100C V01.00"
    d = bytearray(0x1800)
    d[0:16] = d[0x81:0x91] = version
    d[0x91], d[0x17FE] = 1, 1
    struct.pack_into("<I", d, 0x92, 0x400)
    parts = []
    for first, n, when in ((0, 200, "20240229235958"), (200, 100, "20240301000010")):
        stored = np.round((x(len(inputs), first, n) + 3200) / (6399.902 / 65535)).astype("<u2")
        frames = np.vstack([stored, np.full((1, n), 7, "<u2")]).T.astype("<u2").tobytes()
        if wide:
            b = bytearray(0x48)
            b[0x14:0x22] = when.encode()
            struct.pack_into("<II", b, 0x28, 100, n // 10); struct.pack_into("<H", b, 0x44, len(inputs))
            lines = b"".join(struct.pack("<H8x", i) for i in inputs)
        else:
            b = bytearray(0x27)
            b[0x14:0x1A] = bytes.fromhex(when[2:])
            struct.pack_into("<HI", b, 0x1A, 0xC000 | 100, n // 10); b[0x26] = len(inputs)
            lines = b"".join(struct.pack("<B9x", i) for i in inputs)
        parts.append(bytes(b) + lines + frames)
    if wide:
        struct.pack_into("<I", d, 0x3EE, 0x1000)
        d[0x1011] = 1; struct.pack_into("<Q", d, 0x1012, 0x1100)
        d[0x1111] = 2; struct.pack_into("<Q16xQ", d, 0x1114, 0x1800, 0x1800 + len(parts[0]))
    else:
        d[0x411] = 2; struct.pack_into("<I16xI", d, 0x412, 0x1800, 0x1800 + len(parts[0]))
    write(name + ".EEG", bytes(d) + b"".join(parts))

    log = bytearray(0x400)
    log[0:16] = version; log[0x91] = 1
    struct.pack_into("<I", log, 0x92, 0x400)
    events = [(0, 0, "REC START"), (1, 250000, "eyes open, and a long text"), (2, 0, "REC START"), (2, 500000, "Müde")]
    one, two = (b"\0" * 0x12 + bytes([len(events), 0]) for _ in range(2))
    for s, more, text in events:
        t = text.encode().ljust(40, b"\0")
        one += t[:20] + b"%06d(240229235958)" % s + b"\0" * 5
        two += t[20:] + b"0000%06d" % more + b"\0" * 15
    struct.pack_into("<I", log, 0x92 + 20 * 22, 0x400 + len(one))
    write(name + ".LOG", bytes(log) + one + two)


nihon("ward", [0, 17, 8, 42], False)
write("ward.21E", "[ELECTRODE]\r\n0000=Fp1\r\n0017=Cz\r\n0008=\r\n0042=DC01\r\n[OTHER]\r\n0000=wrong\r\n")
nihon("many", [0, 16, 300], True)
write("many.21E", "[ELECTRODE]\r\n0000=Fp1\r\n0016=Fz\r\n0300=Pz\r\n")

write("night.lay", """[FileInfo]\r
File=old name.dat\r
FileType=Interleaved\r
SamplingRate=100\r
HeaderLength=0\r
Calibration=0.5\r
WaveformCount=3\r
DataType=0\r
[Patient]\r
TestDate=2024.02.29\r
TestTime=23:59:58\r
[ChannelMap]\r
Cz-Ref=2\r
Fp1-Ref=1\r
ECG-Ref=3\r
[Comments]\r
1.000,0.5,0,65543,seizure, left\r
2.500,0,0,65543,over\r
[SampleTimes]\r
0=86398.250\r
200=10.250\r
""")
write("night.dat", np.round(x(3, 0, 300) / 0.5).astype("<i2").T.tobytes())

NS = 5
header = lambda n: struct.pack("<4i", 1, 16 + 8 * NS, 4 * NS * n, NS) + struct.pack(f"<{NS}i", *(4 * n * i for i in range(NS))) + struct.pack(f"<{NS}i", *[100 << 8 | 32] * NS)
bin1, at = b"", 0
for n, new in ((50, 1), (50, 0), (50, 0), (50, 0), (40, 1), (40, 1), (20, 1)):
    bin1 += (header(n) if new else struct.pack("<i", 0)) + (x(NS, at, n) / 2).astype("<f4").tobytes()
    at += n
write("net.mff/signal1.bin", bin1)
start = '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n'
write("net.mff/info.xml", start + "<fileInfo><mffVersion>3</mffVersion><recordTime>2024-02-29T23:59:58.250000+01:00</recordTime></fileInfo>\n")
write("net.mff/info1.xml", start + "<dataInfo><calibrations><calibration><type>GCAL</type><channels>" + "".join(f'<ch n="{i + 1}">2.0</ch>' for i in range(NS)) + "</channels></calibration></calibrations></dataInfo>\n")
write("net.mff/epochs.xml", start + "<epochs><epoch><beginTime>0</beginTime><endTime>2000000</endTime><firstBlock>1</firstBlock><lastBlock>4</lastBlock></epoch><epoch><beginTime>12000000</beginTime><endTime>13000000</endTime><firstBlock>5</firstBlock><lastBlock>7</lastBlock></epoch></epochs>\n")
places = [("", 1, 0, (-3, 8, 5)), ("", 2, 0, (3, 8, 5)), ("", 3, 0, (-6, 0, 6)), ("", 4, 0, (6, 0, 6)), ("Vertex Reference", 1001, 1, (0, 0, 10)), ("Nasion", 2002, 2, (0, 10, -3)), ("Left periauricular point", 2011, 2, (-7, 0, -3)), ("Right periauricular point", 2010, 2, (7, 0, -3))]
write("net.mff/coordinates.xml", start + "<coordinates><sensorLayout><sensors>" + "".join(f"<sensor><name>{a}</name><number>{n}</number><type>{t}</type><x>{p[0]}</x><y>{p[1]}</y><z>{p[2]}</z></sensor>" for a, n, t, p in places) + "</sensors></sensorLayout></coordinates>\n")
events = [("00:00:10.750000", 500000, "a&amp;b"), ("23:59:59.250000", 1000, "DIN1")]
write("net.mff/Events_DIN.xml", start + "<eventTrack>" + "".join(f"<event><beginTime>2024-{'02-29' if t > '1' else '03-01'}T{t}+01:00</beginTime><duration>{d}</duration><code>{c}</code></event>" for t, d, c in events) + "</eventTrack>\n")

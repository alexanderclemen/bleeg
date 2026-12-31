"""The examples of the README, run as they stand there."""
import re
import wave
from pathlib import Path

import numpy as np


def test_readme(tmp_path, monkeypatch, capsys):
    text = (Path(__file__).parents[1] / "README.md").read_text(encoding="utf-8")
    code = "\n".join(re.findall(r"```python\n(.*?)```", text, re.DOTALL))
    monkeypatch.chdir(tmp_path)
    # A minute of a hum that swells and fades.
    t = np.arange(8000 * 60) / 8000
    with wave.open("story.wav", "wb") as f:
        f.setparams((1, 2, 8000, 0, "NONE", ""))
        f.writeframes((9000 * np.sin(800 * t) * (1 + np.sin(t * t))).astype("<i2").tobytes())
    exec(code, {})
    said = capsys.readouterr().out
    for line in re.findall(r"print\(.*\) +# (.*)", code):
        # A comment may leave out what follows, or add a word of its own.
        want = re.match(r"<.*?>|\([\d, ]+\)|\[[^\]]*?(?=, \.\.\.|\])", line)
        if want:
            assert want[0] in said, line
    assert (tmp_path / "page.svg").read_text(encoding="utf-8").startswith("<svg")

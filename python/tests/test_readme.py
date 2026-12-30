"""The examples of the README, run as they stand there."""
import re
from pathlib import Path


def test_readme(tmp_path, monkeypatch, capsys):
    text = (Path(__file__).parents[1] / "README.md").read_text(encoding="utf-8")
    code = "\n".join(re.findall(r"```python\n(.*?)```", text, re.DOTALL))
    monkeypatch.chdir(tmp_path)
    exec(code, {})
    said = capsys.readouterr().out
    for line in re.findall(r"print\(.*\) +# (.*)", code):
        # A comment may leave out what follows, or add a word of its own.
        want = re.match(r"<.*?>|\([\d, ]+\)|\[[^\]]*?(?=, \.\.\.|\])", line)
        if want:
            assert want[0] in said, line
    assert (tmp_path / "page.svg").read_text(encoding="utf-8").startswith("<svg")

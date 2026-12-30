from __future__ import annotations


class EegError(Exception):
    """Something that the library can't do with this file or these numbers. The message is fit to show to a person.

    ``code`` is one of the codes of the JavaScript library, such as ``"not-edf"`` or ``"no-such-channel"``.
    """

    def __init__(self, code: str, message: str) -> None:
        super().__init__(code, message)
        self.code = code
        self.message = message

    def __str__(self) -> str:
        return self.message

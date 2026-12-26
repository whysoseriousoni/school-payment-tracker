"""
Text recognition with RapidOCR (PaddleOCR models on ONNX Runtime). Open source, CPU only,
and offline: the models ship inside the Python package. Images are never written or logged.
"""

import io
import threading
from functools import cache

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_PIXELS = 40_000_000
LONG_SIDE = 1600
MIN_CONFIDENCE = 0.55

_lock = threading.Lock()  # one image at a time keeps the computer responsive


class UnreadableImage(ValueError):
    """The message is safe to show to the user."""


def load_image(data: bytes) -> Image.Image:
    try:
        image = Image.open(io.BytesIO(data))
        if image.width * image.height > MAX_PIXELS:
            raise UnreadableImage("The picture is too large. Use one under 40 megapixels.")
        image = ImageOps.exif_transpose(image).convert("RGB")  # phone photos are often rotated
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
        raise UnreadableImage("This is not a picture that can be read. Use a JPG or PNG.") from error
    image.thumbnail((LONG_SIDE, LONG_SIDE))
    return image


@cache
def _engine():
    from rapidocr import RapidOCR  # imported late: it takes a moment and most requests don't need it

    return RapidOCR(params={"Global.log_level": "critical"})


def read_lines(image: Image.Image) -> list[str]:
    """Lines of text, top to bottom then left to right."""
    import numpy

    with _lock:
        result = _engine()(numpy.asarray(image)[:, :, ::-1].copy())  # the models expect BGR
    if result is None or result.txts is None:
        return []
    found = []
    for box, text, score in zip(result.boxes, result.txts, result.scores, strict=True):
        if score >= MIN_CONFIDENCE and text.strip():
            top, bottom = float(box[:, 1].min()), float(box[:, 1].max())
            found.append(((top + bottom) / 2, float(box[:, 0].min()), bottom - top, text.strip()))
    found.sort()
    # words whose centres are close together belong to the same printed line
    rows: list[list] = []
    for item in found:
        if rows and item[0] - rows[-1][-1][0] < item[2] * 0.5:
            rows[-1].append(item)
        else:
            rows.append([item])
    return ["  ".join(text for *_, text in sorted(row, key=lambda i: i[1])) for row in rows]

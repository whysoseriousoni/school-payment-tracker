"""Reads an ID card picture into form fields. The picture is processed here and not kept."""

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from api.security import current_user
from ocr import engine, id_card

router = APIRouter(prefix="/ocr", tags=["ocr"], dependencies=[Depends(current_user)])

MAX_BYTES = 10 * 1024 * 1024


def _read_upright(image) -> list[str]:
    """Cards are often photographed sideways or upside down: turn until the fields make sense."""
    best, best_score = [], None
    for angle in (0, 90, 270, 180):
        lines = engine.read_lines(image.rotate(angle, expand=True) if angle else image)
        score, complete = id_card.readability(lines)
        if complete:
            return lines
        if best_score is None or score > best_score:
            best, best_score = lines, score
    return best


@router.post("/id-card")
def read_id_card(files: list[UploadFile] = File(...)):
    """One or two pictures (front and back of the same card)."""
    if len(files) > 2:
        raise HTTPException(422, "Choose at most two pictures: the front and back of one card.")
    lines: list[str] = []
    for upload in files:
        data = upload.file.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise HTTPException(413, "Each picture must be under 10 MB.")
        try:
            image = engine.load_image(data)
        except engine.UnreadableImage as error:
            raise HTTPException(422, str(error)) from error
        lines += _read_upright(image)
    result = id_card.parse(lines)
    if not result["fields"]:
        result["warnings"] = ["Nothing could be read. Use a flat, sharp, well-lit picture of the card."]
    return result

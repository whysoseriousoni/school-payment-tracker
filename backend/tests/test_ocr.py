"""ID card reading. The cards and numbers here are made up."""

import io

import pytest
from PIL import Image, ImageDraw, ImageFont

from ocr import engine, id_card, receipt

FRONT = ["GOVERNMENT OF INDIA", "Kavya Sundaram", "DOB: 14/03/2019", "FEMALE", "2341 2341 2346"]


def test_front_of_aadhaar():
    fields = id_card.parse(FRONT + ["VID: 9123 4567 8901 2345"])["fields"]
    assert fields == {
        "name": "Kavya Sundaram",
        "date_of_birth": "2019-03-14",
        "year_of_birth": 2019,
        "aadhaar_number": "234123412346",
        "last_4_digits": "2346",
        "gender": "Female",
    }


def test_back_gives_parent_and_address():
    fields = id_card.parse(["Address:", "D/O Ramesh Sundaram, 12 Gandhi Street,", "Tamil Nadu - 602002"])
    assert fields["fields"]["relative_name"] == "Ramesh Sundaram"
    assert fields["fields"]["relative_relation"] == "daughter of"
    assert fields["fields"]["address"] == "12 Gandhi Street, Tamil Nadu - 602002"


def test_doubtful_values_are_left_blank():
    result = id_card.parse(["RaviKumar", "Year of Birth : 1988", "2341 2341 2345", "DOB: 31/02/2019"])
    assert "aadhaar_number" not in result["fields"]
    assert any("Aadhaar check" in warning for warning in result["warnings"])


def test_masked_number_and_labelled_school_card():
    fields = id_card.parse(["Student Name: Arun P", "Father's Name: Prakash", "XXXX XXXX 5303"])["fields"]
    assert (fields["name"], fields["relative_name"], fields["last_4_digits"]) == ("Arun P", "Prakash", "5303")


def test_not_a_picture():
    with pytest.raises(engine.UnreadableImage):
        engine.load_image(b"not a picture")


def _picture() -> bytes:
    image = Image.new("RGB", (900, 500), "white")
    draw, font = ImageDraw.Draw(image), ImageFont.load_default(size=36)
    for row, text in enumerate(FRONT):
        draw.text((80, 50 + row * 80), text, font=font, fill="black")
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


def test_real_engine_reads_a_card():
    lines = engine.read_lines(engine.load_image(_picture()))
    fields = id_card.parse(lines)["fields"]
    assert (fields["name"], fields["date_of_birth"], fields["last_4_digits"]) == (
        "Kavya Sundaram",
        "2019-03-14",
        "2346",
    )


# ---------- payment receipts ----------


@pytest.mark.parametrize(
    "lines, reference",
    [
        (["Paid successfully", "UPI transaction ID", "636012345678"], "636012345678"),
        (["Transaction ID T2612261159001234567890", "UTR: 512345678901"], "512345678901"),
        (["UPI Ref No. 436012345678"], "436012345678"),
        (["SALE", "BATCH NO 000012", "RRN : 636011223344", "APPR CODE 004521"], "636011223344"),
        (["Auth Code: 045210"], "045210"),
    ],
)
def test_receipt_reference(lines, reference):
    assert receipt.parse(lines)["fields"]["reference"] == reference


def test_receipt_amount_and_failures():
    result = receipt.parse(["Payment failed", "₹ 2,500.00", "To 9123456780@upi"])
    assert result["fields"] == {"amount_paise": 250000}
    assert len(result["warnings"]) == 2

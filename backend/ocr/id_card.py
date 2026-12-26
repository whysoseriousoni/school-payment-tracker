"""
Picks the fields out of the text of an ID card (Aadhaar, or a card with "Name:" style labels).
Plain text processing, no OCR here. Anything doubtful is left blank with a warning:
a wrong value that looks right is worse than an empty box.
"""

import re
from datetime import date

from data_management.services.identifier_crypto import normalise_aadhaar

NOT_A_NAME = re.compile(
    r"government|india|authority|unique|identification|aadh|adhaar|enrol|address|birth|\bdob\b|male|"
    r"download|issue|print|mobile|phone|school|identity|card|father|mother|guardian|valid|www|help|\bvid\b",
    re.IGNORECASE,
)
NAME = re.compile(r"[A-Za-z][A-Za-z .'-]{1,59}")
DATE = re.compile(r"\b(\d{2})\s*[/.-]\s*(\d{2})\s*[/.-]\s*(\d{4})\b")
AADHAAR = re.compile(r"(?<![\dXx])(?<!\d )(\d{4}[ -]?\d{4}[ -]?\d{4})(?![ -]?\d)")
MASKED = re.compile(r"[Xx*]{4}[ -]?[Xx*]{4}[ -]?(\d{4})")
RELATIVE = re.compile(r"\b([SDWC])\s*/\s*O\b\s*[:.,-]?\s*([A-Za-z][A-Za-z .'-]+)", re.IGNORECASE)
LABEL = re.compile(
    r"\b(father'?s?|mother'?s?|guardian'?s?)\s*(?:name)?\s*[:-]\s*([A-Za-z][A-Za-z .'-]+)", re.IGNORECASE
)
OWN_NAME = re.compile(r"^\s*(?:student'?s?\s+)?name\s*[:-]\s*([A-Za-z][A-Za-z .'-]+)", re.IGNORECASE)


def _clean_name(text: str) -> str:
    # OCR sometimes drops the space in "RaviKumar" or "R.Kumar"
    text = re.sub(r"(?<=[a-z])(?=[A-Z])|(?<=\.)(?=[A-Za-z])", " ", text)
    return " ".join(text.split()).strip(" .-'")


def _as_date(match: re.Match) -> str | None:
    day, month, year = (int(part) for part in match.groups())
    try:
        value = date(year, month, day)
    except ValueError:
        return None
    return value.isoformat() if year >= 1900 and value <= date.today() else None


def _birth(lines: list[str]) -> tuple[str | None, int | None, int | None]:
    """(date of birth, year of birth, index of the line it was on)."""
    for index, line in enumerate(lines):
        if re.search(r"d\.?o\.?b|date of birth|year of birth|\byob\b", line, re.IGNORECASE):
            # the value can be on the same line or the next one
            for text in lines[index : index + 2]:
                if match := DATE.search(text):
                    value = _as_date(match)
                    return value, int(value[:4]) if value else None, index
                if match := re.search(r"\b(19\d\d|20\d\d)\b", text):
                    return None, int(match[1]), index
    for index, line in enumerate(lines):  # no label: any date that is not an issue or print date
        match = DATE.search(line)
        if match and not re.search(r"issue|download|print|valid", line, re.IGNORECASE):
            value = _as_date(match)
            return value, int(value[:4]) if value else None, index
    return None, None, None


def _person(lines: list[str], birth_line: int | None) -> str | None:
    for line in lines:
        if match := OWN_NAME.match(line):
            return _clean_name(match[1])
    if birth_line is None:
        return None
    # on an Aadhaar card the English name is the nearest plain line above the date of birth
    for line in reversed(lines[max(0, birth_line - 4) : birth_line]):
        if NAME.fullmatch(line) and not NOT_A_NAME.search(line) and not RELATIVE.search(line):
            return _clean_name(line)
    return None


def _address(lines: list[str]) -> str | None:
    for index, line in enumerate(lines):
        if match := re.search(r"\baddress\b\s*[:-]?\s*(.*)", line, re.IGNORECASE):
            parts = [match[1]]
            for text in lines[index + 1 : index + 8]:
                if re.search(r"(?<!\d)\d{6}(?!\d)", parts[-1]):  # ends at the PIN code
                    break
                if not AADHAAR.search(text):
                    parts.append(text)
            cleaned = ", ".join(p.strip(" ,") for p in parts if re.search(r"[A-Za-z0-9]{2}", p))
            return RELATIVE.sub("", cleaned).strip(" ,") or None
    return None


def parse(lines: list[str]) -> dict:
    """Returns {"fields": {...only what was found...}, "warnings": [...]}."""
    fields: dict = {}
    warnings: list[str] = []
    text = "\n".join(lines)

    born, year, birth_line = _birth(lines)
    if born:
        fields["date_of_birth"] = born
    if year:
        fields["year_of_birth"] = year
        if not born:
            warnings.append("Only the year of birth was found, not a full date.")

    if name := _person(lines, birth_line):
        fields["name"] = name

    for match in AADHAAR.finditer("\n".join(line for line in lines if not re.search(r"\bvid\b", line, re.I))):
        try:
            fields["aadhaar_number"] = normalise_aadhaar(match[1])
            break
        except ValueError:
            warnings.append("A 12-digit number was read but fails the Aadhaar check; type it from the card.")
    if "aadhaar_number" in fields:
        fields["last_4_digits"] = fields["aadhaar_number"][-4:]
        warnings = [w for w in warnings if "Aadhaar check" not in w]
    elif match := MASKED.search(text):
        fields["last_4_digits"] = match[1]

    if match := RELATIVE.search(text) or LABEL.search(text):
        kind = match[1].lower()
        fields["relative_name"] = _clean_name(match[2].split(",")[0])
        fields["relative_relation"] = {"s": "son of", "d": "daughter of", "w": "wife of", "c": "care of"}.get(
            kind, kind.rstrip("'s")
        )

    if match := re.search(r"\b(female|male|transgender)\b", text, re.IGNORECASE):
        fields["gender"] = match[1].title()
    if match := re.search(r"(?:mobile|phone|mob)\D{0,10}?(?<!\d)([6-9]\d{9})(?!\d)", text, re.IGNORECASE):
        fields["mobile_number"] = match[1]
    if address := _address(lines):
        fields["address"] = address
    return {"fields": fields, "warnings": list(dict.fromkeys(warnings))}


def readability(lines: list[str]) -> tuple[int, bool]:
    """(score, complete) of one reading; used to find which way up a card was photographed."""
    result = parse(lines)["fields"]
    name, born = "name" in result, "year_of_birth" in result
    number, address = "last_4_digits" in result, "address" in result
    score = 2 * (name + born + number + address)
    # upside down, the number at the foot of the card is read before the date of birth
    birth_line = _birth(lines)[2]
    number_line = next(
        (i for i, line in enumerate(lines) if AADHAAR.search(line) or MASKED.search(line)), None
    )
    upside_down = birth_line is not None and number_line is not None and number_line < birth_line
    if upside_down:
        score -= 3
    return score, not upside_down and number and ((name and born) or address)

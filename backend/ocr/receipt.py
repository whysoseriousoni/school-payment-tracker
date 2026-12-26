"""
Picks the transaction reference out of the text of a UPI screen or card slip.
Plain text processing, no OCR here. Only a number with a recognisable label is used.
"""

import re

# Best first: the bank's UTR identifies a UPI payment everywhere, app-specific IDs only in that app.
LABELS = (
    r"\bUTR\b(?:\s*(?:no|number|id))?",
    r"UPI\s*(?:Ref(?:erence)?\.?|transaction|txn)\s*(?:no|number|id)?",
    r"\bRRN\b(?:\s*(?:no|number))?",
    r"(?:bank\s*)?Ref(?:erence)?\.?\s*(?:no|number|id)\b",
    r"(?:transaction|txn)\s*(?:id|no|number|reference)",
    r"(?:approval|auth)\s*code",
)
AMOUNT = re.compile(r"(?:₹|\bRs\.?|\bINR\b|\bamount\b)\s*[:.]?\s*(\d[\d,]*(?:\.\d{1,2})?)", re.IGNORECASE)


def _value(text: str) -> str | None:
    """The first code-like word: at least 6 characters with mostly digits."""
    for word in re.findall(r"[A-Za-z0-9]{6,35}", text):
        if sum(c.isdigit() for c in word) >= max(6, len(word) // 2):
            return word
    return None


def _labelled(lines: list[str], label: str) -> str | None:
    for index, line in enumerate(lines):
        if match := re.search(label, line, re.IGNORECASE):
            # the number is after the label, or on the next line
            for text in (line[match.end() :], *lines[index + 1 : index + 2]):
                if value := _value(text):
                    return value
    return None


def parse(lines: list[str]) -> dict:
    """Returns {"fields": {...only what was found...}, "warnings": [...]}."""
    fields: dict = {}
    for label in LABELS:
        if reference := _labelled(lines, label):
            fields["reference"] = reference
            break
    text = "\n".join(lines)
    if match := AMOUNT.search(text):
        fields["amount_paise"] = round(float(match[1].replace(",", "")) * 100)
    warnings = [] if "reference" in fields else ["No transaction number was found; type it in."]
    if re.search(r"\b(failed|declined|pending|processing)\b", text, re.IGNORECASE):
        warnings.append("The receipt says failed or pending. Check that the money arrived.")
    return {"fields": fields, "warnings": warnings}

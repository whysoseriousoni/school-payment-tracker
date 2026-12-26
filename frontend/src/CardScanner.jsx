import { useState } from "react";
import { api } from "./api";
import { Note, useAction } from "./ui";

const LABELS = {
  name: "Name",
  date_of_birth: "Date of birth",
  full_number: "Aadhaar number",
  last_4_digits: "Aadhaar last 4 digits",
  guardian_name: "Guardian name",
  year_of_birth: "Year of birth",
  mobile_number: "Mobile",
};

/**
 * "Scan ID card": reads the picture(s) and types what was found into the surrounding form.
 * `targets(found)` returns { formFieldName: value }. Nothing is saved until the form is submitted.
 */
export function CardScanner({ label, targets }) {
  const [result, setResult] = useState(null);
  const [run, busy] = useAction();

  const scan = (event) => {
    const input = event.target;
    const { form } = input;
    const files = [...input.files];
    if (!files.length) return;
    setResult(null);
    run(async () => {
      const body = new FormData();
      files.forEach((file) => body.append("files", file));
      const { fields, warnings } = await api.post("/ocr/id-card", body);
      const filled = [];
      for (const [name, value] of Object.entries(targets(fields))) {
        const control = form.elements.namedItem(name);
        if (control && value) {
          control.value = value;
          filled.push(LABELS[name] || name);
        }
      }
      setResult({ filled, warnings, address: fields.address, gender: fields.gender });
    }).finally(() => {
      input.value = ""; // so the same picture can be chosen again
    });
  };

  return (
    <div className="wide scanner">
      <label className="field">
        <span>{label} (photo of the front, and the back if needed)</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={scan} />
      </label>
      {busy && <p className="muted">Reading the card…</p>}
      {result && (
        <Note kind={result.filled.length ? "success" : "warning"}>
          {result.filled.length
            ? `Filled: ${result.filled.join(", ")}. Check them against the card.`
            : "Nothing filled."}
          {result.warnings.map((warning) => (
            <div key={warning}>{warning}</div>
          ))}
          {result.address && <div>Address on the card: {result.address}</div>}
          {result.gender && <div>Gender on the card: {result.gender}</div>}
        </Note>
      )}
    </div>
  );
}

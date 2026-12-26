import { titleCase } from "../../api";
import { Field, Select, useApp, useLoad } from "../../ui";
import { GuardianFields, guardianBody } from "../Guardians";

export const number = (value) => Number(value) || null;

export const identifierBody = ({ full_number, last_4_digits }) => ({ full_number, last_4_digits });

/** New guardian / existing guardian / skip. Fields are read from the surrounding form. */
export function GuardianChooser({ mode, setMode, allowSkip }) {
  const { meta } = useApp();
  const { data: existing } = useLoad(mode === "existing" ? "/guardians" : null);
  const modes = [
    ["new", "New guardian"],
    ["existing", "Existing guardian"],
    ...(allowSkip ? [["skip", "Skip for now"]] : []),
  ];
  return (
    <>
      <div className="wide row">
        {modes.map(([value, label]) => (
          <label key={value} className="check">
            <input type="radio" checked={mode === value} onChange={() => setMode(value)} /> {label}
          </label>
        ))}
      </div>
      {mode !== "skip" && (
        <Field label="Relation">
          <Select name="relation_type" options={meta.relations.map((r) => [r, titleCase(r)])} />
        </Field>
      )}
      {mode === "new" && <GuardianFields />}
      {mode === "existing" && (
        <Field label="Choose guardian">
          <Select
            name="guardian_id"
            required
            blank="Select…"
            options={(existing || []).map((g) => [
              g.id,
              `${g.name} (${g.mobile_number || "no mobile"})${g.students.length ? ` - ${g.students.join(", ")}` : ""}`,
            ])}
          />
        </Field>
      )}
    </>
  );
}

export const guardianLink = (mode, values) =>
  mode === "existing"
    ? { guardian_id: Number(values.guardian_id), relation_type: values.relation_type }
    : { new_guardian: guardianBody(values), relation_type: values.relation_type };

export function AadhaarFields() {
  return (
    <>
      <Field
        label="Aadhaar number (12 digits, stored encrypted)"
        name="full_number"
        inputMode="numeric"
        autoComplete="off"
      />
      <Field label="…or only the last 4 digits" name="last_4_digits" maxLength="4" inputMode="numeric" />
    </>
  );
}

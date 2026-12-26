import { CardScanner } from "../../CardScanner";
import { useState } from "react";
import { api, query, rupees } from "../../api";
import { Card, Field, Form, Select, TermPick, useAction, useApp, useCurrentTerm, useLoad } from "../../ui";
import { number, identifierBody, GuardianChooser, AadhaarFields, guardianLink } from "./forms";

export function AddStudent({ onAdded }) {
  const { meta, toast } = useApp();
  const [run] = useAction();
  const [term, setTerm] = useCurrentTerm();
  const [mode, setMode] = useState("new");
  const { data: plans } = useLoad(term ? `/fees/plans${query({ academic_year_id: term, active_only: true })}` : null);
  const [student_class, setClass] = useState("");
  const [category, setCategory] = useState("");
  const [picked, setPicked] = useState(null); // tuition plan chosen by hand

  const label = (p) => `${rupees(p.annual_amount_paise)} - ${p.code}${p.category ? ` (${p.category})` : ""}`;
  const tuition = (plans || []).filter(
    (p) => p.fee_type === "TUITION" && p.student_class === student_class && (!p.category || p.category === category),
  );
  const defaults = tuition.filter((p) => p.is_default);
  // the default plan (the one for the category first), or the only plan that fits
  const suggested = defaults.find((p) => p.category) || defaults[0] || (tuition.length === 1 ? tuition[0] : null);
  const tuitionId = picked ?? (student_class && category && suggested ? String(suggested.id) : "");
  const van = (plans || []).filter(
    (p) => p.fee_type === "VAN" && (!p.student_class || p.student_class === student_class),
  );

  const submit = (v) =>
    run(async () => {
      const { student, has_tuition } = await api.post("/students", {
        name: v.name,
        date_of_birth: v.date_of_birth || null,
        category: v.category,
        date_of_join: v.date_of_join,
        class_joined: v.student_class,
        admission_no: v.admission_no,
        notes: v.notes,
        enrollment: {
          academic_year_id: term,
          student_class: v.student_class,
          section: v.section,
          roll_no: number(v.roll_no),
        },
        tuition_plan_id: number(tuitionId),
        van_plan_id: number(v.van_plan_id),
        identifier: v.full_number || v.last_4_digits ? identifierBody(v) : null,
        guardians: mode === "skip" ? [] : [{ ...guardianLink(mode, v), is_primary: true }],
      });
      toast(`Added ${student.name} (admission no ${student.admission_no}).`);
      if (!has_tuition) toast("No tuition fee was assigned. Add it under the student's Update fees.", "warning");
      setClass("");
      setCategory("");
      setPicked(null);
      onAdded();
    });

  return (
    <Card>
      <div className="grid filters">
        <TermPick value={term} onChange={setTerm} />
      </div>
      <Form onSubmit={submit} reset>
        <h2 className="wide">Student</h2>
        <CardScanner
          label="Scan student's ID card"
          targets={(card) => ({
            name: card.name,
            date_of_birth: card.date_of_birth,
            full_number: card.aadhaar_number,
            last_4_digits: card.aadhaar_number ? "" : card.last_4_digits,
            guardian_name: card.relative_name,
          })}
        />
        <Field label="Full name *" name="name" required />
        <Field label="Date of birth" name="date_of_birth" type="date" max={meta.today} />
        <Field label="Category *">
          <Select
            name="category"
            options={meta.categories}
            blank="Select…"
            required
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPicked(null);
            }}
          />
        </Field>
        <Field
          label="Date of joining *"
          name="date_of_join"
          type="date"
          defaultValue={meta.today}
          max={meta.today}
          required
        />
        <Field label="Admission number" name="admission_no" placeholder="Leave blank to auto-number" />
        <Field label="Notes" name="notes" />
        <AadhaarFields />
        <h2 className="wide">Class and fees</h2>
        <Field label="Class *">
          <Select
            name="student_class"
            options={meta.classes}
            blank="Select…"
            required
            value={student_class}
            onChange={(e) => {
              setClass(e.target.value);
              setPicked(null);
            }}
          />
        </Field>
        <Field label="Section *">
          <Select name="section" options={meta.sections} />
        </Field>
        <Field label="Roll no (optional)" name="roll_no" type="number" min="1" />
        <Field label="Tuition fee (yearly)">
          <Select
            name="tuition_choice"
            value={tuitionId}
            onChange={(e) => setPicked(e.target.value)}
            blank={
              suggested && tuitionId
                ? undefined
                : student_class && !tuition.length
                  ? "No plan for this class"
                  : "No tuition fee yet"
            }
            options={tuition.map((p) => [p.id, label(p)])}
          />
        </Field>
        <Field label="Van (only if used)">
          <Select name="van_plan_id" blank="No van" options={van.map((p) => [p.id, label(p)])} />
        </Field>
        <h2 className="wide">Guardian</h2>
        <GuardianChooser mode={mode} setMode={setMode} allowSkip />
        <button className="primary">Add student</button>
      </Form>
    </Card>
  );
}

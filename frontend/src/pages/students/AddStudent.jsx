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
  const planOptions = (type) =>
    (plans || [])
      .filter((p) => p.fee_type === type)
      .map((p) => [
        p.id,
        `${p.code}${p.student_class ? ` (Class ${p.student_class}${p.category ? `, ${p.category}` : ""})` : ""} - ${rupees(p.annual_amount_paise)}`,
      ]);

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
        tuition_plan_id: number(v.tuition_plan_id),
        van_plan_id: number(v.van_plan_id),
        identifier: v.full_number || v.last_4_digits ? identifierBody(v) : null,
        guardians: mode === "skip" ? [] : [{ ...guardianLink(mode, v), is_primary: true }],
      });
      toast(`Added ${student.name} (admission no ${student.admission_no}).`);
      if (!has_tuition)
        toast(
          "No default tuition plan matches this class and category - assign one in Fee plans or on Collect fees.",
          "warning",
        );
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
          <Select name="category" options={meta.categories} blank="Select…" required />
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
        <h2 className="wide">Class and fees</h2>
        <Field label="Class *">
          <Select name="student_class" options={meta.classes} blank="Select…" required />
        </Field>
        <Field label="Section *">
          <Select name="section" options={meta.sections} />
        </Field>
        <Field label="Roll no (optional)" name="roll_no" type="number" min="1" />
        <Field label="Tuition fee plan">
          <Select name="tuition_plan_id" blank="Default for class and category" options={planOptions("TUITION")} />
        </Field>
        <Field label="Van">
          <Select name="van_plan_id" blank="No van" options={planOptions("VAN")} />
        </Field>
        <h2 className="wide">Aadhaar</h2>
        <AadhaarFields />
        <h2 className="wide">Guardian</h2>
        <GuardianChooser mode={mode} setMode={setMode} allowSkip />
        <button className="primary">Add student</button>
      </Form>
    </Card>
  );
}

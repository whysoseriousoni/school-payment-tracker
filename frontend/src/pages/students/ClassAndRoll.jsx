import { api } from "../../api";
import { Field, Form, Note, Select, Table, TermPick, useApp, useCurrentTerm } from "../../ui";
import { number } from "./forms";

export function ClassAndRoll({ profile, change }) {
  const { meta, user } = useApp();
  const [term, setTerm] = useCurrentTerm();
  const enrollment = profile.enrollments.find((e) => e.academic_year_id === term);
  const label = meta.years.find((y) => y.id === term)?.label;
  return (
    <>
      <Table
        rows={profile.enrollments}
        columns={[
          ["Term", (e) => e.academic_year_label],
          ["Class", (e) => `${e.student_class}-${e.section}`],
          ["Roll", (e) => e.roll_no],
          ["Outcome", (e) => e.outcome || "In progress"],
        ]}
      />
      <div className="grid filters">
        <TermPick label="Term to manage" value={term} onChange={setTerm} />
      </div>
      {enrollment ? (
        <div key={enrollment.enrollment_id}>
          <Form
            onSubmit={(v) =>
              change(
                () =>
                  api.put(`/enrollments/${enrollment.enrollment_id}`, {
                    section: v.section,
                    roll_no: number(v.roll_no),
                  }),
                "Section and roll number saved.",
              )
            }
          >
            <Field label="Section">
              <Select name="section" options={meta.sections} defaultValue={enrollment.section} />
            </Field>
            <Field
              label="Roll no (blank = none)"
              name="roll_no"
              type="number"
              min="1"
              defaultValue={enrollment.roll_no || ""}
            />
            <button>Save section / roll</button>
          </Form>
          {user.isAdmin && (
            <Form
              onSubmit={(v) =>
                change(
                  () => api.post(`/enrollments/${enrollment.enrollment_id}/class`, v),
                  `Class changed to ${v.student_class}; tuition fees regenerated.`,
                )
              }
            >
              <Field label="Correct a wrongly entered class (before any tuition is paid)">
                <Select name="student_class" options={meta.classes} defaultValue={enrollment.student_class} />
              </Field>
              <button>Change class</button>
            </Form>
          )}
        </div>
      ) : (
        <Form
          key={term}
          onSubmit={(v) =>
            change(
              () =>
                api.post(`/students/${profile.student_id}/enrollments`, {
                  academic_year_id: term,
                  student_class: v.student_class,
                  section: v.section,
                  roll_no: number(v.roll_no),
                }),
              `Enrolled in ${label}.`,
            )
          }
        >
          <Note>Not enrolled in {label}.</Note>
          <Field label="Class">
            <Select name="student_class" options={meta.classes} blank="Select…" required />
          </Field>
          <Field label="Section">
            <Select name="section" options={meta.sections} />
          </Field>
          <Field label="Roll no (optional)" name="roll_no" type="number" min="1" />
          <button className="primary">Enrol in {label}</button>
        </Form>
      )}
    </>
  );
}

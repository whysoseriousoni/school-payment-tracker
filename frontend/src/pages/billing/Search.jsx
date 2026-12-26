import { useState } from "react";
import { api, query, titleCase } from "../../api";
import { Card, Field, Pick, Table, TermPick, useAction, useApp, useCurrentTerm, useLoad } from "../../ui";

export function Search({ onPick }) {
  const { meta } = useApp();
  const [term, setTerm] = useCurrentTerm();
  const [text, setText] = useState("");
  const [student_class, setClass] = useState("");
  const [section, setSection] = useState("");
  const [run] = useAction();
  const active = text.trim() || student_class;
  const { data } = useLoad(
    active ? `/students${query({ text, academic_year_id: term, student_class, section })}` : null,
  );

  // Enter also finds a student who is not enrolled in the chosen term, by ID or admission number.
  const lookup = (event) => {
    event.preventDefault();
    if (data?.length === 1) return onPick(data[0].student_id, term);
    if (!data?.length && text.trim())
      run(async () => onPick((await api.get(`/students/lookup${query({ value: text })}`)).student_id));
  };

  return (
    <Card title="Find student">
      <form className="grid filters" onSubmit={lookup}>
        <Field
          label="Name, ID, admission no or mobile"
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoFocus
        />
        <TermPick value={term} onChange={setTerm} />
        <Pick label="Class" value={student_class} onChange={setClass} options={meta.classes} blank="All" />
        <Pick label="Section" value={section} onChange={setSection} options={meta.sections} blank="All" />
      </form>
      {!active ? (
        <p className="muted">Type part of a name, or choose a class.</p>
      ) : (
        <Table
          rows={data}
          rowKey={(s) => s.student_id}
          onRow={(s) => onPick(s.student_id, term)}
          empty="No matching students. Press Enter to search every term by ID or admission number."
          columns={[
            ["ID", (s) => s.student_id],
            ["Admission no", (s) => s.admission_no],
            ["Name", (s) => s.name],
            ["Class", (s) => `${s.student_class}-${s.section}`],
            ["Roll", (s) => s.roll_no],
            ["Guardian", (s) => s.guardian_name],
            ["Mobile", (s) => s.guardian_mobile],
            ["Status", (s) => titleCase(s.status)],
          ]}
        />
      )}
    </Card>
  );
}

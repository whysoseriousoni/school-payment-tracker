import { useState } from "react";
import { api, query } from "../../api";
import { Card, Pick, Table, TermPick, useAction, useApp, useCurrentTerm, useLoad } from "../../ui";

export function RollNumbers() {
  const { meta, user } = useApp();
  const [term, setTerm] = useCurrentTerm();
  const [student_class, setClass] = useState(meta.classes[0]);
  const [section, setSection] = useState(meta.sections[0]);
  const [run, busy] = useAction();
  const { data, reload } = useLoad(
    `/students${query({ academic_year_id: term, student_class, section, status: "ACTIVE", limit: 5000 })}`,
  );
  const assign = async (only_missing) => {
    if (
      await run(
        () => api.post("/roll-numbers", { academic_year_id: term, student_class, section, only_missing }),
        (r) => `Assigned ${r.assigned} roll numbers.`,
      )
    )
      reload();
  };
  return (
    <Card>
      <div className="grid filters">
        <TermPick value={term} onChange={setTerm} />
        <Pick label="Class" value={student_class} onChange={setClass} options={meta.classes} />
        <Pick label="Section" value={section} onChange={setSection} options={meta.sections} />
      </div>
      <Table
        rows={data}
        columns={[
          ["Roll", (s) => s.roll_no],
          ["Name", (s) => s.name],
          ["Admission no", (s) => s.admission_no],
        ]}
      />
      <div className="row">
        <button className="primary" disabled={busy} onClick={() => assign(true)}>
          Assign missing roll numbers (alphabetical)
        </button>
        {user.isAdmin && (
          <button disabled={busy} onClick={() => window.confirm("Renumber the whole section?") && assign(false)}>
            Renumber whole section
          </button>
        )}
      </div>
    </Card>
  );
}

import { useState } from "react";
import { query, titleCase } from "../../api";
import { Card, Field, Pick, Table, TermPick, useApp, useCurrentTerm, useLoad } from "../../ui";
import { Manage } from "./Manage";

export function Find() {
  const { meta } = useApp();
  const [term, setTerm] = useCurrentTerm();
  const [filters, setFilters] = useState({ text: "", student_class: "", section: "", category: "", status: "" });
  const [selected, setSelected] = useState(null);
  const { data, reload } = useLoad(`/students${query({ ...filters, academic_year_id: term })}`);
  const set = (key) => (value) => setFilters({ ...filters, [key]: value });
  return (
    <>
      <Card>
        <div className="grid filters">
          <Field
            label="Name, admission no, ID or mobile"
            value={filters.text}
            onChange={(e) => set("text")(e.target.value)}
          />
          <TermPick value={term} onChange={setTerm} />
          <Pick
            label="Class"
            value={filters.student_class}
            onChange={set("student_class")}
            options={meta.classes}
            blank="All"
          />
          <Pick label="Section" value={filters.section} onChange={set("section")} options={meta.sections} blank="All" />
          <Pick
            label="Category"
            value={filters.category}
            onChange={set("category")}
            options={meta.categories}
            blank="All"
          />
          <Pick label="Status" value={filters.status} onChange={set("status")} options={meta.statuses} blank="All" />
        </div>
        {data && <p className="muted">{data.length} students. Click a row to manage that student.</p>}
        <Table
          rows={data}
          rowKey={(s) => s.student_id}
          onRow={(s) => setSelected(s.student_id)}
          selected={(s) => s.student_id === selected}
          columns={[
            ["ID", (s) => s.student_id],
            ["Admission no", (s) => s.admission_no],
            ["Name", (s) => s.name],
            ["Class", (s) => s.student_class && `${s.student_class}-${s.section}`],
            ["Roll", (s) => s.roll_no],
            ["Category", (s) => s.category],
            ["Status", (s) => titleCase(s.status)],
            ["Guardian", (s) => s.guardian_name],
            ["Mobile", (s) => s.guardian_mobile],
          ]}
        />
      </Card>
      {selected && (
        <Manage
          key={selected}
          id={selected}
          onChanged={reload}
          onDeleted={() => {
            setSelected(null);
            reload();
          }}
        />
      )}
    </>
  );
}

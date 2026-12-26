import { useState } from "react";
import { query } from "../api";
import { Card, Check, DataTable, Field, Note, Page, Pick, TermPick, useApp, useCurrentTerm, useLoad } from "../ui";

const KINDS = {
  monthly: ["Monthly", "Receipts in one calendar month - paid only, or with every student's status."],
  financial: ["Financial year (Apr - Mar)", "All collections in a financial year, by payment date."],
  term: ["School term (Jun - May)", "Summary, each student's month-by-month balance, payments."],
  custom: ["Custom", "Any date range, with mode and fee filters."],
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default function Reports() {
  const { meta } = useApp();
  const [thisYear, thisMonth] = meta.today.split("-").map(Number);
  const fyStart = thisMonth >= 4 ? thisYear : thisYear - 1;
  const [term, setTerm] = useCurrentTerm();
  const [o, setOptions] = useState({
    kind: "monthly",
    month: thisMonth,
    year: thisYear,
    include_all: false,
    start_year: fyStart,
    date_from: `${meta.today.slice(0, 8)}01`,
    date_to: meta.today,
    student_class: "",
    section: "",
    category: "",
    methods: [],
    fee_types: [],
  });
  const set = (key) => (value) => setOptions({ ...o, [key]: value });
  const toggle = (key, value) =>
    set(key)(o[key].includes(value) ? o[key].filter((v) => v !== value) : [...o[key], value]);
  const [generated, setGenerated] = useState(null);
  const params = query({ ...o, academic_year_id: term });
  const { data, error } = useLoad(generated && `/reports/preview${generated}`);

  return (
    <Page title="Excel reports" hint={KINDS[o.kind][1]}>
      <Card>
        <div className="grid filters">
          <Pick
            label="Report"
            value={o.kind}
            onChange={set("kind")}
            options={Object.entries(KINDS).map(([k, [name]]) => [k, name])}
          />
          <Pick
            label="Class"
            value={o.student_class}
            onChange={set("student_class")}
            options={meta.classes}
            blank="All"
          />
          <Pick label="Section" value={o.section} onChange={set("section")} options={meta.sections} blank="All" />
          <Pick label="Category" value={o.category} onChange={set("category")} options={meta.categories} blank="All" />
          {o.kind === "monthly" && (
            <>
              <Pick label="Month" value={o.month} onChange={set("month")} options={MONTHS.map((m, i) => [i + 1, m])} />
              <Field
                label="Year"
                type="number"
                min="2000"
                max="2100"
                value={o.year}
                onChange={(e) => set("year")(e.target.value)}
              />
              <Check
                label="Include all students"
                checked={o.include_all}
                onChange={(e) => set("include_all")(e.target.checked)}
              />
            </>
          )}
          {o.kind === "financial" && (
            <Pick
              label="Financial year"
              value={o.start_year}
              onChange={set("start_year")}
              options={Array.from({ length: 8 }, (_, i) => fyStart - i).map((y) => [
                y,
                `FY ${y}-${String((y + 1) % 100).padStart(2, "0")}`,
              ])}
            />
          )}
          {o.kind === "term" && <TermPick value={term} onChange={setTerm} />}
          {o.kind === "custom" && (
            <>
              <Field label="From" type="date" value={o.date_from} onChange={(e) => set("date_from")(e.target.value)} />
              <Field label="To" type="date" value={o.date_to} onChange={(e) => set("date_to")(e.target.value)} />
              <div className="wide row">
                <b>Modes (none = all):</b>
                {meta.methods.map((m) => (
                  <Check key={m} label={m} checked={o.methods.includes(m)} onChange={() => toggle("methods", m)} />
                ))}
              </div>
              <div className="wide row">
                <b>Fees (none = all):</b>
                {Object.entries(meta.fee_types).map(([t, label]) => (
                  <Check
                    key={t}
                    label={label}
                    checked={o.fee_types.includes(t)}
                    onChange={() => toggle("fee_types", t)}
                  />
                ))}
              </div>
            </>
          )}
        </div>
        <div className="row">
          <button className="primary" onClick={() => setGenerated(params)}>
            Generate
          </button>
          {data && generated === params && (
            <a className="button" href={`/api/reports/download${generated}`} download>
              Download {data.title}.xlsx
            </a>
          )}
        </div>
      </Card>
      {error && <Note kind="error">{error}</Note>}
      {generated && !data && !error && <p className="muted">Building the report…</p>}
      {data?.sheets.map((sheet, i) => (
        <details className="card" key={sheet.name} open={i === 0}>
          <summary>
            <b>{sheet.name}</b> ({sheet.rows.length} rows)
          </summary>
          <DataTable data={sheet} />
        </details>
      ))}
    </Page>
  );
}

import { useState } from "react";
import { day, query, rupees } from "../api";
import {
  Card,
  Chart,
  DataTable,
  Field,
  Note,
  Page,
  Pick,
  Stats,
  Tabs,
  TermPick,
  useApp,
  useCurrentTerm,
  useLoad,
} from "../ui";

const column = (data, name) => data.rows.map((row) => row[data.columns.indexOf(name)] || 0);

function Trends({ params }) {
  const { data } = useLoad(`/dashboard/trend${params}`);
  if (!data) return <p className="muted">Loading…</p>;
  const months = column(data, "Month");
  return (
    <>
      <Card title="Collected so far vs expected by the milestones">
        <Chart
          line
          labels={months}
          series={["Collected so far", "Expected by month end"].map((n) => [n, column(data, n)])}
        />
      </Card>
      <Card title="Money collected each month">
        <Chart labels={months} series={[["Collected in month", column(data, "Collected in month")]]} />
      </Card>
    </>
  );
}

function NotPaid({ params }) {
  const { data } = useLoad(`/dashboard/defaulters${params}`);
  return (
    <Card title={data ? `${data.rows.length} students behind schedule` : "Students behind schedule"}>
      {data?.rows.length > 0 && (
        <p>
          <a className="button" href={`/api/dashboard/defaulters.xlsx${params}`} download>
            Download as Excel
          </a>
        </p>
      )}
      <DataTable data={data} empty="Nobody has overdue fees for this selection." />
    </Card>
  );
}

function Breakdowns({ params }) {
  const { data } = useLoad(`/dashboard/breakdowns${params}`);
  if (!data) return <p className="muted">Loading…</p>;
  const { classes, methods, categories } = data;
  return (
    <>
      <Card title="By class">
        {classes.rows.length > 0 && (
          <Chart labels={column(classes, "Class")} series={["Paid", "Overdue"].map((n) => [n, column(classes, n)])} />
        )}
        <DataTable data={classes} empty="No data." />
      </Card>
      <div className="cols">
        <Card title="By payment mode">
          <DataTable data={methods} empty="No data." />
        </Card>
        <Card title="By category">
          <DataTable data={categories} empty="No data." />
        </Card>
      </div>
    </>
  );
}

function Terms() {
  const { data } = useLoad("/dashboard/terms");
  if (!data) return <p className="muted">Loading…</p>;
  return (
    <Card title="Term comparison">
      <Chart labels={column(data, "Term")} series={["Due", "Paid", "Outstanding"].map((n) => [n, column(data, n)])} />
      <DataTable data={data} />
    </Card>
  );
}

function Range({ filters }) {
  const { meta } = useApp();
  const [date_from, setFrom] = useState(new Date(new Date(meta.today) - 30 * 864e5).toISOString().slice(0, 10));
  const [date_to, setTo] = useState(meta.today);
  const { data, error } = useLoad(`/dashboard/range${query({ ...filters, as_of: "", date_from, date_to })}`);
  return (
    <Card>
      <div className="grid filters">
        <Field label="From" type="date" value={date_from} onChange={(e) => setFrom(e.target.value)} />
        <Field label="To" type="date" value={date_to} onChange={(e) => setTo(e.target.value)} />
      </div>
      {error && <Note kind="error">{error}</Note>}
      {data && (
        <>
          <Stats items={[["Collected in range", rupees(data.total_paise)]]} />
          <DataTable data={data.by_fee_type} empty="No collections." />
          <DataTable data={data.payments} empty="No receipts." />
        </>
      )}
    </Card>
  );
}

export default function Summary() {
  const { meta } = useApp();
  const [term, setTerm] = useCurrentTerm();
  const [picked, setPicked] = useState({ student_class: "", section: "", category: "", as_of: "" });
  const year = meta.years.find((y) => y.id === term);
  const set = (key) => (value) => setPicked({ ...picked, [key]: value });
  const filters = { academic_year_id: term, ...picked };
  const params = query(filters);
  const { data: s } = useLoad(`/dashboard/summary${params}`);
  const clamped = [year?.start_date, meta.today, year?.end_date].sort()[1];

  return (
    <Page
      title="Summary"
      hint="Fees are paid in instalments; a student is overdue when behind the term's payment milestones."
    >
      <div className="grid filters">
        <TermPick
          value={term}
          onChange={(v) => {
            setTerm(v);
            setPicked({ ...picked, as_of: "" });
          }}
        />
        <Pick
          label="Class"
          value={picked.student_class}
          onChange={set("student_class")}
          options={meta.classes}
          blank="All"
        />
        <Pick label="Section" value={picked.section} onChange={set("section")} options={meta.sections} blank="All" />
        <Pick
          label="Category"
          value={picked.category}
          onChange={set("category")}
          options={meta.categories}
          blank="All"
        />
        <Field
          label="Status as of"
          type="date"
          min={year?.start_date}
          max={year?.end_date}
          value={picked.as_of || clamped}
          onChange={(e) => set("as_of")(e.target.value)}
        />
      </div>
      {s && (
        <>
          <p className="muted">
            As of {day(s.as_of)}, {s.expected_percent}% of annual fees should be paid.
            {s.next_milestone && ` Next milestone: ${s.next_milestone.percent}% by ${day(s.next_milestone.due_date)}.`}
            {!s.has_milestones && " No milestones set for this term."}
          </p>
          <Stats
            items={[
              ["Students enrolled", s.enrolled],
              ["On track / paid up", s.paid_up, "ok"],
              ["Behind schedule", s.defaulters, s.defaulters ? "bad" : ""],
              ["No fee plan", s.no_fees],
              ["Collected", rupees(s.collected_paise), "ok"],
              [`Expected by now (${s.expected_percent}%)`, rupees(s.expected_by_now_paise)],
              ["Overdue", rupees(s.overdue_paise), s.overdue_paise ? "bad" : ""],
              ["Still to collect this term", rupees(s.remaining_paise)],
            ]}
          />
        </>
      )}
      <Tabs
        tabs={{
          Trends: <Trends params={params} />,
          "Not paid": <NotPaid params={params} />,
          Breakdowns: <Breakdowns params={params} />,
          "Term comparison": <Terms />,
          "Custom date range": <Range filters={filters} />,
        }}
      />
    </Page>
  );
}

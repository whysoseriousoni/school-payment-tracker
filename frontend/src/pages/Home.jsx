import { Link } from "react-router-dom";
import { day, rupees } from "../api";
import { Card, Note, Page, Stats, Table, useApp, useLoad } from "../ui";

export default function Home() {
  const { meta } = useApp();
  const { data, error } = useLoad("/dashboard/home");
  const s = data?.summary;

  return (
    <Page
      title={meta.school.school_name}
      hint={`Fee tracker · ${day(meta.today)}${data?.year ? ` · Term ${data.year.label}` : ""}`}
    >
      {error && <Note kind="error">{error}</Note>}
      {data && !data.year && (
        <Note kind="warning">No current term is set. An administrator can set one in Terms & school.</Note>
      )}
      {s && (
        <>
          <Stats
            items={[
              ["Collected today", rupees(s.collected_today_paise), "ok"],
              ["Collected this month", rupees(s.collected_this_month_paise)],
              ["Overdue now", rupees(s.overdue_paise), s.overdue_paise ? "bad" : ""],
              ["Students behind schedule", `${s.defaulters} of ${s.enrolled}`],
            ]}
          />
          {s.no_fees > 0 && (
            <Note>{s.no_fees} enrolled students have no fee plan - assign them in Fee plans → Assign to students.</Note>
          )}
          {!s.has_milestones && (
            <Note>
              No payment milestones are set for this term, so nobody is overdue until it ends (Fee plans → Payment
              milestones).
            </Note>
          )}
        </>
      )}
      <div className="row" style={{ margin: "0 0 16px" }}>
        <Link className="button primary" to="/billing">
          💵 Collect fees
        </Link>
        <Link className="button" to="/students">
          🧑‍🎓 Add / find students
        </Link>
        <Link className="button" to="/summary">
          📊 Who has not paid
        </Link>
        <Link className="button" to="/reports">
          📑 Excel reports
        </Link>
      </div>
      <Card title="Latest receipts">
        <Table
          rows={data?.recent}
          rowKey={(p) => p.id}
          empty="No receipts yet."
          columns={[
            ["Receipt", (p) => p.receipt_no],
            ["Date", (p) => day(p.paid_on)],
            ["Student", (p) => p.student_name],
            ["Class", (p) => `${p.student_class}-${p.section}`],
            ["Amount", (p) => rupees(p.amount_paise), "num"],
            ["Mode", (p) => p.payment_method],
            ["", (p) => p.is_voided && <span className="tag">VOID</span>],
          ]}
        />
      </Card>
    </Page>
  );
}

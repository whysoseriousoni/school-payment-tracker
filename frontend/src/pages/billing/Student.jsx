import { useState } from "react";
import { day, rupees, titleCase } from "../../api";
import { Card, Note, Pick, Stats, Table, useAction, useApp, useLoad } from "../../ui";
import { Collect } from "./Collect";
import { ManageFees } from "./ManageFees";
import { voidReceipt } from "./voidReceipt";

export function Student({ id, wantedYear, onClose }) {
  const { meta, user } = useApp();
  const profile = useLoad(`/students/${id}`);
  const p = profile.data;
  const current = meta.years.find((y) => y.is_current)?.id;
  const [year, setYear] = useState(wantedYear || current);
  const enrollment = p?.enrollments.find((e) => e.academic_year_id === year) || p?.enrollments[0];
  const billing = useLoad(enrollment ? `/enrollments/${enrollment.enrollment_id}/billing` : null);
  const [last, setLast] = useState(null);
  const [run] = useAction();

  if (profile.error)
    return (
      <Note kind="error">
        {profile.error} <button onClick={onClose}>Back</button>
      </Note>
    );
  if (!p) return <p className="muted">Loading…</p>;
  const guardian = p.guardians.find((g) => g.is_primary) || p.guardians[0];
  const b = billing.data;
  const sum = (key) => b.dues.reduce((total, d) => total + d[key], 0);
  const change = async (action, message) => {
    const ok = await run(action, message);
    if (ok) billing.reload();
    return ok;
  };

  return (
    <>
      <Card>
        <header className="page">
          <div>
            <h2>{p.name}</h2>
            <p className="muted">
              Student ID {p.student_id} · Admission no {p.admission_no} · {p.category || "Category not set"} ·{" "}
              {titleCase(p.status)}
            </p>
            <p className="muted">
              Guardian:{" "}
              {guardian
                ? `${guardian.name} (${titleCase(guardian.relation_type)}) · ${guardian.mobile_number || "-"}`
                : "not added"}
              {" · "}Aadhaar: {p.identifier_last_4 ? `XXXX XXXX ${p.identifier_last_4}` : "-"}
            </p>
          </div>
          <div>
            {enrollment && (
              <Pick
                label="Term"
                value={enrollment.academic_year_id}
                onChange={(v) => {
                  setYear(Number(v));
                  setLast(null);
                }}
                options={p.enrollments.map((e) => [
                  e.academic_year_id,
                  `${e.academic_year_label} - Class ${e.student_class}-${e.section}${e.roll_no ? `, roll ${e.roll_no}` : ""}`,
                ])}
              />
            )}
            <div className="row">
              <button onClick={onClose}>Change student</button>
            </div>
          </div>
        </header>
      </Card>
      {!enrollment && (
        <Note kind="warning">This student is not enrolled in any term. Enrol them from the Students page.</Note>
      )}
      {billing.error && <Note kind="error">{billing.error}</Note>}
      {b && (
        <div key={enrollment.enrollment_id}>
          {last && (
            <Note kind="success">
              Receipt <b>{last.receipt_no}</b> saved for {rupees(last.amount_paise)} ({last.amount_in_words}).{" "}
              <a className="button primary" href={`/api/payments/${last.id}/receipt`} target="_blank" rel="noreferrer">
                Print receipt
              </a>
            </Note>
          )}
          <Stats
            items={[
              ["Fees for term", rupees(sum("amount_due_paise"))],
              ["Paid", rupees(sum("amount_paid_paise")), "ok"],
              ["Balance", rupees(sum("balance_paise"))],
              [`Expected by now (${b.expected_percent}%)`, rupees(b.expected_paise)],
              ["Overdue", rupees(b.overdue_paise), b.overdue_paise ? "bad" : ""],
            ]}
          />
          <p className="muted">
            {b.next_milestone
              ? `Next milestone: ${b.next_milestone.percent}% of annual fees by ${day(b.next_milestone.due_date)}. `
              : !b.has_milestones &&
                "No payment milestones are set for this term, so fees become overdue only at its end. "}
            Instalments this term: {b.receipts} of {b.soft_limit}.
          </p>
          {b.receipts >= b.soft_limit && (
            <Note kind="warning">
              {b.receipts} receipts already issued this term - more than the usual {b.soft_limit} instalments. Another
              is allowed, but check with the office.
            </Note>
          )}
          {!b.dues.some((d) => d.fee_type === "TUITION") && (
            <Note kind="warning">
              No tuition fee is assigned for this term.{" "}
              {user.isAdmin ? "Assign one below." : "Ask an administrator to assign a fee plan."}
            </Note>
          )}
          <Card title="Fees">
            <Table
              rows={b.dues}
              rowKey={(d) => d.fee_due_id}
              empty="No fees yet."
              columns={[
                ["Fee", (d) => d.label],
                ["Amount", (d) => rupees(d.amount_due_paise), "num"],
                ["Paid", (d) => rupees(d.amount_paid_paise), "num"],
                ["Balance", (d) => rupees(d.balance_paise), "num"],
                ["Overdue", (d) => d.overdue_paise > 0 && rupees(d.overdue_paise), "num"],
                ["Status", (d) => d.status],
                ["Note", (d) => d.override_reason],
              ]}
            />
          </Card>
          <Collect
            key={JSON.stringify(b.dues.map((d) => d.balance_paise))}
            profile={p}
            enrollment={enrollment}
            billing={b}
            onSaved={(receipt) => {
              setLast(receipt);
              billing.reload();
            }}
          />
          <ManageFees enrollment={enrollment} dues={b.dues} change={change} />
          <Card title="Receipts for this term">
            <Table
              rows={b.receipt_list}
              rowKey={(r) => r.id}
              empty="No receipts yet."
              columns={[
                ["Receipt", (r) => r.receipt_no],
                ["Date", (r) => day(r.paid_on)],
                ["Amount", (r) => rupees(r.amount_paise), "num"],
                ["Mode", (r) => r.payment_method],
                ["For", (r) => r.allocations.map((a) => a.label).join(", ")],
                ["By", (r) => r.collected_by],
                [
                  "",
                  (r) => (
                    <span className="row">
                      <a className="button" href={`/api/payments/${r.id}/receipt`} target="_blank" rel="noreferrer">
                        Print
                      </a>
                      {r.is_voided ? (
                        <span className="tag">VOID</span>
                      ) : (
                        user.isAdmin && (
                          <button className="danger" onClick={() => voidReceipt(r, change)}>
                            Void
                          </button>
                        )
                      )}
                    </span>
                  ),
                ],
              ]}
            />
          </Card>
        </div>
      )}
    </>
  );
}

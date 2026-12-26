import { useState } from "react";
import { day, rupees, titleCase } from "../../api";
import { Card, Note, Select, Table, Tabs, useAction, useApp, useLoad } from "../../ui";
import { Collect } from "./Collect";
import { Balances } from "./Balances";
import { UpdateFees } from "./UpdateFees";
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
  const change = async (action, message) => {
    const ok = await run(action, message);
    if (ok) billing.reload();
    return ok;
  };

  return (
    <>
      <section className="card student">
        <b>{p.name}</b>
        <span className="muted">
          {p.admission_no} · ID {p.student_id} · {p.category || "No category"} · {titleCase(p.status)}
          {guardian && ` · ${guardian.name} ${guardian.mobile_number || ""}`}
        </span>
        {enrollment && (
          <Select
            aria-label="Term"
            value={enrollment.academic_year_id}
            onChange={(e) => {
              setYear(Number(e.target.value));
              setLast(null);
            }}
            options={p.enrollments.map((e) => [
              e.academic_year_id,
              `${e.academic_year_label} - Class ${e.student_class}-${e.section}${e.roll_no ? `, roll ${e.roll_no}` : ""}`,
            ])}
          />
        )}
        <button onClick={onClose}>Change student</button>
      </section>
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
          <Balances dues={b.dues} />
          {b.receipts >= b.soft_limit && (
            <Note kind="warning">
              {b.receipts} receipts already issued this term - more than the usual {b.soft_limit} instalments. Another
              is allowed, but check with the office.
            </Note>
          )}
          {!b.dues.some((d) => d.fee_type === "TUITION") && (
            <Note kind="warning">
              No tuition fee is assigned for this term.{" "}
              {user.isAdmin ? "Add it under Update fees." : "Ask an administrator to assign it."}
            </Note>
          )}
          <Tabs
            tabs={{
              "Collect fee": (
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
              ),
              "Update fees": <UpdateFees enrollment={enrollment} dues={b.dues} change={change} />,
              [`Receipts (${b.receipt_list.length})`]: (
                <Card>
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
                            <a
                              className="button"
                              href={`/api/payments/${r.id}/receipt`}
                              target="_blank"
                              rel="noreferrer"
                            >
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
              ),
            }}
          />
        </div>
      )}
    </>
  );
}

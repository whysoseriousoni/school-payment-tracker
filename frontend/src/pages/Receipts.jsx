import { useState } from "react";
import { day, query, rupees } from "../api";
import { Card, Field, Page, Table, useAction, useApp, useLoad } from "../ui";
import { voidReceipt } from "./billing/voidReceipt";

export default function Receipts() {
  const { meta, user } = useApp();
  const monthAgo = new Date(new Date(meta.today) - 30 * 864e5).toISOString().slice(0, 10);
  const [receipt_no, setNumber] = useState("");
  const [date_from, setFrom] = useState(monthAgo);
  const [date_to, setTo] = useState(meta.today);
  const [openId, setOpen] = useState(null);
  const { data, reload } = useLoad(`/payments${query({ receipt_no, date_from, date_to })}`);
  const [run] = useAction();
  const active = (data || []).filter((p) => !p.is_voided);
  const chosen = data?.find((p) => p.id === openId);
  const change = async (action, message) => {
    if (await run(action, message)) reload();
  };

  return (
    <Page title="Receipts" hint={`Find any receipt to reprint it${user.isAdmin ? " or void it" : ""}.`}>
      <Card>
        <div className="grid filters">
          <Field
            label="Receipt number"
            placeholder="RCPT/2026-27/00012"
            value={receipt_no}
            onChange={(e) => setNumber(e.target.value)}
          />
          <Field label="From" type="date" value={date_from} onChange={(e) => setFrom(e.target.value)} />
          <Field label="To" type="date" value={date_to} max={meta.today} onChange={(e) => setTo(e.target.value)} />
        </div>
        {data && (
          <p className="muted">
            {data.length} receipts · {rupees(active.reduce((s, p) => s + p.amount_paise, 0))} collected (excluding{" "}
            {data.length - active.length} void)
          </p>
        )}
        <Table
          rows={data}
          rowKey={(p) => p.id}
          onRow={(p) => setOpen(p.id)}
          selected={(p) => p.id === openId}
          empty="No receipts found."
          columns={[
            ["Receipt", (p) => p.receipt_no],
            ["Date", (p) => day(p.paid_on)],
            ["Student", (p) => p.student_name],
            ["Class", (p) => `${p.student_class}-${p.section}`],
            ["Amount", (p) => rupees(p.amount_paise), "num"],
            ["Mode", (p) => p.payment_method],
            ["Reference", (p) => p.payment_notes],
            ["By", (p) => p.collected_by],
            ["Status", (p) => p.is_voided && <span className="tag">VOID: {p.void_reason}</span>],
          ]}
        />
      </Card>
      {chosen && (
        <Card title={`${chosen.receipt_no} · ${day(chosen.paid_on)} · ${chosen.student_name} (${chosen.admission_no})`}>
          <ul>
            {chosen.allocations.map((a) => (
              <li key={a.fee_due_id}>
                {a.label}: {rupees(a.amount_paise)}
              </li>
            ))}
          </ul>
          <p>
            <b>Total {rupees(chosen.amount_paise)}</b> — {chosen.amount_in_words}
          </p>
          {chosen.is_voided && (
            <p className="tag">
              Voided by {chosen.voided_by} on {day(chosen.voided_on)}: {chosen.void_reason}
            </p>
          )}
          <div className="row">
            <a className="button primary" href={`/api/payments/${chosen.id}/receipt`} target="_blank" rel="noreferrer">
              Print
            </a>
            {!chosen.is_voided && user.isAdmin && (
              <button className="danger" onClick={() => voidReceipt(chosen, change)}>
                Void receipt
              </button>
            )}
          </div>
        </Card>
      )}
    </Page>
  );
}

import { useState } from "react";
import { api, day, query, rupees, toPaise } from "../../api";
import { Card, Check, Field, Form, Modal, Note, Select, Table, useAction, useApp } from "../../ui";

export function Collect({ profile, enrollment, billing, onSaved }) {
  const { meta } = useApp();
  const guardian = profile.guardians.find((g) => g.is_primary) || profile.guardians[0];
  const open = billing.dues.filter((d) => d.balance_paise > 0);
  const types = [...new Set(open.map((d) => d.fee_type))];
  const [received, setReceived] = useState("");
  const [applyTo, setApplyTo] = useState([]);
  const [picked, setPicked] = useState({}); // fee_due_id -> typed rupees ("" = full balance)
  const [confirm, setConfirm] = useState(null);
  const [run, busy] = useAction();

  if (!open.length) return <Note kind="success">Nothing is pending for this term.</Note>;

  const lines = open
    .filter((d) => d.fee_due_id in picked)
    .map((d) => ({
      due: d,
      paise: picked[d.fee_due_id] === "" ? d.balance_paise : toPaise(picked[d.fee_due_id]),
    }));
  const total = lines.reduce((sum, line) => sum + line.paise, 0);
  const problems = lines
    .filter((l) => l.paise > l.due.balance_paise || l.paise <= 0)
    .map((l) =>
      l.paise <= 0
        ? `${l.due.label}: enter an amount above zero`
        : `${l.due.label}: only ${rupees(l.due.balance_paise)} is pending`,
    );

  const fill = () => {
    let remaining = toPaise(received);
    const next = {};
    for (const due of open) {
      if (remaining <= 0) break;
      if (applyTo.length && !applyTo.includes(due.fee_type)) continue;
      const portion = Math.min(remaining, due.balance_paise);
      next[due.fee_due_id] = (portion / 100).toFixed(2);
      remaining -= portion;
    }
    setPicked(next);
  };

  const review = (v) =>
    run(async () => {
      const words = (await api.get(`/amount-in-words${query({ paise: total })}`)).words;
      setConfirm({
        words,
        body: {
          ...v,
          request_id: crypto.randomUUID(),
          student_id: profile.student_id,
          enrollment_id: enrollment.enrollment_id,
          allocations: lines.map((l) => ({ fee_due_id: l.due.fee_due_id, amount_paise: l.paise })),
        },
      });
    });

  const save = () =>
    run(async () => {
      const receipt = await api.post("/payments", confirm.body);
      setConfirm(null);
      setPicked({});
      setReceived("");
      onSaved(receipt);
    }, "Receipt saved.");

  return (
    <Card title="Collect payment">
      <div className="grid filters">
        <Field
          label="Amount received (₹)"
          type="number"
          min="0"
          step="0.01"
          value={received}
          onChange={(e) => setReceived(e.target.value)}
        />
        <div className="row">
          {types.map((t) => (
            <Check
              key={t}
              label={meta.fee_types[t]}
              checked={applyTo.includes(t)}
              onChange={() => setApplyTo(applyTo.includes(t) ? applyTo.filter((x) => x !== t) : [...applyTo, t])}
            />
          ))}
        </div>
        <button disabled={toPaise(received) <= 0} onClick={fill} title="Tuition first, then van, then other fees">
          Fill in order
        </button>
      </div>
      <p className="muted">
        Tick a fee to pay its full balance, or type any smaller amount - parents can pay in instalments.
      </p>
      <Table
        rows={open}
        rowKey={(d) => d.fee_due_id}
        columns={[
          [
            "Pay",
            (d) => (
              <input
                type="checkbox"
                aria-label={`Pay ${d.label}`}
                checked={d.fee_due_id in picked}
                onChange={(e) => {
                  const next = { ...picked };
                  if (e.target.checked) next[d.fee_due_id] = "";
                  else delete next[d.fee_due_id];
                  setPicked(next);
                }}
              />
            ),
          ],
          [
            "Fee",
            (d) => (
              <>
                {d.label}
                {d.overdue_paise > 0 && <span className="tag"> overdue {rupees(d.overdue_paise)}</span>}
              </>
            ),
          ],
          ["Pending", (d) => rupees(d.balance_paise), "num"],
          [
            "Pay now (₹)",
            (d) => (
              <input
                type="number"
                min="0"
                step="0.01"
                aria-label={`Amount for ${d.label}`}
                placeholder={d.fee_due_id in picked ? (d.balance_paise / 100).toFixed(2) : "0.00"}
                value={picked[d.fee_due_id] ?? ""}
                onChange={(e) => {
                  const next = { ...picked };
                  if (e.target.value === "") delete next[d.fee_due_id];
                  else next[d.fee_due_id] = e.target.value;
                  setPicked(next);
                }}
              />
            ),
          ],
        ]}
      />
      {problems.map((p) => (
        <Note key={p} kind="error">
          {p}
        </Note>
      ))}
      {toPaise(received) > 0 && total > 0 && total !== toPaise(received) && (
        <Note kind="warning">
          Selected fees total {rupees(total)}, but the amount received is {rupees(toPaise(received))}.
        </Note>
      )}
      <p>
        <b>Total: {rupees(total)}</b>
      </p>
      <Form onSubmit={review}>
        <Field label="Received from" name="billing_name" defaultValue={guardian?.name || ""} required />
        <Field label="Payment date" name="paid_on" type="date" defaultValue={meta.today} max={meta.today} required />
        <Field label="Mode">
          <Select name="payment_method" options={meta.methods} />
        </Field>
        <Field label="Reference (UPI / card transaction no)" name="payment_notes" />
        <Field label="Notes" name="notes" />
        <button className="primary" disabled={!lines.length || problems.length > 0}>
          Review and save receipt
        </button>
      </Form>
      {confirm && (
        <Modal title="Confirm receipt" onClose={() => !busy && setConfirm(null)}>
          <p>
            <b>{profile.name}</b> · {enrollment.academic_year_label} · Class {enrollment.student_class}-
            {enrollment.section}
          </p>
          <ul>
            {lines.map((l) => (
              <li key={l.due.fee_due_id}>
                {l.due.label}: {rupees(l.paise)}
              </li>
            ))}
          </ul>
          <p>
            <b>Total: {rupees(total)}</b>
            <br />
            {confirm.words}
          </p>
          <p>
            Mode: {confirm.body.payment_method} · Date: {day(confirm.body.paid_on)} · From: {confirm.body.billing_name}
          </p>
          <div className="row">
            <button className="primary" disabled={busy} onClick={save}>
              Confirm and save receipt
            </button>
            <button disabled={busy} onClick={() => setConfirm(null)}>
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </Card>
  );
}

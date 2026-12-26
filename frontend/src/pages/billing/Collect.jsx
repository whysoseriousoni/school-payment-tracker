import { useState } from "react";
import { api, day, query, rupees, toPaise } from "../../api";
import { PhotoButtons } from "../../Scanner";
import { Card, Field, Form, Modal, Note, Pick, Select, useAction, useApp } from "../../ui";

const KINDS = [
  ["TUITION", "Collect Tuition Fee"],
  ["VAN", "Collect Van Fee"],
  ["OTHER", "Collect Other Fee"],
];
const kindOf = (due) => (due.fee_type === "TUITION" || due.fee_type === "VAN" ? due.fee_type : "OTHER");

/** One fee being paid now: which fee, what is pending, how much is received. */
function Line({ line, due, choices, onChange, onRemove }) {
  const paise = toPaise(line.amount);
  return (
    <div className="fee-line">
      {choices.length > 1 ? (
        <Pick
          label="Fee"
          value={line.id}
          onChange={(v) => onChange({ id: Number(v) })}
          options={choices.map((d) => [d.fee_due_id, d.label])}
        />
      ) : (
        <b>{due.label}</b>
      )}
      <span>
        Pending <b>{rupees(due.balance_paise)}</b>
      </span>
      <Field
        label="Amount (₹)"
        type="number"
        min="0.01"
        step="0.01"
        autoFocus
        value={line.amount}
        onChange={(e) => onChange({ amount: e.target.value })}
      />
      <button type="button" onClick={() => onChange({ amount: (due.balance_paise / 100).toFixed(2) })}>
        Full
      </button>
      <button type="button" className="danger" onClick={onRemove}>
        Remove
      </button>
      {paise > due.balance_paise && <span className="bad">Only {rupees(due.balance_paise)} is pending</span>}
    </div>
  );
}

/** Payment mode and, for UPI / card, the transaction number (typed or read from a photo). */
function PaymentMode() {
  const { meta } = useApp();
  const [method, setMethod] = useState(meta.methods[0]);
  const [reference, setReference] = useState("");
  const [found, setFound] = useState(null);
  const [run, busy] = useAction();

  const read = (file) => {
    setFound(null);
    run(async () => {
      const body = new FormData();
      body.append("file", file);
      const { fields, warnings } = await api.post("/ocr/receipt", body);
      if (fields.reference) setReference(fields.reference);
      setFound({ ...fields, warnings });
    });
  };

  return (
    <>
      <Field label="Mode">
        <Select
          name="payment_method"
          options={meta.methods}
          value={method}
          onChange={(e) => setMethod(e.target.value)}
        />
      </Field>
      {method !== "CASH" && (
        <>
          <Field
            label="Reference (UPI / card transaction no)"
            name="payment_notes"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
          <PhotoButtons label="Read it from the receipt" busy={busy} onPhoto={read} />
          {found && (found.reference || found.warnings.length > 0) && (
            <div className="wide">
              <Note kind={found.warnings.length ? "warning" : "success"}>
                {found.reference && `Read ${found.reference}. Check it against the receipt.`}
                {found.amount_paise > 0 && ` Amount on the receipt: ${rupees(found.amount_paise)}.`}
                {found.warnings.map((warning) => (
                  <div key={warning}>{warning}</div>
                ))}
              </Note>
            </div>
          )}
        </>
      )}
    </>
  );
}

export function Collect({ profile, enrollment, billing, onSaved }) {
  const { meta } = useApp();
  const guardian = profile.guardians.find((g) => g.is_primary) || profile.guardians[0];
  const open = billing.dues.filter((d) => d.balance_paise > 0);
  const [lines, setLines] = useState([]); // { key, id: fee_due_id, amount: typed rupees }
  const [confirm, setConfirm] = useState(null);
  const [run, busy] = useAction();

  const dueOf = (id) => open.find((d) => d.fee_due_id === id);
  const unused = (kind) => open.filter((d) => kindOf(d) === kind && !lines.some((l) => l.id === d.fee_due_id));
  const total = lines.reduce((sum, l) => sum + toPaise(l.amount), 0);
  const valid =
    lines.length > 0 && lines.every((l) => toPaise(l.amount) > 0 && toPaise(l.amount) <= dueOf(l.id).balance_paise);

  const review = (v) =>
    run(async () => {
      const { words } = await api.get(`/amount-in-words${query({ paise: total })}`);
      setConfirm({
        words,
        body: {
          ...v,
          request_id: crypto.randomUUID(),
          student_id: profile.student_id,
          enrollment_id: enrollment.enrollment_id,
          allocations: lines.map((l) => ({ fee_due_id: l.id, amount_paise: toPaise(l.amount) })),
        },
      });
    });

  const save = () =>
    run(async () => {
      const receipt = await api.post("/payments", confirm.body);
      setConfirm(null);
      setLines([]);
      onSaved(receipt);
    }, "Receipt saved.");

  return (
    <Card title="Collect payment">
      <div className="row">
        {KINDS.map(([kind, text]) => (
          <button
            key={kind}
            className="add"
            disabled={!unused(kind).length}
            title={unused(kind).length ? "" : "Nothing pending, or already added"}
            onClick={() =>
              setLines([...lines, { key: crypto.randomUUID(), id: unused(kind)[0].fee_due_id, amount: "" }])
            }
          >
            + {text}
          </button>
        ))}
      </div>
      {!open.length && <p className="muted">Nothing is pending for this term.</p>}
      {lines.map((line, index) => (
        <Line
          key={line.key}
          line={line}
          due={dueOf(line.id)}
          choices={[dueOf(line.id), ...unused(kindOf(dueOf(line.id)))]}
          onChange={(change) => setLines(lines.map((l, i) => (i === index ? { ...l, ...change } : l)))}
          onRemove={() => setLines(lines.filter((_, i) => i !== index))}
        />
      ))}
      {lines.length > 0 && (
        <Form onSubmit={review}>
          <Field label="Received from" name="billing_name" defaultValue={guardian?.name || ""} required />
          <Field label="Date" name="paid_on" type="date" defaultValue={meta.today} max={meta.today} required />
          <PaymentMode />
          <Field label="Notes" name="notes" />
          <button className="primary" disabled={!valid}>
            Save receipt · {rupees(total)}
          </button>
        </Form>
      )}
      {confirm && (
        <Modal title="Confirm receipt" onClose={() => !busy && setConfirm(null)}>
          <p>
            <b>{profile.name}</b> · {enrollment.academic_year_label} · Class {enrollment.student_class}-
            {enrollment.section}
          </p>
          <ul>
            {confirm.body.allocations.map((a) => (
              <li key={a.fee_due_id}>
                {dueOf(a.fee_due_id).label}: {rupees(a.amount_paise)}
              </li>
            ))}
          </ul>
          <p>
            <b>Total: {rupees(total)}</b>
            <br />
            {confirm.words}
          </p>
          <p>
            {confirm.body.payment_method} {confirm.body.payment_notes} · {day(confirm.body.paid_on)} ·{" "}
            {confirm.body.billing_name}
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

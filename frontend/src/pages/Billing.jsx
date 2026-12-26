import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, day, query, rupees, titleCase, toPaise } from "../api";
import { Card, Check, Field, Form, Modal, Note, Page, Pick, Select, Stats, Table, TermPick, useAction, useApp, useCurrentTerm, useLoad } from "../ui";

function Search({ onPick }) {
  const { meta } = useApp();
  const [term, setTerm] = useCurrentTerm();
  const [text, setText] = useState("");
  const [student_class, setClass] = useState("");
  const [section, setSection] = useState("");
  const [run] = useAction();
  const active = text.trim() || student_class;
  const { data } = useLoad(active ? `/students${query({ text, academic_year_id: term, student_class, section })}` : null);

  // Enter also finds a student who is not enrolled in the chosen term, by ID or admission number.
  const lookup = (event) => {
    event.preventDefault();
    if (data?.length === 1) return onPick(data[0].student_id, term);
    if (!data?.length && text.trim()) run(async () => onPick((await api.get(`/students/lookup${query({ value: text })}`)).student_id));
  };

  return (
    <Card title="Find student">
      <form className="grid filters" onSubmit={lookup}>
        <Field label="Name, ID, admission no or mobile" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        <TermPick value={term} onChange={setTerm} />
        <Pick label="Class" value={student_class} onChange={setClass} options={meta.classes} blank="All" />
        <Pick label="Section" value={section} onChange={setSection} options={meta.sections} blank="All" />
      </form>
      {!active ? <p className="muted">Type part of a name, or choose a class.</p> : (
        <Table rows={data} rowKey={(s) => s.student_id} onRow={(s) => onPick(s.student_id, term)}
          empty="No matching students. Press Enter to search every term by ID or admission number." columns={[
            ["ID", (s) => s.student_id], ["Admission no", (s) => s.admission_no], ["Name", (s) => s.name],
            ["Class", (s) => `${s.student_class}-${s.section}`], ["Roll", (s) => s.roll_no],
            ["Guardian", (s) => s.guardian_name], ["Mobile", (s) => s.guardian_mobile], ["Status", (s) => titleCase(s.status)],
          ]} />
      )}
    </Card>
  );
}

function Collect({ profile, enrollment, billing, onSaved }) {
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

  const lines = open.filter((d) => d.fee_due_id in picked).map((d) => ({
    due: d, paise: picked[d.fee_due_id] === "" ? d.balance_paise : toPaise(picked[d.fee_due_id]),
  }));
  const total = lines.reduce((sum, line) => sum + line.paise, 0);
  const problems = lines.filter((l) => l.paise > l.due.balance_paise || l.paise <= 0)
    .map((l) => l.paise <= 0 ? `${l.due.label}: enter an amount above zero` : `${l.due.label}: only ${rupees(l.due.balance_paise)} is pending`);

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

  const review = (v) => run(async () => {
    const words = (await api.get(`/amount-in-words${query({ paise: total })}`)).words;
    setConfirm({
      words,
      body: {
        ...v, request_id: crypto.randomUUID(), student_id: profile.student_id, enrollment_id: enrollment.enrollment_id,
        allocations: lines.map((l) => ({ fee_due_id: l.due.fee_due_id, amount_paise: l.paise })),
      },
    });
  });

  const save = () => run(async () => {
    const receipt = await api.post("/payments", confirm.body);
    setConfirm(null);
    setPicked({});
    setReceived("");
    onSaved(receipt);
  }, "Receipt saved.");

  return (
    <Card title="Collect payment">
      <div className="grid filters">
        <Field label="Amount received (₹)" type="number" min="0" step="0.01" value={received} onChange={(e) => setReceived(e.target.value)} />
        <div className="row">
          {types.map((t) => (
            <Check key={t} label={meta.fee_types[t]} checked={applyTo.includes(t)}
              onChange={() => setApplyTo(applyTo.includes(t) ? applyTo.filter((x) => x !== t) : [...applyTo, t])} />
          ))}
        </div>
        <button disabled={toPaise(received) <= 0} onClick={fill} title="Tuition first, then van, then other fees">Fill in order</button>
      </div>
      <p className="muted">Tick a fee to pay its full balance, or type any smaller amount - parents can pay in instalments.</p>
      <Table rows={open} rowKey={(d) => d.fee_due_id} columns={[
        ["Pay", (d) => <input type="checkbox" aria-label={`Pay ${d.label}`} checked={d.fee_due_id in picked} onChange={(e) => {
          const next = { ...picked };
          if (e.target.checked) next[d.fee_due_id] = ""; else delete next[d.fee_due_id];
          setPicked(next);
        }} />],
        ["Fee", (d) => <>{d.label}{d.overdue_paise > 0 && <span className="tag"> overdue {rupees(d.overdue_paise)}</span>}</>],
        ["Pending", (d) => rupees(d.balance_paise), "num"],
        ["Pay now (₹)", (d) => <input type="number" min="0" step="0.01" aria-label={`Amount for ${d.label}`}
          placeholder={d.fee_due_id in picked ? (d.balance_paise / 100).toFixed(2) : "0.00"} value={picked[d.fee_due_id] ?? ""}
          onChange={(e) => {
            const next = { ...picked };
            if (e.target.value === "") delete next[d.fee_due_id]; else next[d.fee_due_id] = e.target.value;
            setPicked(next);
          }} />],
      ]} />
      {problems.map((p) => <Note key={p} kind="error">{p}</Note>)}
      {toPaise(received) > 0 && total > 0 && total !== toPaise(received) &&
        <Note kind="warning">Selected fees total {rupees(total)}, but the amount received is {rupees(toPaise(received))}.</Note>}
      <p><b>Total: {rupees(total)}</b></p>
      <Form onSubmit={review}>
        <Field label="Received from" name="billing_name" defaultValue={guardian?.name || ""} required />
        <Field label="Payment date" name="paid_on" type="date" defaultValue={meta.today} max={meta.today} required />
        <Field label="Mode"><Select name="payment_method" options={meta.methods} /></Field>
        <Field label="Reference (UPI / card transaction no)" name="payment_notes" />
        <Field label="Notes" name="notes" />
        <button className="primary" disabled={!lines.length || problems.length > 0}>Review and save receipt</button>
      </Form>
      {confirm && (
        <Modal title="Confirm receipt" onClose={() => !busy && setConfirm(null)}>
          <p><b>{profile.name}</b> · {enrollment.academic_year_label} · Class {enrollment.student_class}-{enrollment.section}</p>
          <ul>{lines.map((l) => <li key={l.due.fee_due_id}>{l.due.label}: {rupees(l.paise)}</li>)}</ul>
          <p><b>Total: {rupees(total)}</b><br />{confirm.words}</p>
          <p>Mode: {confirm.body.payment_method} · Date: {day(confirm.body.paid_on)} · From: {confirm.body.billing_name}</p>
          <div className="row">
            <button className="primary" disabled={busy} onClick={save}>Confirm and save receipt</button>
            <button disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </Card>
  );
}

/** Annual fee: pick a plan or type a custom amount with a reason. */
function AssignAnnual({ feeType, enrollment, dues, change }) {
  const { meta } = useApp();
  const current = dues.find((d) => d.fee_type === feeType);
  const [mode, setMode] = useState("plan");
  const { data } = useLoad(`/fees/plans${query({ academic_year_id: enrollment.academic_year_id, fee_type: feeType, active_only: true })}`);
  const plans = (data || []).filter((p) => feeType !== "TUITION" || p.student_class === enrollment.student_class);
  const name = meta.fee_types[feeType].toLowerCase();
  return (
    <>
      {current && <p className="muted">Current: {current.label} - {rupees(current.amount_due_paise)} (paid {rupees(current.amount_paid_paise)})</p>}
      <Form onSubmit={(v) => change(() => api.post("/fees/assign", {
        enrollment_id: enrollment.enrollment_id, fee_type: feeType,
        ...(mode === "plan" ? { fee_plan_id: Number(v.fee_plan_id) } : { custom_amount_paise: toPaise(v.amount), reason: v.reason }),
      }), `${meta.fee_types[feeType]} updated.`)}>
        <Pick label="Set" value={mode} onChange={setMode} options={[["plan", "Fee plan"], ["custom", "Custom amount"]]} />
        {mode === "plan" ? (
          <Field label="Plan">
            <Select name="fee_plan_id" required blank={plans.length ? "Select…" : "No active plan fits"}
              options={plans.map((p) => [p.id, `${p.code} - ${rupees(p.annual_amount_paise)}${p.description ? ` (${p.description})` : ""}`])} />
          </Field>
        ) : (
          <>
            <Field label="Annual amount (₹)" name="amount" type="number" min="0" step="0.01" required
              defaultValue={current ? current.amount_due_paise / 100 : ""} />
            <Field label="Reason (required)" name="reason" required />
          </>
        )}
        <button>Save {name}</button>
      </Form>
    </>
  );
}

function ManageFees({ enrollment, dues, change }) {
  const { meta, user } = useApp();
  const id = enrollment.enrollment_id;
  const removable = dues.filter((d) => !d.is_annual && d.amount_paid_paise === 0);
  return (
    <details className="card">
      <summary><b>{user.isAdmin ? "Fee plan, van & other fees" : "Van & other fees"}</b></summary>
      <div className="cols">
        <div>
          <h2>Van fee (annual)</h2>
          <AssignAnnual feeType="VAN" enrollment={enrollment} dues={dues} change={change} />
          {dues.some((d) => d.fee_type === "VAN") &&
            <p><button className="danger" onClick={() => window.confirm("Stop the van fee?") && change(() => api.post(`/enrollments/${id}/remove-van`), "Van stopped.")}>Stop van</button></p>}
        </div>
        <div>
          {user.isAdmin && <><h2>Tuition fee</h2><AssignAnnual feeType="TUITION" enrollment={enrollment} dues={dues} change={change} /></>}
          <h2>Add a one-off fee</h2>
          <Form reset onSubmit={(v) => change(() => api.post("/dues", {
            enrollment_id: id, fee_type: v.fee_type, description: v.description, amount_paise: toPaise(v.amount),
          }), "Fee added.")}>
            <Field label="Fee"><Select name="fee_type" options={meta.one_off_fee_types.map((t) => [t, meta.fee_types[t]])} /></Field>
            <Field label="Description (required for Custom)" name="description" />
            <Field label="Amount (₹)" name="amount" type="number" min="0.01" step="0.01" required />
            <button>Add fee</button>
          </Form>
          {removable.map((d) => (
            <p key={d.fee_due_id}>{d.label} - {rupees(d.amount_due_paise)}{" "}
              <button className="danger" onClick={() => change(() => api.del(`/enrollments/${id}/dues/${d.fee_due_id}`), `Removed ${d.label}.`)}>Remove</button></p>
          ))}
        </div>
      </div>
    </details>
  );
}

export function voidReceipt(receipt, change) {
  const reason = window.prompt(`Reason for voiding ${receipt.receipt_no}:`);
  if (reason !== null)
    change(() => api.post(`/payments/${receipt.id}/void`, { reason }), `Receipt ${receipt.receipt_no} voided; its fees are pending again.`);
}

function Student({ id, wantedYear, onClose }) {
  const { meta, user } = useApp();
  const profile = useLoad(`/students/${id}`);
  const p = profile.data;
  const current = meta.years.find((y) => y.is_current)?.id;
  const [year, setYear] = useState(wantedYear || current);
  const enrollment = p?.enrollments.find((e) => e.academic_year_id === year) || p?.enrollments[0];
  const billing = useLoad(enrollment ? `/enrollments/${enrollment.enrollment_id}/billing` : null);
  const [last, setLast] = useState(null);
  const [run] = useAction();

  if (profile.error) return <Note kind="error">{profile.error} <button onClick={onClose}>Back</button></Note>;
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
            <p className="muted">Student ID {p.student_id} · Admission no {p.admission_no} · {p.category || "Category not set"} · {titleCase(p.status)}</p>
            <p className="muted">Guardian: {guardian ? `${guardian.name} (${titleCase(guardian.relation_type)}) · ${guardian.mobile_number || "-"}` : "not added"}
              {" · "}Aadhaar: {p.identifier_last_4 ? `XXXX XXXX ${p.identifier_last_4}` : "-"}</p>
          </div>
          <div>
            {enrollment && <Pick label="Term" value={enrollment.academic_year_id} onChange={(v) => { setYear(Number(v)); setLast(null); }}
              options={p.enrollments.map((e) => [e.academic_year_id, `${e.academic_year_label} - Class ${e.student_class}-${e.section}${e.roll_no ? `, roll ${e.roll_no}` : ""}`])} />}
            <div className="row"><button onClick={onClose}>Change student</button></div>
          </div>
        </header>
      </Card>
      {!enrollment && <Note kind="warning">This student is not enrolled in any term. Enrol them from the Students page.</Note>}
      {billing.error && <Note kind="error">{billing.error}</Note>}
      {b && (
        <div key={enrollment.enrollment_id}>
          {last && (
            <Note kind="success">Receipt <b>{last.receipt_no}</b> saved for {rupees(last.amount_paise)} ({last.amount_in_words}).{" "}
              <a className="button primary" href={`/api/payments/${last.id}/receipt`} target="_blank" rel="noreferrer">Print receipt</a></Note>
          )}
          <Stats items={[["Fees for term", rupees(sum("amount_due_paise"))], ["Paid", rupees(sum("amount_paid_paise")), "ok"],
            ["Balance", rupees(sum("balance_paise"))], [`Expected by now (${b.expected_percent}%)`, rupees(b.expected_paise)],
            ["Overdue", rupees(b.overdue_paise), b.overdue_paise ? "bad" : ""]]} />
          <p className="muted">
            {b.next_milestone ? `Next milestone: ${b.next_milestone.percent}% of annual fees by ${day(b.next_milestone.due_date)}. `
              : !b.has_milestones && "No payment milestones are set for this term, so fees become overdue only at its end. "}
            Instalments this term: {b.receipts} of {b.soft_limit}.
          </p>
          {b.receipts >= b.soft_limit && <Note kind="warning">{b.receipts} receipts already issued this term - more than the usual {b.soft_limit} instalments. Another is allowed, but check with the office.</Note>}
          {!b.dues.some((d) => d.fee_type === "TUITION") &&
            <Note kind="warning">No tuition fee is assigned for this term. {user.isAdmin ? "Assign one below." : "Ask an administrator to assign a fee plan."}</Note>}
          <Card title="Fees">
            <Table rows={b.dues} rowKey={(d) => d.fee_due_id} empty="No fees yet." columns={[
              ["Fee", (d) => d.label], ["Amount", (d) => rupees(d.amount_due_paise), "num"], ["Paid", (d) => rupees(d.amount_paid_paise), "num"],
              ["Balance", (d) => rupees(d.balance_paise), "num"], ["Overdue", (d) => d.overdue_paise > 0 && rupees(d.overdue_paise), "num"],
              ["Status", (d) => d.status], ["Note", (d) => d.override_reason],
            ]} />
          </Card>
          <Collect key={JSON.stringify(b.dues.map((d) => d.balance_paise))} profile={p} enrollment={enrollment} billing={b}
            onSaved={(receipt) => { setLast(receipt); billing.reload(); }} />
          <ManageFees enrollment={enrollment} dues={b.dues} change={change} />
          <Card title="Receipts for this term">
            <Table rows={b.receipt_list} rowKey={(r) => r.id} empty="No receipts yet." columns={[
              ["Receipt", (r) => r.receipt_no], ["Date", (r) => day(r.paid_on)], ["Amount", (r) => rupees(r.amount_paise), "num"],
              ["Mode", (r) => r.payment_method], ["For", (r) => r.allocations.map((a) => a.label).join(", ")], ["By", (r) => r.collected_by],
              ["", (r) => (
                <span className="row">
                  <a className="button" href={`/api/payments/${r.id}/receipt`} target="_blank" rel="noreferrer">Print</a>
                  {r.is_voided ? <span className="tag">VOID</span> : user.isAdmin && <button className="danger" onClick={() => voidReceipt(r, change)}>Void</button>}
                </span>
              )],
            ]} />
          </Card>
        </div>
      )}
    </>
  );
}

export default function Billing() {
  const [params, setParams] = useSearchParams();
  const student = Number(params.get("student"));
  return (
    <Page title="Collect fees" hint="Find a student, enter what is being paid now, then issue the receipt.">
      {student
        ? <Student key={student} id={student} wantedYear={Number(params.get("year"))} onClose={() => setParams({})} />
        : <Search onPick={(id, year) => setParams({ student: id, ...(year ? { year } : {}) })} />}
    </Page>
  );
}

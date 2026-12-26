import { useState } from "react";
import { Link } from "react-router-dom";
import { api, day, query, rupees, titleCase } from "../api";
import { Card, Field, Form, Note, Page, Pick, Select, Table, Tabs, TermPick, useAction, useApp, useCurrentTerm, useLoad } from "../ui";
import { GuardianFields, guardianBody } from "./Guardians";

const number = (value) => Number(value) || null;
const identifierBody = ({ full_number, last_4_digits }) => ({ full_number, last_4_digits });

/** New guardian / existing guardian / skip. Fields are read from the surrounding form. */
function GuardianChooser({ mode, setMode, allowSkip }) {
  const { meta } = useApp();
  const { data: existing } = useLoad(mode === "existing" ? "/guardians" : null);
  const modes = [["new", "New guardian"], ["existing", "Existing guardian"], ...(allowSkip ? [["skip", "Skip for now"]] : [])];
  return (
    <>
      <div className="wide row">
        {modes.map(([value, label]) => (
          <label key={value} className="check"><input type="radio" checked={mode === value} onChange={() => setMode(value)} /> {label}</label>
        ))}
      </div>
      {mode !== "skip" && <Field label="Relation"><Select name="relation_type" options={meta.relations.map((r) => [r, titleCase(r)])} /></Field>}
      {mode === "new" && <GuardianFields />}
      {mode === "existing" && (
        <Field label="Choose guardian">
          <Select name="guardian_id" required blank="Select…" options={(existing || []).map((g) =>
            [g.id, `${g.name} (${g.mobile_number || "no mobile"})${g.students.length ? ` - ${g.students.join(", ")}` : ""}`])} />
        </Field>
      )}
    </>
  );
}

const guardianLink = (mode, values) => mode === "existing"
  ? { guardian_id: Number(values.guardian_id), relation_type: values.relation_type }
  : { new_guardian: guardianBody(values), relation_type: values.relation_type };

function AadhaarFields() {
  return (
    <>
      <Field label="Aadhaar number (12 digits, stored encrypted)" name="full_number" inputMode="numeric" autoComplete="off" />
      <Field label="…or only the last 4 digits" name="last_4_digits" maxLength="4" inputMode="numeric" />
    </>
  );
}

function AddStudent({ onAdded }) {
  const { meta, toast } = useApp();
  const [run] = useAction();
  const [term, setTerm] = useCurrentTerm();
  const [mode, setMode] = useState("new");
  const { data: plans } = useLoad(term ? `/fees/plans${query({ academic_year_id: term, active_only: true })}` : null);
  const planOptions = (type) => (plans || []).filter((p) => p.fee_type === type)
    .map((p) => [p.id, `${p.code}${p.student_class ? ` (Class ${p.student_class}${p.category ? `, ${p.category}` : ""})` : ""} - ${rupees(p.annual_amount_paise)}`]);

  const submit = (v) => run(async () => {
    const { student, has_tuition } = await api.post("/students", {
      name: v.name, date_of_birth: v.date_of_birth || null, category: v.category, date_of_join: v.date_of_join,
      class_joined: v.student_class, admission_no: v.admission_no, notes: v.notes,
      enrollment: { academic_year_id: term, student_class: v.student_class, section: v.section, roll_no: number(v.roll_no) },
      tuition_plan_id: number(v.tuition_plan_id), van_plan_id: number(v.van_plan_id),
      identifier: v.full_number || v.last_4_digits ? identifierBody(v) : null,
      guardians: mode === "skip" ? [] : [{ ...guardianLink(mode, v), is_primary: true }],
    });
    toast(`Added ${student.name} (admission no ${student.admission_no}).`);
    if (!has_tuition) toast("No default tuition plan matches this class and category - assign one in Fee plans or on Collect fees.", "warning");
    onAdded();
  });

  return (
    <Card>
      <div className="grid filters"><TermPick value={term} onChange={setTerm} /></div>
      <Form onSubmit={submit} reset>
        <h2 className="wide">Student</h2>
        <Field label="Full name *" name="name" required />
        <Field label="Date of birth" name="date_of_birth" type="date" max={meta.today} />
        <Field label="Category *"><Select name="category" options={meta.categories} blank="Select…" required /></Field>
        <Field label="Date of joining *" name="date_of_join" type="date" defaultValue={meta.today} max={meta.today} required />
        <Field label="Admission number" name="admission_no" placeholder="Leave blank to auto-number" />
        <Field label="Notes" name="notes" />
        <h2 className="wide">Class and fees</h2>
        <Field label="Class *"><Select name="student_class" options={meta.classes} blank="Select…" required /></Field>
        <Field label="Section *"><Select name="section" options={meta.sections} /></Field>
        <Field label="Roll no (optional)" name="roll_no" type="number" min="1" />
        <Field label="Tuition fee plan"><Select name="tuition_plan_id" blank="Default for class and category" options={planOptions("TUITION")} /></Field>
        <Field label="Van"><Select name="van_plan_id" blank="No van" options={planOptions("VAN")} /></Field>
        <h2 className="wide">Aadhaar</h2>
        <AadhaarFields />
        <h2 className="wide">Guardian</h2>
        <GuardianChooser mode={mode} setMode={setMode} allowSkip />
        <button className="primary">Add student</button>
      </Form>
    </Card>
  );
}

function ClassAndRoll({ profile, change }) {
  const { meta, user } = useApp();
  const [term, setTerm] = useCurrentTerm();
  const enrollment = profile.enrollments.find((e) => e.academic_year_id === term);
  const label = meta.years.find((y) => y.id === term)?.label;
  return (
    <>
      <Table rows={profile.enrollments} columns={[
        ["Term", (e) => e.academic_year_label], ["Class", (e) => `${e.student_class}-${e.section}`],
        ["Roll", (e) => e.roll_no], ["Outcome", (e) => e.outcome || "In progress"],
      ]} />
      <div className="grid filters"><TermPick label="Term to manage" value={term} onChange={setTerm} /></div>
      {enrollment ? (
        <div key={enrollment.enrollment_id}>
          <Form onSubmit={(v) => change(() => api.put(`/enrollments/${enrollment.enrollment_id}`,
            { section: v.section, roll_no: number(v.roll_no) }), "Section and roll number saved.")}>
            <Field label="Section"><Select name="section" options={meta.sections} defaultValue={enrollment.section} /></Field>
            <Field label="Roll no (blank = none)" name="roll_no" type="number" min="1" defaultValue={enrollment.roll_no || ""} />
            <button>Save section / roll</button>
          </Form>
          {user.isAdmin && (
            <Form onSubmit={(v) => change(() => api.post(`/enrollments/${enrollment.enrollment_id}/class`, v),
              `Class changed to ${v.student_class}; tuition fees regenerated.`)}>
              <Field label="Correct a wrongly entered class (before any tuition is paid)">
                <Select name="student_class" options={meta.classes} defaultValue={enrollment.student_class} />
              </Field>
              <button>Change class</button>
            </Form>
          )}
        </div>
      ) : (
        <Form key={term} onSubmit={(v) => change(() => api.post(`/students/${profile.student_id}/enrollments`,
          { academic_year_id: term, student_class: v.student_class, section: v.section, roll_no: number(v.roll_no) }),
          `Enrolled in ${label}.`)}>
          <Note>Not enrolled in {label}.</Note>
          <Field label="Class"><Select name="student_class" options={meta.classes} blank="Select…" required /></Field>
          <Field label="Section"><Select name="section" options={meta.sections} /></Field>
          <Field label="Roll no (optional)" name="roll_no" type="number" min="1" />
          <button className="primary">Enrol in {label}</button>
        </Form>
      )}
    </>
  );
}

function Manage({ id, onChanged, onDeleted }) {
  const { meta, user, toast } = useApp();
  const [run] = useAction();
  const [mode, setMode] = useState("new");
  const [aadhaar, setAadhaar] = useState(null);
  const { data: p, reload } = useLoad(`/students/${id}`);
  if (!p) return null;

  const change = async (action, message) => {
    const ok = await run(action, message);
    if (ok) { reload(); onChanged(); }
    return ok;
  };
  const url = `/students/${p.student_id}`;

  const details = (
    <Form onSubmit={(v) => change(() => api.put(url, { ...v, date_of_birth: v.date_of_birth || null }), "Details saved.")}>
      <Field label="Full name" name="name" defaultValue={p.name} required />
      <Field label="Admission number" name="admission_no" defaultValue={p.admission_no} required />
      <Field label="Category"><Select name="category" options={meta.categories} defaultValue={p.category || ""} blank="Select…" required /></Field>
      <Field label="Date of birth" name="date_of_birth" type="date" max={meta.today} defaultValue={p.date_of_birth || ""} />
      <Field label="Date of joining" name="date_of_join" type="date" max={meta.today} defaultValue={p.date_of_join || ""} required />
      <Field label="Class joined"><Select name="class_joined" options={meta.classes} defaultValue={p.class_joined || ""} blank="Select…" required /></Field>
      <Field label="Notes" name="notes" defaultValue={p.notes || ""} wide />
      <button className="primary">Save details</button>
    </Form>
  );

  const identity = (
    <>
      <p>Stored: <b>{p.identifier_last_4 ? `XXXX XXXX ${p.identifier_last_4}` : "-"}</b>{" "}
        {p.has_full_identifier ? "(full number encrypted)" : "(last 4 digits only)"}</p>
      {user.isAdmin && p.has_full_identifier && (aadhaar
        ? <Note kind="warning"><b>{aadhaar.replace(/(\d{4})(?=\d)/g, "$1 ")}</b> — this view is logged.</Note>
        : <p><button onClick={() => run(async () => setAadhaar((await api.post(`${url}/identifier/reveal`)).number))}>Show full number</button></p>)}
      <Form reset onSubmit={(v) => change(async () => { await api.put(`${url}/identifier`, identifierBody(v)); setAadhaar(null); }, "Aadhaar saved.")}>
        <AadhaarFields />
        <button className="primary">Save Aadhaar</button>
      </Form>
    </>
  );

  const guardians = (
    <>
      <Table rows={p.guardians} rowKey={(g) => g.link_id} empty="No guardians linked yet." columns={[
        ["Name", (g) => <><b>{g.name}</b> ({titleCase(g.relation_type)}){g.is_primary && " · primary"}</>],
        ["Mobile", (g) => g.mobile_number || "-"],
        ["", (g) => (
          <span className="row">
            {!g.is_primary && <button onClick={() => change(() => api.post(`/guardian-links/${g.link_id}/primary`), "Primary contact changed.")}>Make primary</button>}
            <button className="danger" onClick={() => change(() => api.del(`/guardian-links/${g.link_id}`), "Unlinked.")}>Unlink</button>
          </span>
        )],
      ]} />
      <h2 style={{ marginTop: 16 }}>Link a guardian</h2>
      <Form reset onSubmit={(v) => change(() => api.post(`${url}/guardians`, { ...guardianLink(mode, v), is_primary: !!v.is_primary }), "Guardian linked.")}>
        <GuardianChooser mode={mode} setMode={setMode} />
        <label className="check"><input type="checkbox" name="is_primary" /> Primary contact</label>
        <button className="primary">Link guardian</button>
      </Form>
    </>
  );

  const status = (
    <>
      {p.status === "ACTIVE" ? (
        <Form onSubmit={(v) => change(async () => {
          const result = await api.post(`${url}/leave`, v);
          toast(`Status updated; ${result.removed} unpaid fees removed, ${result.trimmed} reduced to what was paid.`);
        })}>
          <p className="wide muted">Unpaid annual fees are removed; part-paid ones are reduced to what was paid.</p>
          <Field label="New status"><Select name="status" options={[["LEFT", "Left"], ["PASSED_OUT", "Passed Out"]]} /></Field>
          <Field label="Date of leaving" name="date_of_leaving" type="date" defaultValue={meta.today} max={meta.today} required />
          <button className="primary">Update status</button>
        </Form>
      ) : (
        <button onClick={() => change(() => api.post(`${url}/reactivate`), "Student re-activated. Re-assign the fee plan from Collect fees.")}>
          Re-activate student
        </button>
      )}
      {user.isAdmin && (p.has_payments
        ? <p className="muted">This student has payments, so the record cannot be deleted (mark as left instead).</p>
        : (
          <Form onSubmit={async (v) => {
            const ok = await run(() => api.del(url, v), `Deleted ${p.name}.`);
            if (ok) onDeleted();
            return ok;
          }}>
            <Note kind="warning">Delete only records created by mistake. This cannot be undone.</Note>
            <Field label={`Type the admission number ${p.admission_no} to confirm`} name="admission_no" required />
            <button className="danger">Delete student</button>
          </Form>
        ))}
    </>
  );

  return (
    <Card>
      <header className="page">
        <div>
          <h2>{p.name}</h2>
          <p className="muted">Student ID {p.student_id} · Admission no {p.admission_no} · {titleCase(p.status)}
            {p.date_of_leaving && ` · left on ${day(p.date_of_leaving)}`}</p>
        </div>
        <Link className="button" to={`/billing?student=${p.student_id}`}>💵 Collect fees</Link>
      </header>
      {p.notes && <Note>{p.notes}</Note>}
      <Tabs tabs={{ Details: details, "Class & roll": <ClassAndRoll profile={p} change={change} />, Aadhaar: identity, Guardians: guardians, Status: status }} />
    </Card>
  );
}

function Find() {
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
          <Field label="Name, admission no, ID or mobile" value={filters.text} onChange={(e) => set("text")(e.target.value)} />
          <TermPick value={term} onChange={setTerm} />
          <Pick label="Class" value={filters.student_class} onChange={set("student_class")} options={meta.classes} blank="All" />
          <Pick label="Section" value={filters.section} onChange={set("section")} options={meta.sections} blank="All" />
          <Pick label="Category" value={filters.category} onChange={set("category")} options={meta.categories} blank="All" />
          <Pick label="Status" value={filters.status} onChange={set("status")} options={meta.statuses} blank="All" />
        </div>
        {data && <p className="muted">{data.length} students. Click a row to manage that student.</p>}
        <Table rows={data} rowKey={(s) => s.student_id} onRow={(s) => setSelected(s.student_id)}
          selected={(s) => s.student_id === selected} columns={[
            ["ID", (s) => s.student_id], ["Admission no", (s) => s.admission_no], ["Name", (s) => s.name],
            ["Class", (s) => s.student_class && `${s.student_class}-${s.section}`], ["Roll", (s) => s.roll_no],
            ["Category", (s) => s.category], ["Status", (s) => titleCase(s.status)], ["Guardian", (s) => s.guardian_name],
            ["Mobile", (s) => s.guardian_mobile],
          ]} />
      </Card>
      {selected && <Manage key={selected} id={selected} onChanged={reload} onDeleted={() => { setSelected(null); reload(); }} />}
    </>
  );
}

function RollNumbers() {
  const { meta, user } = useApp();
  const [term, setTerm] = useCurrentTerm();
  const [student_class, setClass] = useState(meta.classes[0]);
  const [section, setSection] = useState(meta.sections[0]);
  const [run, busy] = useAction();
  const { data, reload } = useLoad(`/students${query({ academic_year_id: term, student_class, section, status: "ACTIVE", limit: 5000 })}`);
  const assign = async (only_missing) => {
    if (await run(() => api.post("/roll-numbers", { academic_year_id: term, student_class, section, only_missing }),
      (r) => `Assigned ${r.assigned} roll numbers.`)) reload();
  };
  return (
    <Card>
      <div className="grid filters">
        <TermPick value={term} onChange={setTerm} />
        <Pick label="Class" value={student_class} onChange={setClass} options={meta.classes} />
        <Pick label="Section" value={section} onChange={setSection} options={meta.sections} />
      </div>
      <Table rows={data} columns={[["Roll", (s) => s.roll_no], ["Name", (s) => s.name], ["Admission no", (s) => s.admission_no]]} />
      <div className="row">
        <button className="primary" disabled={busy} onClick={() => assign(true)}>Assign missing roll numbers (alphabetical)</button>
        {user.isAdmin && <button disabled={busy} onClick={() => window.confirm("Renumber the whole section?") && assign(false)}>Renumber whole section</button>}
      </div>
    </Card>
  );
}

export default function Students() {
  const [round, setRound] = useState(0);
  return (
    <Page title="Students">
      <Tabs tabs={{ "Find & manage": <Find key={round} />, "Add student": <AddStudent onAdded={() => setRound(round + 1)} />, "Roll numbers": <RollNumbers /> }} />
    </Page>
  );
}

import { useState } from "react";
import { api, query, rupees, toPaise } from "../api";
import {
  Card,
  Check,
  Field,
  Form,
  Note,
  Page,
  Pick,
  Select,
  Table,
  Tabs,
  TermPick,
  useAction,
  useApp,
  useCurrentTerm,
  useLoad,
} from "../ui";

const ANNUAL = ["TUITION", "VAN"];

function Plans({ term }) {
  const { meta } = useApp();
  const [run] = useAction();
  const { data, reload } = useLoad(`/fees/plans${query({ academic_year_id: term })}`);
  const [editing, setEditing] = useState("new");
  const [saved, setSaved] = useState(0);
  const [skipped, setSkipped] = useState([]);
  const plan = data?.find((p) => p.id === editing);

  const save = (v) =>
    run(
      async () => {
        const body = {
          academic_year_id: term,
          code: v.code,
          fee_type: v.fee_type,
          student_class: v.student_class || null,
          category: v.category || null,
          annual_amount_paise: toPaise(v.amount),
          is_default: !!v.is_default,
          is_active: !!v.is_active,
          description: v.description,
        };
        const result = plan ? await api.put(`/fees/plans/${plan.id}`, body) : await api.post("/fees/plans", body);
        setSkipped(result.dues_skipped);
        reload();
        setSaved(saved + 1);
        return result;
      },
      (r) => `Saved ${r.plan.code}.${r.dues_updated ? ` Updated the fee of ${r.dues_updated} students.` : ""}`,
    );

  const remove = async () => {
    if (await run(() => api.del(`/fees/plans/${plan.id}`), `Deleted ${plan.code}.`)) {
      setEditing("new");
      reload();
    }
  };

  return (
    <>
      <Card>
        <Table
          rows={data}
          rowKey={(p) => p.id}
          onRow={(p) => setEditing(p.id)}
          selected={(p) => p.id === editing}
          empty="No fee plans for this term yet. Add one below, or copy them from another term."
          columns={[
            ["Code", (p) => p.code],
            ["Fee", (p) => p.fee_label],
            ["Class", (p) => p.student_class || "Any"],
            ["Category", (p) => p.category || "Any"],
            ["Annual fee", (p) => rupees(p.annual_amount_paise), "num"],
            ["Default", (p) => p.is_default && "✔"],
            ["Active", (p) => (p.is_active ? "✔" : "✖")],
            ["Students", (p) => p.students_assigned, "num"],
            ["Description", (p) => p.description],
          ]}
        />
        <p className="muted">
          A default plan is given automatically to new and promoted students of that class (and category). A category
          default wins over "Any".
        </p>
      </Card>
      {skipped.length > 0 && (
        <Note kind="warning">Not changed (already paid more than the new amount): {skipped.join(", ")}</Note>
      )}
      <Card title={plan ? `Edit ${plan.code}` : "New plan"}>
        <Form key={plan ? plan.id : `new-${saved}`} onSubmit={save}>
          <Field label="Code" name="code" placeholder="e.g. UKG-FEE-1" defaultValue={plan?.code} required />
          <Field label="Fee">
            <Select name="fee_type" options={ANNUAL.map((t) => [t, meta.fee_types[t]])} defaultValue={plan?.fee_type} />
          </Field>
          <Field label="Class (required for tuition)">
            <Select name="student_class" options={meta.classes} blank="Any" defaultValue={plan?.student_class || ""} />
          </Field>
          <Field label="Category">
            <Select name="category" options={meta.categories} blank="Any" defaultValue={plan?.category || ""} />
          </Field>
          <Field
            label="Annual fee (₹)"
            name="amount"
            type="number"
            min="0"
            step="0.01"
            defaultValue={plan ? plan.annual_amount_paise / 100 : ""}
            required
          />
          <Field
            label="Description"
            name="description"
            defaultValue={plan?.description || ""}
            placeholder="e.g. Sibling concession"
          />
          <label className="check">
            <input type="checkbox" name="is_default" defaultChecked={plan?.is_default} /> Default
          </label>
          <label className="check">
            <input type="checkbox" name="is_active" defaultChecked={plan ? plan.is_active : true} /> Active
          </label>
          <button className="primary">Save plan</button>
          {plan && (
            <button type="button" onClick={() => setEditing("new")}>
              New plan
            </button>
          )}
          {plan && plan.students_assigned === 0 && (
            <button type="button" className="danger" onClick={remove}>
              Delete
            </button>
          )}
        </Form>
        {plan?.students_assigned > 0 && (
          <p className="muted">
            {plan.code} is used by {plan.students_assigned} students; untick Active to stop using it.
          </p>
        )}
      </Card>
    </>
  );
}

function Assign({ term }) {
  const { meta, toast } = useApp();
  const [run, busy] = useAction();
  const [filters, setFilters] = useState({ student_class: "", section: "", category: "" });
  const [selected, setSelected] = useState([]);
  const [feeType, setFeeType] = useState("TUITION");
  const [mode, setMode] = useState("plan");
  const { data, reload } = useLoad(`/fees/assignments${query({ academic_year_id: term, ...filters })}`);
  const { data: plans } = useLoad(
    `/fees/plans${query({ academic_year_id: term, fee_type: feeType, active_only: true })}`,
  );
  const set = (key) => (value) => {
    setFilters({ ...filters, [key]: value });
    setSelected([]);
  };
  const rows = data || [];
  const unassigned = rows.filter((r) => r.tuition_paise === null).length;
  const toggle = (id) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const allSelected = rows.length > 0 && selected.length === rows.length;

  const defaults = () =>
    run(async () => {
      const result = await api.post("/fees/assign-defaults", {
        academic_year_id: term,
        student_class: filters.student_class || null,
      });
      toast(`Assigned default plans to ${result.assigned} students.`);
      if (result.missing.length) toast(`No default plan matches: ${result.missing.join("; ")}`, "warning");
      reload();
    });

  const assign = (v) =>
    run(async () => {
      const result = await api.post("/fees/assign-bulk", {
        enrollment_ids: selected,
        fee_type: feeType,
        ...(mode === "plan"
          ? { fee_plan_id: Number(v.fee_plan_id) }
          : { custom_amount_paise: toPaise(v.amount), reason: v.reason }),
      });
      if (result.done) toast(`Assigned to ${result.done} students.`);
      for (const failure of result.failed)
        toast(`${rows.find((r) => r.enrollment_id === failure.enrollment_id)?.name}: ${failure.error}`, "error");
      setSelected([]);
      reload();
    });

  return (
    <Card>
      <div className="grid filters">
        <Pick
          label="Class"
          value={filters.student_class}
          onChange={set("student_class")}
          options={meta.classes}
          blank="All"
        />
        <Pick label="Section" value={filters.section} onChange={set("section")} options={meta.sections} blank="All" />
        <Pick
          label="Category"
          value={filters.category}
          onChange={set("category")}
          options={meta.categories}
          blank="All"
        />
        <button disabled={busy} onClick={defaults}>
          Assign default plans to students without tuition
        </button>
      </div>
      {unassigned > 0 && (
        <Note kind="warning">
          {unassigned} of {rows.length} students have no tuition fee for this term.
        </Note>
      )}
      {rows.length > 0 && (
        <Check
          label="Select all shown"
          checked={allSelected}
          onChange={() => setSelected(allSelected ? [] : rows.map((r) => r.enrollment_id))}
        />
      )}
      <Table
        rows={data}
        rowKey={(r) => r.enrollment_id}
        onRow={(r) => toggle(r.enrollment_id)}
        selected={(r) => selected.includes(r.enrollment_id)}
        columns={[
          [
            "",
            (r) => (
              <input
                type="checkbox"
                readOnly
                checked={selected.includes(r.enrollment_id)}
                aria-label={`Select ${r.name}`}
              />
            ),
          ],
          ["Name", (r) => r.name],
          ["Admission no", (r) => r.admission_no],
          ["Class", (r) => `${r.student_class}-${r.section}`],
          ["Roll", (r) => r.roll_no],
          ["Category", (r) => r.category],
          ["Tuition plan", (r) => r.tuition_plan || (r.tuition_paise !== null ? "custom" : "⚠ none")],
          ["Tuition", (r) => r.tuition_paise !== null && rupees(r.tuition_paise), "num"],
          ["Paid", (r) => rupees(r.tuition_paid_paise), "num"],
          ["Van", (r) => r.van_paise !== null && `${r.van_plan || "custom"} ${rupees(r.van_paise)}`],
        ]}
      />
      {selected.length > 0 && (
        <>
          <h2 style={{ marginTop: 16 }}>{selected.length} selected</h2>
          <Form onSubmit={assign}>
            <Pick
              label="Fee"
              value={feeType}
              onChange={setFeeType}
              options={ANNUAL.map((t) => [t, meta.fee_types[t]])}
            />
            <Pick
              label="Assign"
              value={mode}
              onChange={setMode}
              options={[
                ["plan", "A fee plan"],
                ["custom", "A custom amount"],
              ]}
            />
            {mode === "plan" ? (
              <Field label="Plan">
                <Select
                  name="fee_plan_id"
                  required
                  blank="Select…"
                  options={(plans || []).map((p) => [p.id, `${p.label} - ${rupees(p.annual_amount_paise)}`])}
                />
              </Field>
            ) : (
              <>
                <Field label="Annual amount (₹)" name="amount" type="number" min="0" step="0.01" required />
                <Field label="Reason (required)" name="reason" placeholder="e.g. Staff child" required />
              </>
            )}
            <button className="primary">Assign to {selected.length} students</button>
          </Form>
        </>
      )}
    </Card>
  );
}

function MilestoneEditor({ term, initial, onSaved }) {
  const { meta } = useApp();
  const year = meta.years.find((y) => y.id === term);
  const [rows, setRows] = useState(initial);
  const [run] = useAction();
  const update = (i, key, value) => setRows(rows.map((r, n) => (n === i ? { ...r, [key]: value } : r)));
  const save = async () => {
    const milestones = rows.filter((r) => r.due_date && r.cumulative_percent);
    if (
      await run(
        () => api.put("/fees/milestones", { academic_year_id: term, milestones }),
        `Saved ${milestones.length} milestones.`,
      )
    )
      onSaved();
  };
  return (
    <>
      <Table
        rows={rows}
        empty="No milestones yet."
        columns={[
          [
            "Due date",
            (r) => (
              <input
                type="date"
                aria-label="Due date"
                min={year.start_date}
                max={year.end_date}
                value={r.due_date}
                onChange={(e) => update(rows.indexOf(r), "due_date", e.target.value)}
              />
            ),
          ],
          [
            "Cumulative % paid",
            (r) => (
              <input
                type="number"
                aria-label="Percent"
                min="1"
                max="100"
                value={r.cumulative_percent}
                onChange={(e) => update(rows.indexOf(r), "cumulative_percent", e.target.value)}
              />
            ),
          ],
          [
            "",
            (r) => (
              <button className="danger" onClick={() => setRows(rows.filter((x) => x !== r))}>
                Remove
              </button>
            ),
          ],
        ]}
      />
      <div className="row">
        <button onClick={() => setRows([...rows, { due_date: "", cumulative_percent: "" }])}>+ Add milestone</button>
        <button className="primary" onClick={save}>
          Save milestones
        </button>
      </div>
    </>
  );
}

function Milestones({ term }) {
  const { data, reload } = useLoad(`/fees/milestones${query({ academic_year_id: term })}`);
  return (
    <Card>
      <p>
        Set how much of each annual fee should be paid by each date, e.g. <b>50% by 31 Oct</b> and <b>100% by 31 Mar</b>
        . Before the first date nobody is overdue; at the end of the term the whole fee is expected. One-off fees are
        expected once added.
      </p>
      {data ? (
        <MilestoneEditor
          key={data.map((m) => m.id).join()}
          term={term}
          onSaved={reload}
          initial={data.map(({ due_date, cumulative_percent }) => ({ due_date, cumulative_percent }))}
        />
      ) : (
        <p className="muted">Loading…</p>
      )}
    </Card>
  );
}

function Copy({ term }) {
  const { meta } = useApp();
  const [run] = useAction();
  const sources = meta.years.filter((y) => y.id !== term);
  if (!sources.length) return <p className="muted">There is no other term to copy from yet.</p>;
  return (
    <Card>
      <Form
        onSubmit={(v) =>
          run(
            () =>
              api.post("/fees/copy", {
                from_year_id: Number(v.from),
                to_year_id: term,
                increase_percent: Number(v.increase),
              }),
            (r) => `Copied ${r.copied} plans.`,
          )
        }
      >
        <Field label="Copy plans and milestones from">
          <Select name="from" options={sources.map((y) => [y.id, y.label])} />
        </Field>
        <Field
          label="Increase amounts by (%)"
          name="increase"
          type="number"
          min="0"
          max="100"
          step="0.5"
          defaultValue="0"
        />
        <button className="primary">Copy into this term</button>
      </Form>
      <p className="muted">
        Plans whose code already exists are left unchanged. Amounts are rounded to the nearest rupee. Milestones are
        copied only if this term has none.
      </p>
    </Card>
  );
}

export default function Fees() {
  const [term, setTerm] = useCurrentTerm();
  return (
    <Page title="Fee plans" hint="Annual fees per term. Payment milestones decide what counts as overdue.">
      <div className="grid filters">
        <TermPick value={term} onChange={setTerm} />
      </div>
      <Tabs
        key={term}
        tabs={{
          Plans: <Plans term={term} />,
          "Assign to students": <Assign term={term} />,
          "Payment milestones": <Milestones term={term} />,
          "Copy from another term": <Copy term={term} />,
        }}
      />
    </Page>
  );
}

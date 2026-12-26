import { useState } from "react";
import { api, query, titleCase } from "../api";
import {
  Card,
  Modal,
  Note,
  Page,
  Pick,
  Select,
  Table,
  TermPick,
  useAction,
  useApp,
  useCurrentTerm,
  useLoad,
} from "../ui";

export default function Promotion() {
  const { meta, reloadMeta } = useApp();
  const [from, setFrom] = useCurrentTerm();
  const [to, setTo] = useState(null);
  const [student_class, setClass] = useState(meta.classes[0]);
  const [section, setSection] = useState("");
  const [decisions, setDecisions] = useState({}); // enrollment_id -> { outcome, target_section }
  const [confirm, setConfirm] = useState(false);
  const [run, busy] = useAction();
  const source = meta.years.find((y) => y.id === from);
  const later = meta.years
    .filter((y) => y.start_date > source.start_date)
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  const target = later.find((y) => y.id === to) || later[0];
  const { data, reload } = useLoad(`/admin/promotion${query({ from_year_id: from, student_class, section })}`);
  const nextStart = Number(source.start_date.slice(0, 4)) + 1;

  const decision = (c) => ({ outcome: "PROMOTED", target_section: c.section, ...decisions[c.enrollment_id] });
  const set = (c, key, value) => setDecisions({ ...decisions, [c.enrollment_id]: { ...decision(c), [key]: value } });
  const counts = (data || []).reduce(
    (acc, c) => ({ ...acc, [decision(c).outcome]: (acc[decision(c).outcome] || 0) + 1 }),
    {},
  );

  const createTerm = async () => {
    if (await run(() => api.post("/admin/years", { start_year: nextStart }), "Term created.")) await reloadMeta();
  };
  const promote = async () => {
    await run(
      () =>
        api.post("/admin/promotion", {
          from_year_id: from,
          to_year_id: target.id,
          decisions: data.map((c) => ({ enrollment_id: c.enrollment_id, ...decision(c) })),
        }),
      (r) => `Done: ${r.promoted} promoted, ${r.retained} retained, ${r.left} left, ${r.passed_out} passed out.`,
    );
    setConfirm(false);
    setDecisions({});
    reload();
  };

  return (
    <Page title="Promotion" hint="Close a term for a class and move students into the next term.">
      <div className="grid filters">
        <TermPick
          label="From term"
          value={from}
          onChange={(v) => {
            setFrom(v);
            setDecisions({});
          }}
        />
        {target ? (
          <Pick
            label="To term"
            value={target.id}
            onChange={(v) => setTo(Number(v))}
            options={later.map((y) => [y.id, y.label])}
          />
        ) : (
          <button onClick={createTerm}>
            Create term {nextStart}-{String((nextStart + 1) % 100).padStart(2, "0")}
          </button>
        )}
        <Pick
          label="Class"
          value={student_class}
          onChange={(v) => {
            setClass(v);
            setDecisions({});
          }}
          options={meta.classes}
        />
        <Pick label="Section" value={section} onChange={setSection} options={meta.sections} blank="All" />
      </div>
      {!target ? (
        <Note>Create the term to promote into.</Note>
      ) : data && !data.length ? (
        <Note kind="success">
          No open Class {student_class} enrollments in {source.label} - already promoted, or nobody enrolled.
        </Note>
      ) : (
        <Card>
          <p className="muted">
            {data?.[0]?.next_class === null && "Class 10 students marked Promoted are recorded as Passed out. "}
            Each student gets the new term's default tuition plan. Van is not carried over.
          </p>
          <Table
            rows={data}
            rowKey={(c) => c.enrollment_id}
            columns={[
              ["Roll", (c) => c.roll_no],
              ["Name", (c) => c.name],
              ["Admission no", (c) => c.admission_no],
              ["Now", (c) => `${c.student_class}-${c.section}`],
              ["Next class", (c) => c.next_class || "Passed out"],
              [
                "Outcome",
                (c) => (
                  <Select
                    aria-label="Outcome"
                    value={decision(c).outcome}
                    onChange={(e) => set(c, "outcome", e.target.value)}
                    options={["PROMOTED", "RETAINED", "LEFT"].map((o) => [o, titleCase(o)])}
                  />
                ),
              ],
              [
                "New section",
                (c) => (
                  <Select
                    aria-label="New section"
                    value={decision(c).target_section}
                    options={meta.sections}
                    onChange={(e) => set(c, "target_section", e.target.value)}
                  />
                ),
              ],
            ]}
          />
          <div className="row">
            <span>
              {Object.entries(counts)
                .map(([k, v]) => `${titleCase(k)}: ${v}`)
                .join(" · ")}
            </span>
            <button className="primary" disabled={!data?.length} onClick={() => setConfirm(true)}>
              Run promotion
            </button>
          </div>
        </Card>
      )}
      {confirm && (
        <Modal title="Confirm promotion" onClose={() => !busy && setConfirm(false)}>
          <p>
            Close {data.length} Class {student_class} enrollments in {source.label} and open them in {target.label}.
            This cannot be undone from the app.
          </p>
          <div className="row">
            <button className="primary" disabled={busy} onClick={promote}>
              Promote now
            </button>
            <button disabled={busy} onClick={() => setConfirm(false)}>
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </Page>
  );
}

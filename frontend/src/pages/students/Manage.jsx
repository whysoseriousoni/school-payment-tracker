import { useState } from "react";
import { Link } from "react-router-dom";
import { api, day, titleCase } from "../../api";
import { Card, Field, Form, Note, Select, Table, Tabs, useAction, useApp, useLoad } from "../../ui";
import { identifierBody, GuardianChooser, AadhaarFields, guardianLink } from "./forms";
import { ClassAndRoll } from "./ClassAndRoll";

export function Manage({ id, onChanged, onDeleted }) {
  const { meta, user, toast } = useApp();
  const [run] = useAction();
  const [mode, setMode] = useState("new");
  const [aadhaar, setAadhaar] = useState(null);
  const { data: p, reload } = useLoad(`/students/${id}`);
  if (!p) return null;

  const change = async (action, message) => {
    const ok = await run(action, message);
    if (ok) {
      reload();
      onChanged();
    }
    return ok;
  };
  const url = `/students/${p.student_id}`;

  const details = (
    <Form
      onSubmit={(v) => change(() => api.put(url, { ...v, date_of_birth: v.date_of_birth || null }), "Details saved.")}
    >
      <Field label="Full name" name="name" defaultValue={p.name} required />
      <Field label="Admission number" name="admission_no" defaultValue={p.admission_no} required />
      <Field label="Category">
        <Select name="category" options={meta.categories} defaultValue={p.category || ""} blank="Select…" required />
      </Field>
      <Field
        label="Date of birth"
        name="date_of_birth"
        type="date"
        max={meta.today}
        defaultValue={p.date_of_birth || ""}
      />
      <Field
        label="Date of joining"
        name="date_of_join"
        type="date"
        max={meta.today}
        defaultValue={p.date_of_join || ""}
        required
      />
      <Field label="Class joined">
        <Select
          name="class_joined"
          options={meta.classes}
          defaultValue={p.class_joined || ""}
          blank="Select…"
          required
        />
      </Field>
      <Field label="Notes" name="notes" defaultValue={p.notes || ""} wide />
      <button className="primary">Save details</button>
    </Form>
  );

  const identity = (
    <>
      <p>
        Stored: <b>{p.identifier_last_4 ? `XXXX XXXX ${p.identifier_last_4}` : "-"}</b>{" "}
        {p.has_full_identifier ? "(full number encrypted)" : "(last 4 digits only)"}
      </p>
      {user.isAdmin &&
        p.has_full_identifier &&
        (aadhaar ? (
          <Note kind="warning">
            <b>{aadhaar.replace(/(\d{4})(?=\d)/g, "$1 ")}</b> — this view is logged.
          </Note>
        ) : (
          <p>
            <button onClick={() => run(async () => setAadhaar((await api.post(`${url}/identifier/reveal`)).number))}>
              Show full number
            </button>
          </p>
        ))}
      <Form
        reset
        onSubmit={(v) =>
          change(async () => {
            await api.put(`${url}/identifier`, identifierBody(v));
            setAadhaar(null);
          }, "Aadhaar saved.")
        }
      >
        <AadhaarFields />
        <button className="primary">Save Aadhaar</button>
      </Form>
    </>
  );

  const guardians = (
    <>
      <Table
        rows={p.guardians}
        rowKey={(g) => g.link_id}
        empty="No guardians linked yet."
        columns={[
          [
            "Name",
            (g) => (
              <>
                <b>{g.name}</b> ({titleCase(g.relation_type)}){g.is_primary && " · primary"}
              </>
            ),
          ],
          ["Mobile", (g) => g.mobile_number || "-"],
          [
            "",
            (g) => (
              <span className="row">
                {!g.is_primary && (
                  <button
                    onClick={() =>
                      change(() => api.post(`/guardian-links/${g.link_id}/primary`), "Primary contact changed.")
                    }
                  >
                    Make primary
                  </button>
                )}
                <button
                  className="danger"
                  onClick={() => change(() => api.del(`/guardian-links/${g.link_id}`), "Unlinked.")}
                >
                  Unlink
                </button>
              </span>
            ),
          ],
        ]}
      />
      <h2 style={{ marginTop: 16 }}>Link a guardian</h2>
      <Form
        reset
        onSubmit={(v) =>
          change(
            () => api.post(`${url}/guardians`, { ...guardianLink(mode, v), is_primary: !!v.is_primary }),
            "Guardian linked.",
          )
        }
      >
        <GuardianChooser mode={mode} setMode={setMode} />
        <label className="check">
          <input type="checkbox" name="is_primary" /> Primary contact
        </label>
        <button className="primary">Link guardian</button>
      </Form>
    </>
  );

  const status = (
    <>
      {p.status === "ACTIVE" ? (
        <Form
          onSubmit={(v) =>
            change(async () => {
              const result = await api.post(`${url}/leave`, v);
              toast(
                `Status updated; ${result.removed} unpaid fees removed, ${result.trimmed} reduced to what was paid.`,
              );
            })
          }
        >
          <p className="wide muted">Unpaid annual fees are removed; part-paid ones are reduced to what was paid.</p>
          <Field label="New status">
            <Select
              name="status"
              options={[
                ["LEFT", "Left"],
                ["PASSED_OUT", "Passed Out"],
              ]}
            />
          </Field>
          <Field
            label="Date of leaving"
            name="date_of_leaving"
            type="date"
            defaultValue={meta.today}
            max={meta.today}
            required
          />
          <button className="primary">Update status</button>
        </Form>
      ) : (
        <button
          onClick={() =>
            change(
              () => api.post(`${url}/reactivate`),
              "Student re-activated. Re-assign the fee plan from Collect fees.",
            )
          }
        >
          Re-activate student
        </button>
      )}
      {user.isAdmin &&
        (p.has_payments ? (
          <p className="muted">This student has payments, so the record cannot be deleted (mark as left instead).</p>
        ) : (
          <Form
            onSubmit={async (v) => {
              const ok = await run(() => api.del(url, v), `Deleted ${p.name}.`);
              if (ok) onDeleted();
              return ok;
            }}
          >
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
          <p className="muted">
            Student ID {p.student_id} · Admission no {p.admission_no} · {titleCase(p.status)}
            {p.date_of_leaving && ` · left on ${day(p.date_of_leaving)}`}
          </p>
        </div>
        <Link className="button" to={`/billing?student=${p.student_id}`}>
          💵 Collect fees
        </Link>
      </header>
      {p.notes && <Note>{p.notes}</Note>}
      <Tabs
        tabs={{
          Details: details,
          "Class & roll": <ClassAndRoll profile={p} change={change} />,
          Aadhaar: identity,
          Guardians: guardians,
          Status: status,
        }}
      />
    </Card>
  );
}

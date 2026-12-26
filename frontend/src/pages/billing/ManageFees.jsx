import { useState } from "react";
import { api, query, rupees, toPaise } from "../../api";
import { Field, Form, Pick, Select, useApp, useLoad } from "../../ui";

/** Annual fee: pick a plan or type a custom amount with a reason. */
function AssignAnnual({ feeType, enrollment, dues, change }) {
  const { meta } = useApp();
  const current = dues.find((d) => d.fee_type === feeType);
  const [mode, setMode] = useState("plan");
  const { data } = useLoad(
    `/fees/plans${query({ academic_year_id: enrollment.academic_year_id, fee_type: feeType, active_only: true })}`,
  );
  const plans = (data || []).filter((p) => feeType !== "TUITION" || p.student_class === enrollment.student_class);
  const name = meta.fee_types[feeType].toLowerCase();
  return (
    <>
      {current && (
        <p className="muted">
          Current: {current.label} - {rupees(current.amount_due_paise)} (paid {rupees(current.amount_paid_paise)})
        </p>
      )}
      <Form
        onSubmit={(v) =>
          change(
            () =>
              api.post("/fees/assign", {
                enrollment_id: enrollment.enrollment_id,
                fee_type: feeType,
                ...(mode === "plan"
                  ? { fee_plan_id: Number(v.fee_plan_id) }
                  : { custom_amount_paise: toPaise(v.amount), reason: v.reason }),
              }),
            `${meta.fee_types[feeType]} updated.`,
          )
        }
      >
        <Pick
          label="Set"
          value={mode}
          onChange={setMode}
          options={[
            ["plan", "Fee plan"],
            ["custom", "Custom amount"],
          ]}
        />
        {mode === "plan" ? (
          <Field label="Plan">
            <Select
              name="fee_plan_id"
              required
              blank={plans.length ? "Select…" : "No active plan fits"}
              options={plans.map((p) => [
                p.id,
                `${p.code} - ${rupees(p.annual_amount_paise)}${p.description ? ` (${p.description})` : ""}`,
              ])}
            />
          </Field>
        ) : (
          <>
            <Field
              label="Annual amount (₹)"
              name="amount"
              type="number"
              min="0"
              step="0.01"
              required
              defaultValue={current ? current.amount_due_paise / 100 : ""}
            />
            <Field label="Reason (required)" name="reason" required />
          </>
        )}
        <button>Save {name}</button>
      </Form>
    </>
  );
}

export function ManageFees({ enrollment, dues, change }) {
  const { meta, user } = useApp();
  const id = enrollment.enrollment_id;
  const removable = dues.filter((d) => !d.is_annual && d.amount_paid_paise === 0);
  return (
    <details className="card">
      <summary>
        <b>{user.isAdmin ? "Fee plan, van & other fees" : "Van & other fees"}</b>
      </summary>
      <div className="cols">
        <div>
          <h2>Van fee (annual)</h2>
          <AssignAnnual feeType="VAN" enrollment={enrollment} dues={dues} change={change} />
          {dues.some((d) => d.fee_type === "VAN") && (
            <p>
              <button
                className="danger"
                onClick={() =>
                  window.confirm("Stop the van fee?") &&
                  change(() => api.post(`/enrollments/${id}/remove-van`), "Van stopped.")
                }
              >
                Stop van
              </button>
            </p>
          )}
        </div>
        <div>
          {user.isAdmin && (
            <>
              <h2>Tuition fee</h2>
              <AssignAnnual feeType="TUITION" enrollment={enrollment} dues={dues} change={change} />
            </>
          )}
          <h2>Add a one-off fee</h2>
          <Form
            reset
            onSubmit={(v) =>
              change(
                () =>
                  api.post("/dues", {
                    enrollment_id: id,
                    fee_type: v.fee_type,
                    description: v.description,
                    amount_paise: toPaise(v.amount),
                  }),
                "Fee added.",
              )
            }
          >
            <Field label="Fee">
              <Select name="fee_type" options={meta.one_off_fee_types.map((t) => [t, meta.fee_types[t]])} />
            </Field>
            <Field label="Description (required for Custom)" name="description" />
            <Field label="Amount (₹)" name="amount" type="number" min="0.01" step="0.01" required />
            <button>Add fee</button>
          </Form>
          {removable.map((d) => (
            <p key={d.fee_due_id}>
              {d.label} - {rupees(d.amount_due_paise)}{" "}
              <button
                className="danger"
                onClick={() => change(() => api.del(`/enrollments/${id}/dues/${d.fee_due_id}`), `Removed ${d.label}.`)}
              >
                Remove
              </button>
            </p>
          ))}
        </div>
      </div>
    </details>
  );
}

import { api, day } from "../api";
import { Card, Field, Form, Page, Select, Table, Tabs, useAction, useApp } from "../ui";

export default function Setup() {
  const { meta, reloadMeta } = useApp();
  const [run] = useAction();
  const change = async (action, message) => {
    const ok = await run(action, message);
    if (ok) await reloadMeta();
    return ok;
  };
  const latest = Math.max(2025, ...meta.years.map((y) => Number(y.start_date.slice(0, 4))));

  const terms = (
    <>
      <Card>
        <Table
          rows={meta.years}
          rowKey={(y) => y.id}
          columns={[
            ["Term", (y) => y.label],
            ["Starts", (y) => day(y.start_date)],
            ["Ends", (y) => day(y.end_date)],
            ["Current", (y) => y.is_current && "Yes"],
          ]}
        />
      </Card>
      <div className="cols">
        <Card title="New term">
          <Form
            key={latest}
            onSubmit={(v) =>
              change(
                () => api.post("/admin/years", { start_year: Number(v.start_year), make_current: !!v.make_current }),
                "Term created. Set up its fee plans next (Fee plans → Copy).",
              )
            }
          >
            <Field
              label="Starting June of"
              name="start_year"
              type="number"
              min="2000"
              max="2100"
              defaultValue={latest + 1}
            />
            <label className="check">
              <input type="checkbox" name="make_current" /> Make it the current term
            </label>
            <button className="primary">Create term</button>
          </Form>
        </Card>
        <Card title="Current term">
          <Form onSubmit={(v) => change(() => api.post(`/admin/years/${v.id}/current`), "Current term changed.")}>
            <Field label="Term">
              <Select
                name="id"
                options={meta.years.map((y) => [y.id, y.label])}
                defaultValue={meta.years.find((y) => y.is_current)?.id}
              />
            </Field>
            <button>Set as current</button>
          </Form>
        </Card>
      </div>
    </>
  );

  const school = (
    <Card>
      <Form
        onSubmit={(v) =>
          change(() => api.put("/admin/school", v), "School details saved; they appear on receipts and reports.")
        }
      >
        <Field label="School name" name="school_name" defaultValue={meta.school.school_name} wide />
        <Field label="Address" wide>
          <textarea name="school_address" rows="3" defaultValue={meta.school.school_address} />
        </Field>
        <Field label="Phone" name="school_phone" defaultValue={meta.school.school_phone} />
        <button className="primary">Save</button>
      </Form>
    </Card>
  );

  return (
    <Page title="Terms & school" hint="Fees are set per term in Fee plans.">
      <Tabs tabs={{ "Academic terms": terms, "School details": school }} />
    </Page>
  );
}

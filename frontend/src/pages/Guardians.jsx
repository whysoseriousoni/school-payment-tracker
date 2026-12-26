import { useState } from "react";
import { api, query } from "../api";
import { CardScanner } from "../CardScanner";
import { Card, Field, Form, Page, Table, useAction, useLoad } from "../ui";

export const guardianBody = ({ guardian_name, mobile_number, year_of_birth }) => ({
  name: guardian_name,
  mobile_number,
  year_of_birth: Number(year_of_birth) || null,
});

const fromCard = (card) => ({
  guardian_name: card.name,
  year_of_birth: card.year_of_birth,
  mobile_number: card.mobile_number,
});

export function GuardianFields({ guardian = {} }) {
  return (
    <>
      <CardScanner label="Scan parent's ID card" targets={fromCard} />
      <Field label="Guardian name" name="guardian_name" defaultValue={guardian.name} required />
      <Field label="Mobile" name="mobile_number" defaultValue={guardian.mobile_number || ""} inputMode="tel" />
      <Field
        label="Year of birth (optional)"
        name="year_of_birth"
        type="number"
        defaultValue={guardian.year_of_birth || ""}
      />
    </>
  );
}

export default function Guardians() {
  const [search, setSearch] = useState("");
  const [chosenId, setChosen] = useState(null);
  const { data, reload } = useLoad(`/guardians${query({ search })}`);
  const [run] = useAction();
  const chosen = data?.find((g) => g.id === chosenId);
  const change = async (action, message) => {
    const ok = await run(action, message);
    if (ok) reload();
    return ok;
  };

  return (
    <Page
      title="Guardians"
      hint="One guardian can be linked to several students (siblings). Link them from the Students page."
    >
      <Card>
        <Field label="Search by name or mobile" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Table
          rows={data}
          rowKey={(g) => g.id}
          onRow={(g) => setChosen(g.id)}
          selected={(g) => g.id === chosenId}
          columns={[
            ["ID", (g) => g.id],
            ["Name", (g) => g.name],
            ["Mobile", (g) => g.mobile_number],
            ["Year of birth", (g) => g.year_of_birth],
            ["Students", (g) => g.students.join(", ")],
          ]}
        />
      </Card>
      <div className="cols">
        <Card title="Edit guardian">
          {!chosen ? (
            <p className="muted">Click a row to edit it.</p>
          ) : (
            <Form
              key={chosen.id}
              onSubmit={(v) => change(() => api.put(`/guardians/${chosen.id}`, guardianBody(v)), "Guardian saved.")}
            >
              <GuardianFields guardian={chosen} />
              <button className="primary">Save</button>
              {!chosen.students.length && (
                <button
                  type="button"
                  className="danger"
                  onClick={() =>
                    window.confirm(`Delete ${chosen.name}?`) &&
                    change(() => api.del(`/guardians/${chosen.id}`), "Guardian deleted.")
                  }
                >
                  Delete
                </button>
              )}
            </Form>
          )}
        </Card>
        <Card title="Add guardian">
          <Form reset onSubmit={(v) => change(() => api.post("/guardians", guardianBody(v)), "Guardian added.")}>
            <GuardianFields />
            <button className="primary">Add guardian</button>
          </Form>
        </Card>
      </div>
    </Page>
  );
}

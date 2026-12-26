import { useState } from "react";
import { api, titleCase } from "../api";
import { Card, Field, Form, Page, Select, Table, useAction, useApp, useLoad } from "../ui";

export default function Users() {
  const { user } = useApp();
  const { data, reload } = useLoad("/admin/users");
  const [chosenId, setChosen] = useState(null);
  const [run] = useAction();
  const chosen = data?.find((u) => u.id === chosenId);
  const change = async (action, message) => {
    const ok = await run(action, message);
    if (ok) reload();
    return ok;
  };

  return (
    <Page
      title="Users"
      hint="Administrators can do everything; billers manage students and collect fees, but cannot void receipts or open Admin pages."
    >
      <Card>
        <Table
          rows={data}
          rowKey={(u) => u.id}
          onRow={(u) => setChosen(u.id)}
          selected={(u) => u.id === chosenId}
          columns={[
            ["Username", (u) => u.username],
            ["Role", (u) => titleCase(u.role)],
            ["Active", (u) => (u.is_active ? "Yes" : "No")],
            ["Last login", (u) => u.last_login_on?.slice(0, 16).replace("T", " ")],
          ]}
        />
      </Card>
      <div className="cols">
        <Card title="Add user">
          <Form reset onSubmit={(v) => change(() => api.post("/admin/users", v), "User added.")}>
            <Field label="Username" name="username" autoComplete="off" required />
            <Field label="Password" name="password" type="password" autoComplete="new-password" required />
            <Field label="Role">
              <Select
                name="role"
                options={[
                  ["BILLER", "Biller"],
                  ["ADMIN", "Admin"],
                ]}
              />
            </Field>
            <button className="primary">Add user</button>
          </Form>
        </Card>
        <Card title={chosen ? `Manage ${chosen.username}` : "Manage user"}>
          {!chosen ? (
            <p className="muted">Click a user in the list.</p>
          ) : (
            <Form
              key={chosen.id}
              reset
              onSubmit={(v) =>
                change(
                  () => api.post(`/admin/users/${chosen.id}/password`, v),
                  `Password reset for ${chosen.username}.`,
                )
              }
            >
              <Field label="New password" name="new_password" type="password" autoComplete="new-password" required />
              <button>Reset password</button>
              {chosen.id !== user.id && (
                <button
                  type="button"
                  className={chosen.is_active ? "danger" : ""}
                  onClick={() =>
                    change(
                      () => api.post(`/admin/users/${chosen.id}/active`, { active: !chosen.is_active }),
                      `${chosen.username} ${chosen.is_active ? "deactivated" : "activated"}.`,
                    )
                  }
                >
                  {chosen.is_active ? "Deactivate" : "Activate"}
                </button>
              )}
            </Form>
          )}
        </Card>
      </div>
    </Page>
  );
}

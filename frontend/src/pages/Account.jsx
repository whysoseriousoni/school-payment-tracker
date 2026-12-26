import { api, titleCase } from "../api";
import { Card, Field, Form, Page, useAction, useApp } from "../ui";

export default function Account() {
  const { user } = useApp();
  const [run] = useAction();
  const submit = ({ current_password, new_password, confirm }) =>
    run(async () => {
      if (new_password !== confirm) throw new Error("The new passwords do not match.");
      await api.post("/auth/password", { current_password, new_password });
    }, "Password changed.");

  return (
    <Page title="My account" hint={`Signed in as ${user.username} (${titleCase(user.role)})`}>
      <Card title="Change password">
        <Form onSubmit={submit} reset>
          <Field
            label="Current password"
            name="current_password"
            type="password"
            autoComplete="current-password"
            required
          />
          <Field label="New password" name="new_password" type="password" autoComplete="new-password" required />
          <Field label="Confirm new password" name="confirm" type="password" autoComplete="new-password" required />
          <button className="primary">Change password</button>
        </Form>
      </Card>
    </Page>
  );
}

import { api } from "../api";
import { Card, Field, Form, Note, useAction } from "../ui";

export default function Login({ auth, onDone }) {
  const [run] = useAction();
  const setup = auth.needs_setup;

  const submit = ({ username, password, confirm }) =>
    run(async () => {
      if (setup && password !== confirm) throw new Error("The passwords do not match.");
      await api.post(setup ? "/auth/setup" : "/auth/login", { username, password });
      await onDone();
    });

  return (
    <div className="login">
      <Card>
        <h1>{setup ? "First-time setup" : "School Fee Tracker"}</h1>
        <p className="muted">{setup ? "Create the administrator account." : auth.school_name}</p>
        <Form onSubmit={submit}>
          <Field
            label="Username"
            name="username"
            autoComplete="username"
            defaultValue={setup ? "admin" : ""}
            required
            autoFocus
          />
          <Field
            label={setup ? "Password (8+ characters, letters and numbers)" : "Password"}
            name="password"
            type="password"
            autoComplete={setup ? "new-password" : "current-password"}
            required
          />
          {setup && (
            <Field label="Confirm password" name="confirm" type="password" autoComplete="new-password" required />
          )}
          <button className="primary">{setup ? "Create administrator" : "Log in"}</button>
          {!setup && (
            <button
              type="button"
              disabled={!auth.google.available}
              title="Not available yet"
              onClick={() => window.location.assign("/api/auth/google/login")}
            >
              Sign in with Google (coming soon)
            </button>
          )}
        </Form>
      </Card>
      {setup && <Note>Billing staff can be added afterwards from Admin → Users.</Note>}
    </div>
  );
}

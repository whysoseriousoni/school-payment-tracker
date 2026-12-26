import { useEffect, useState } from "react";
import { api, day } from "../api";
import { Card, Field, Form, Note, Page, useAction } from "../ui";

export default function Updates() {
  const [info, setInfo] = useState(null);
  const [waiting, setWaiting] = useState(false);
  const [run, busy] = useAction();
  const check = (fetch) => run(async () => setInfo(await api.get(`/system/update?fetch=${fetch}`)));
  useEffect(() => {
    check(false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The server restarts while updating: keep asking until it reports the outcome.
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      api.get("/system/version").then(
        ({ last_update }) => {
          if (["done", "failed"].includes(last_update.phase)) window.location.reload();
        },
        () => {},
      );
    }, 3000);
    return () => clearInterval(timer);
  }, [waiting]);

  const last = info?.last_update;
  return (
    <Page
      title="Updates"
      hint="Install the newest version from the GitHub repository. The database is backed up first."
      actions={
        <button disabled={busy || waiting} onClick={() => check(true)}>
          Check for updates
        </button>
      }
    >
      {waiting && (
        <Note kind="warning">
          Updating… the app restarts by itself. Keep this page open; it reloads when done (this can take a few minutes).
        </Note>
      )}
      {!waiting && last?.message && (
        <Note kind={last.phase === "failed" ? "error" : "success"}>
          {last.message} {last.finished_on && `(${day(last.finished_on)})`}
        </Note>
      )}
      {info && (
        <Card title={info.behind ? `${info.behind} new change(s) available` : "Installed version"}>
          {info.current ? (
            <p>
              <code>{info.current.sha}</code> {info.current.subject}{" "}
              <span className="muted">
                · {day(info.current.date)} · branch {info.branch}
              </span>
            </p>
          ) : (
            <p className="muted">Unknown version.</p>
          )}
          {info.remote && <p className="muted">Source: {info.remote}</p>}
          {info.commits.length > 0 && (
            <ul>
              {info.commits.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
          {info.problem && <Note kind="warning">{info.problem}</Note>}
          {info.behind > 0 && !info.problem && !waiting && (
            <Form
              onSubmit={(v) =>
                run(async () => {
                  await api.post("/system/update", v);
                  setWaiting(true);
                }, "Database saved. Installing the update…")
              }
            >
              <Field
                label="Confirm your password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
              <button className="primary">Back up and update now</button>
            </Form>
          )}
        </Card>
      )}
    </Page>
  );
}

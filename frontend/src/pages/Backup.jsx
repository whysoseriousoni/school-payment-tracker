import { useState } from "react";
import { api } from "../api";
import { Card, Check, Field, Form, Note, Page, Table, Tabs, useAction, useApp, useLoad } from "../ui";

export default function Backup() {
  const { toast, signOut } = useApp();
  const [run, busy] = useAction();
  const { data, reload } = useLoad("/admin/backups");
  const { data: key } = useLoad("/admin/key");
  const [agreed, setAgreed] = useState(false);

  const backup = (
    <>
      <div className="cols">
        <Card title="Database backup (.db)">
          <p className="muted">Exact copy. Use this to restore.</p>
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              if (
                await run(
                  () => api.post("/admin/backups"),
                  (r) => `Backup saved: ${r.name}`,
                )
              )
                reload();
            }}
          >
            Create backup now
          </button>
        </Card>
        <Card title="Excel backup (.xlsx)">
          <p className="muted">Every table on its own sheet - readable in Excel, and restorable.</p>
          <a className="button" href="/api/admin/backups/excel" download>
            Download Excel backup
          </a>
        </Card>
      </div>
      <Card title="Saved backups">
        <Table
          rows={data?.backups}
          rowKey={(b) => b.name}
          empty="No backups yet."
          columns={[
            ["File", (b) => b.name],
            ["Created", (b) => b.created.slice(0, 16).replace("T", " ")],
            ["Size", (b) => `${b.size_kb} KB`, "num"],
            [
              "",
              (b) => (
                <span className="row">
                  <a className="button" href={`/api/admin/backups/${encodeURIComponent(b.name)}`} download>
                    Download
                  </a>
                  {data.email_to && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        run(
                          () => api.post(`/admin/backups/${encodeURIComponent(b.name)}/email`),
                          `Sent to ${data.email_to}`,
                        )
                      }
                    >
                      E-mail
                    </button>
                  )}
                </span>
              ),
            ],
          ]}
        />
        {data && !data.email_to && (
          <p className="muted">
            E-mail delivery is off. Set the SPT_SMTP_* and SPT_BACKUP_EMAIL_TO variables to enable it (see README).
          </p>
        )}
      </Card>
    </>
  );

  const restore = (
    <Card>
      <Note kind="warning">
        Restoring replaces ALL current data. A safety backup of the current data is taken first.
      </Note>
      <Form
        onSubmit={async (values) => {
          const body = new FormData();
          body.append("confirm", values.confirm);
          body.append("file", values.file);
          return run(async () => {
            const result = await api.post("/admin/restore", body);
            toast(
              `Restore complete (${result.rows} rows). Safety backup: ${result.safety_backup}. Please log in again.`,
            );
            await signOut();
          });
        }}
      >
        <Field label="Backup file (.db or .xlsx)" name="file" type="file" accept=".db,.xlsx" required />
        <Field label="Type RESTORE to confirm" name="confirm" pattern="RESTORE" required />
        <button className="danger">Restore</button>
      </Form>
    </Card>
  );

  const encryption = key && (
    <Card>
      <p>
        Full Aadhaar numbers are encrypted with this key. <b>Database backups do not contain the key</b>, so keep a copy
        of it somewhere safe and separate (e.g. a USB drive in the office safe).
      </p>
      <p>
        Key file: <code>{key.path}</code>
      </p>
      {key.exists ? (
        <>
          <p>
            Key ID: <code>{key.key_id}</code>
          </p>
          <Check
            label="I understand this file must be stored securely"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
          />
          {agreed && (
            <a className="button" href="/api/admin/key/download" download>
              Download key file
            </a>
          )}
        </>
      ) : (
        <p className="muted">The key is created the first time a full Aadhaar number is saved.</p>
      )}
    </Card>
  );

  return (
    <Page
      title="Backup & restore"
      hint={
        data &&
        `Automatic backups run every ${data.interval_days} days while the app is running; the latest ${data.keep} are kept.`
      }
    >
      <Tabs tabs={{ Backup: backup, Restore: restore, "Encryption key": encryption }} />
    </Page>
  );
}

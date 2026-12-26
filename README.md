# School Fee Tracker

React + FastAPI + SQLite. A rewrite of the Streamlit app with the same database schema.

## Run it on Windows with Docker

Needs [Git](https://git-scm.com/download/win) and [Docker Desktop](https://www.docker.com/products/docker-desktop/). In Docker Desktop, turn on
**Settings → General → Start Docker Desktop when you sign in**.

**1. Put this code on the `master` branch of your GitHub repository**, then clone it on the school computer:

```powershell
git clone https://github.com/<you>/<repo>.git school-payment-tracker
cd school-payment-tracker
```

**2. Before the first deploy, copy your existing data into the clone** (stop the old Streamlit app first):

| From the old project | To the clone |
|---|---|
| `src\data_store\database.db` | `backend\data_store\database.db` |
| `src\secrets\identifier.key`, if you have one | `backend\secrets\identifier.key` |

Neither file is ever committed to GitHub. They are imported once, into the Docker volume. After that the volume is the live copy.

**3. Deploy, trust the certificate, and start the agent:**

```powershell
powershell -ExecutionPolicy Bypass -File deploy\deploy.ps1
certutil -user -addstore Root school-ca.crt
powershell -ExecutionPolicy Bypass -File deploy\deploy.ps1 -Action install
```

Open <https://localhost:8443>. Your existing usernames and passwords work.

`-Action install` creates a Windows task that starts the app and the update agent each time you log in
(`launch-at-startup-windows.bat` does the same).

### Build the image by hand

`deploy.ps1` does this for you. To build without deploying:

```powershell
docker build -t school-fee-tracker:latest .
```

### Updates

Push to `master`, then in the app: **Admin → Updates → Check for updates → Back up and update now**.

The agent builds the new image while the old version keeps running, stops it, backs up the database, and starts
the new one. If the new version does not start, the previous container, code and database are put back.
The same from a terminal: `deploy\deploy.ps1 -Action update`.

Don't edit program files on the school computer; the update stops if you do.

### Backups

The live database is inside the Docker volume `school-fee-tracker-data`. **Removing the volume, or resetting or uninstalling Docker Desktop, deletes it.**
The agent copies backups to `host-backups\` every hour (`backup.bat` does it on demand). Copy that folder to
another disk or cloud drive too.

Keep a separate copy of the keys, apart from the database backups (without `identifier.key`, stored Aadhaar
numbers cannot be read):

```powershell
docker cp school-fee-tracker:/data/secrets D:\keys-copy
```

### Other computers on the school network

Copy `school-ca.crt` to each one, trust it with the `certutil` command above, and open
`https://<computer-name>:8443`. If they cannot connect, allow the port in Windows Firewall (as administrator):

```powershell
New-NetFirewallRule -DisplayName "School Fee Tracker" -Direction Inbound -Protocol TCP -LocalPort 8443 -Action Allow
```

## Develop in VS Code

Needs Python 3.10+ and Node 20.19+ or 22.12+. The virtual environment is `.school`. Open the folder, choose **Start app (FastAPI + React)** in
Run and Debug, and press F5. It installs what is missing and starts both over HTTPS
(UI on <https://localhost:5173>, API on 8443). The browser warns about the certificate until you trust
`backend/secrets/tls/ca.crt`.

This uses `backend/data_store/database.db`, not the Docker volume. Without Docker, `run.bat` or `./run.sh`
serves the built app on 8443; update that copy with `git pull`.

Tests: `pip install -r backend/requirements-dev.txt`, then `cd backend && python -m pytest`.

## Layout

```
backend/
  api/routes/        HTTP endpoints
  queries/           all database queries, one file per area (students, fees, payments, dashboard, ...)
  data_management/   tables, business rules, migrations
  updater.py         the app's side of on-demand updates
  run.py             starts the HTTPS server
frontend/src/        React pages, one CSS file
deploy/deploy.ps1    build, deploy, update, roll back (Windows + Docker)
Dockerfile
```

## Sign-in and security

- Passwords are hashed with Argon2id. Old bcrypt hashes are upgraded at each user's next login.
- Sessions are signed, HttpOnly, Secure cookies (12 hours). Five wrong passwords lock sign-in for 5 minutes.
- Roles work as before: billers cannot change tuition, void receipts, delete students or open admin pages.

### Google sign-in (placeholder)

The button is shown disabled and `/api/auth/google/login` and `/callback` answer 501. To finish it, implement
those two routes in `backend/api/routes/auth.py`. The settings `SPT_GOOGLE_CLIENT_ID`,
`SPT_GOOGLE_CLIENT_SECRET` and `SPT_GOOGLE_ALLOWED_DOMAIN` are already read.

## Settings

Put `NAME=value` lines in `deploy\app.env` and redeploy. Examples: `SPT_SESSION_HOURS`, and for e-mailed
backups `SPT_SMTP_HOST`, `SPT_SMTP_PORT`, `SPT_SMTP_USER`, `SPT_SMTP_PASSWORD`, `SPT_BACKUP_EMAIL_TO`.
To use another port: `deploy.ps1 -Port 9443` (pass the same to `-Action install`).

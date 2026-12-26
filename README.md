# School Fee Tracker

React + FastAPI + SQLite. A rewrite of the Streamlit app with the same database schema.

## Scan an ID card

**Students → Add student → Scan student's ID card**, or **Scan parent's ID card** in the guardian fields. Choose a
photo of an Aadhaar card (front, or front and back together). The form fills in for you to check; nothing is saved
until you press the save button.

| Read from the card | Goes to |
|---|---|
| Name, date of birth, Aadhaar number | the student |
| S/O, D/O, C/O name | guardian name |
| Parent's own card: name, year of birth, mobile | the guardian |
| Address, gender | shown only (the database has no field for them) |

The reader is [RapidOCR](https://github.com/RapidAI/RapidOCR) (PaddleOCR models, Apache 2.0) on ONNX Runtime. It
runs on the CPU, works without internet, and the picture is not kept. It reads the **English** text only.
Use a flat, sharp, well-lit photo. It was built against made-up sample cards, so always compare with the real card.
On Windows without Docker, it needs the
[Microsoft Visual C++ Redistributable](https://aka.ms/vs/17/release/vc_redist.x64.exe).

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

Neither file is ever committed to GitHub. They are imported once, on the first deploy. After that the copy in the
data folder (below) is the live one.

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

### Where the data is

The database and its backups are in a normal folder next to the project:

```
S:\git_repo\school-payment-tracker-data\
  database.db     the live database of the Docker app
  backups\        weekly, manual and pre-update copies
```

To use another folder, run `deploy\deploy.ps1 -DataDir D:\school-data` once; it is remembered, and the current
data is copied there. It must be a local disk, not a network share. Don't open `database.db` in another program
while the app is running; open a copy.

The folder survives removing the container, the image or Docker itself. It does not survive a failed disk, so copy
`backups\` to another disk or cloud drive. `backup.bat` takes a backup at once.

The keys and HTTPS certificates stay in the Docker volume `school-fee-tracker-data`. **Removing that volume,
or resetting or uninstalling Docker Desktop, deletes them.** Keep a separate copy of the keys, apart from the database backups (without `identifier.key`, stored Aadhaar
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

This uses `backend/data_store/database.db`, not the Docker app's data folder. Without Docker, `run.bat` or `./run.sh`
serves the built app on 8443; update that copy with `git pull`.

Tests: `pip install -r backend/requirements-dev.txt`, then `cd backend && python -m pytest`.

## Lint and format

```bat
python scripts\lint.py          & REM check (ruff, ESLint, Prettier)
python scripts\lint.py --fix    & REM fix and format
```

In VS Code: **Terminal → Run Task → lint**. GitHub runs lint, tests and the UI build on each push
(`.github/workflows/check.yml`). The school computer updates from `master`, so wait for a green check.

## Layout

```
backend/
  api/routes/        HTTP endpoints
  queries/           all database queries, one file per area (students, fees, payments, dashboard, ...)
  data_management/   tables, business rules, migrations
  ocr/               ID card reading: engine.py (OCR), id_card.py (picks out the fields)
  updater.py         the app's side of on-demand updates
  run.py             starts the HTTPS server
frontend/src/        React pages (large ones are folders: pages/students, pages/billing), one CSS file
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

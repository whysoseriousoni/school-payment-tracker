"""
Small commands that deploy/deploy.ps1 runs inside the container.

    health               exit 0 when the web server answers
    backup <label>       copy the database to the backups folder and print the path
    restore <file>       put a backup back (only while the app is stopped)
    put-status <file>    publish the deploy status that the Updates page shows
    take-request         print the pending request from the Updates page, if any
    clear-request
"""

import os
import shutil
import sqlite3
import ssl
import sys
import urllib.request

from config import settings


def health() -> int:
    context = ssl.create_default_context(cafile=str(settings.SECRETS_DIR / "tls" / "ca.crt"))
    try:
        with urllib.request.urlopen(
            f"https://localhost:{settings.PORT}/api/auth/status", context=context, timeout=5
        ) as response:
            return 0 if response.status == 200 else 1
    except OSError as error:
        print(error)
        return 1


def backup(label: str) -> int:
    if settings.DB_PATH.exists():
        from backup_and_restore.service import create_backup

        print(create_backup(label))
    return 0


def restore(path: str) -> int:
    source, target = sqlite3.connect(f"file:{path}?mode=ro", uri=True), sqlite3.connect(settings.DB_PATH)
    try:
        with target:
            source.backup(target)
    finally:
        source.close()
        target.close()
    return 0


def put_status(path: str) -> int:
    import updater

    settings.DATA_DIR.mkdir(parents=True, exist_ok=True)
    target = settings.DATA_DIR / updater.STATUS_FILE
    shutil.copyfile(path, f"{target}.tmp")  # a new file time: the agent's heartbeat, on the container's clock
    os.replace(f"{target}.tmp", target)
    return 0


def take_request() -> int:
    import updater

    path = settings.DATA_DIR / updater.REQUEST_FILE
    if path.exists():
        print(path.read_text(encoding="utf-8"))
    return 0


def clear_request() -> int:
    import updater

    (settings.DATA_DIR / updater.REQUEST_FILE).unlink(missing_ok=True)
    return 0


COMMANDS = {
    "health": health,
    "backup": backup,
    "restore": restore,
    "put-status": put_status,
    "take-request": take_request,
    "clear-request": clear_request,
}

if __name__ == "__main__":
    sys.exit(COMMANDS[sys.argv[1]](*sys.argv[2:]))

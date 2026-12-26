"""
On-demand updates for the Docker deployment.

A container cannot rebuild itself, so the app and the host script
(deploy/deploy.ps1 -Action watch) talk through two files in the data folder:

    update_request.json   written here: "check" or "update"
    host_status.json      written by the host: versions, progress and result

The host does the work: fetch `master`, build, back up the database, swap the
container and roll back if the new version does not start.
"""

import json
import os
import time
import uuid
from collections.abc import Callable
from pathlib import Path

from config import settings

REQUEST_FILE = "update_request.json"
STATUS_FILE = "host_status.json"
STALE_SECONDS = 90
CHECK_WAIT_SECONDS = 45


class UpdateError(RuntimeError):
    """The message is safe to show to an administrator."""


def in_container() -> bool:
    return os.environ.get("SPT_DEPLOY") == "container"


def _read(name: str) -> dict:
    try:
        return json.loads((settings.DATA_DIR / name).read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return {}


def _ask_host(action: str) -> str:
    request_id = uuid.uuid4().hex
    settings.DATA_DIR.mkdir(parents=True, exist_ok=True)
    temporary = settings.DATA_DIR / (REQUEST_FILE + ".tmp")
    temporary.write_text(json.dumps({"id": request_id, "action": action}), encoding="utf-8")
    os.replace(temporary, settings.DATA_DIR / REQUEST_FILE)
    return request_id


def _agent_running() -> bool:
    try:
        return time.time() - (settings.DATA_DIR / STATUS_FILE).stat().st_mtime < STALE_SECONDS
    except OSError:
        return False


def _update_pending() -> bool:
    return _read(REQUEST_FILE).get("action") == "update"


def version() -> dict:
    state = _read(STATUS_FILE)
    last = state.get("last_update") or {}
    if _update_pending():
        last = {"phase": "requested", "message": "Waiting for the update agent."}
    return {"current": state.get("current"), "last_update": last}


def status(fetch: bool = False) -> dict:
    """What is installed, what is on GitHub, and anything that blocks an update."""
    if fetch and _agent_running():
        wanted = _ask_host("check")
        deadline = time.time() + CHECK_WAIT_SECONDS
        while time.time() < deadline and _read(STATUS_FILE).get("answered") != wanted:
            time.sleep(1)
    state = _read(STATUS_FILE)
    result = {
        **version(),
        "branch": state.get("branch", "master"),
        "remote": state.get("remote"),
        "latest": state.get("latest"),
        "behind": state.get("behind", 0),
        "commits": state.get("commits") or [],
        "problem": state.get("problem"),
    }
    if not in_container():
        result["problem"] = "Updates work in the Docker deployment (deploy\\deploy.ps1). Here, use git pull."
    elif not _agent_running() and result["last_update"].get("phase") not in ("requested", "running"):
        result["problem"] = (
            "The update agent is not running on the host computer. "
            "Start it with: deploy\\deploy.ps1 -Action watch"
        )
    return result


def request_update(backup: Callable[[str], Path]) -> dict:
    if _update_pending():
        raise UpdateError("An update is already in progress.")
    current = status(fetch=True)
    if current["problem"]:
        raise UpdateError(current["problem"])
    if not current["behind"]:
        raise UpdateError("The application is already up to date.")
    saved = backup("pre_update")  # a copy before anything changes; the host takes another at switch-over
    _ask_host("update")
    return {"backup": saved.name}

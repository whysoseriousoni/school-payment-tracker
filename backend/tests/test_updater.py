"""The app's side of the update protocol. deploy/deploy.ps1 is the other side."""

import json
import os
import time

import pytest

import updater
from config import settings


@pytest.fixture
def host(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", tmp_path)
    monkeypatch.setenv("SPT_DEPLOY", "container")

    def publish(age=0, **state):
        path = tmp_path / updater.STATUS_FILE
        path.write_text(json.dumps(state), encoding="utf-8")
        os.utime(path, (time.time() - age, time.time() - age))

    return publish


def _backup(tmp_path):
    return lambda label: tmp_path / f"{label}.db"


def test_request_is_written_for_the_host(host, tmp_path, monkeypatch):
    monkeypatch.setattr(updater, "CHECK_WAIT_SECONDS", 0)
    host(behind=2)
    assert updater.request_update(_backup(tmp_path))["backup"] == "pre_update.db"
    assert json.loads((tmp_path / updater.REQUEST_FILE).read_text())["action"] == "update"
    assert updater.version()["last_update"]["phase"] == "requested"
    with pytest.raises(updater.UpdateError, match="already in progress"):
        updater.request_update(_backup(tmp_path))


@pytest.mark.parametrize(
    "state,message",
    [
        ({"behind": 0}, "up to date"),
        ({"behind": 1, "problem": "Program files were edited."}, "edited"),
        ({"behind": 1, "age": 600}, "agent is not running"),
    ],
)
def test_refusals(host, tmp_path, monkeypatch, state, message):
    monkeypatch.setattr(updater, "CHECK_WAIT_SECONDS", 0)
    host(**state)
    with pytest.raises(updater.UpdateError, match=message):
        updater.request_update(_backup(tmp_path))


def test_outside_a_container_updates_are_off(host, monkeypatch):
    host(behind=1)
    monkeypatch.delenv("SPT_DEPLOY")
    assert "Docker" in updater.status()["problem"]

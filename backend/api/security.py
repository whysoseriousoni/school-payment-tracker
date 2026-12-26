"""
Signed session cookie, role checks and login throttling.

The cookie holds user id, expiry and a short digest of the password hash, signed
with a key kept in secrets/session.key. Every request re-reads the account, so
deactivating a user or changing a password ends their sessions at once.
"""

import base64
import hashlib
import hmac
import json
import secrets
import time

from fastapi import Depends, HTTPException, Request, Response

from config import settings
from data_management.dto.user import UserRead
from data_management.services import auth_service

COOKIE = "spt_session"
MAX_FAILURES, LOCK_SECONDS = 5, 300

_revoked: dict[str, float] = {}  # logged-out session ids
_failures: dict[str, list[float]] = {}


def _secret() -> bytes:
    path = settings.SECRETS_DIR / "session.key"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(secrets.token_hex(32), encoding="ascii")
        path.chmod(0o600)
    return bytes.fromhex(path.read_text(encoding="ascii").strip())


def _sign(body: str) -> str:
    return hmac.new(_secret(), body.encode("ascii"), hashlib.sha256).hexdigest()


def _password_version(password_hash: str) -> str:
    return hashlib.sha256(password_hash.encode("ascii")).hexdigest()[:16]


def start_session(response: Response, user_id: int) -> None:
    account = auth_service.get_account(user_id)
    lifetime = settings.SESSION_HOURS * 3600
    payload = {
        "uid": user_id,
        "exp": int(time.time()) + lifetime,
        "jti": secrets.token_hex(8),
        "pv": _password_version(account.password_hash),
    }
    body = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()
    response.set_cookie(
        COOKIE,
        f"{body}.{_sign(body)}",
        max_age=lifetime,
        httponly=True,
        secure=True,
        samesite="lax",
        path="/",
    )


def _payload(request: Request) -> dict:
    token = request.cookies.get(COOKIE, "")
    body, _, signature = token.partition(".")
    if not body or not hmac.compare_digest(signature, _sign(body)):
        return {}
    payload = json.loads(base64.urlsafe_b64decode(body))
    return payload if payload["exp"] > time.time() and payload["jti"] not in _revoked else {}


def end_session(request: Request, response: Response) -> None:
    payload = _payload(request)
    if payload:
        _revoked[payload["jti"]] = payload["exp"]
    for jti, expiry in list(_revoked.items()):
        if expiry < time.time():
            _revoked.pop(jti, None)
    response.delete_cookie(COOKIE, path="/", secure=True, httponly=True, samesite="lax")


def optional_user(request: Request):
    payload = _payload(request)
    if not payload:
        return None
    account = auth_service.get_account(payload["uid"])
    if account is None or not account.is_active or _password_version(account.password_hash) != payload["pv"]:
        return None
    return UserRead.model_validate(account)


def current_user(user=Depends(optional_user)) -> UserRead:
    if user is None:
        raise HTTPException(401, "Please log in.")
    return user


def admin_user(user: UserRead = Depends(current_user)) -> UserRead:
    require_admin(user)
    return user


def require_admin(user: UserRead) -> None:
    if not user.is_admin:
        raise HTTPException(403, "This action is only available to administrators.")


# ---------- login throttling ----------


def check_throttle(key: str) -> None:
    recent = [t for t in _failures.get(key, []) if time.time() - t < LOCK_SECONDS]
    _failures[key] = recent
    if len(recent) >= MAX_FAILURES:
        raise HTTPException(429, "Too many failed attempts. Try again in a few minutes.")


def record_login(key: str, success: bool) -> None:
    if success:
        _failures.pop(key, None)
    else:
        _failures.setdefault(key, []).append(time.time())

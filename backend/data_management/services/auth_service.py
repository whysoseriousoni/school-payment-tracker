"""
Accounts and password checks.

New passwords are hashed with Argon2id (memory-hard, per-password salt).
Accounts created by the Streamlit version still hold bcrypt hashes: they keep
working and are re-hashed to Argon2id at the next successful login, so the
`app_user` table needs no change. Plain passwords are never stored or logged.
"""
from typing import List, Optional

import bcrypt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from data_management.dao import AppUser
from data_management.dto.user import PasswordChange, UserCreate, UserRead
from data_management.services.errors import BusinessRuleError, NotFoundError
from data_management.sql_manager import session_scope
from helper.clock import now_ist
from helper.logger import get_logger
from queries import users as repo
from statics import UserRole

logger = get_logger(__name__)

_hasher = PasswordHasher()  # Argon2id, RFC 9106 low-memory profile (64 MiB, 3 passes)
# Spend similar time for unknown users so response time does not reveal valid usernames.
_DUMMY_HASH = _hasher.hash("not-a-real-password")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        if password_hash.startswith("$2"):  # legacy bcrypt
            return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("ascii"))
        return _hasher.verify(password_hash, password)
    except (ValueError, VerificationError, InvalidHashError):
        return False


def needs_rehash(password_hash: str) -> bool:
    return password_hash.startswith("$2") or _hasher.check_needs_rehash(password_hash)


def needs_first_admin() -> bool:
    with session_scope() as session:
        return repo.active_admin(session) is None


def authenticate(username: str, password: str) -> Optional[UserRead]:
    with session_scope() as session:
        user = repo.by_username(session, username or "")
        if user is None or not user.is_active:
            verify_password(password or "", _DUMMY_HASH)
            logger.info("Failed login for %r", username)
            return None
        if not verify_password(password or "", user.password_hash):
            logger.info("Failed login for %r", username)
            return None
        if needs_rehash(user.password_hash):
            user.password_hash = hash_password(password)
            logger.info("Upgraded the password hash of %s to Argon2id", user.username)
        user.last_login_on = now_ist()
        session.add(user)
        session.flush()
        logger.info("User %s logged in", user.username)
        return UserRead.model_validate(user)


def get_account(user_id: int) -> Optional[AppUser]:
    with session_scope() as session:
        return session.get(AppUser, user_id)


def create_user(data: UserCreate) -> UserRead:
    with session_scope() as session:
        if repo.by_username(session, data.username):
            raise BusinessRuleError(f"Username '{data.username}' is already taken")
        user = AppUser(username=data.username, password_hash=hash_password(data.password), role=data.role)
        session.add(user)
        session.flush()
        logger.info("Created user %s (%s)", user.username, user.role)
        return UserRead.model_validate(user)


def create_first_admin(data: UserCreate) -> UserRead:
    if not needs_first_admin():
        raise BusinessRuleError("An administrator already exists")
    if data.role != UserRole.ADMIN.value:
        raise BusinessRuleError("The first account must be an administrator")
    return create_user(data)


def list_users() -> List[UserRead]:
    with session_scope() as session:
        return [UserRead.model_validate(user) for user in repo.list_all(session)]


def change_password(data: PasswordChange) -> None:
    with session_scope() as session:
        user = session.get(AppUser, data.user_id)
        if user is None:
            raise NotFoundError("User not found")
        user.password_hash = hash_password(data.new_password)
        session.add(user)


def set_active(user_id: int, active: bool, acting_user_id: int) -> None:
    with session_scope() as session:
        user = session.get(AppUser, user_id)
        if user is None:
            raise NotFoundError("User not found")
        if user_id == acting_user_id and not active:
            raise BusinessRuleError("You cannot deactivate your own account")
        if not active and user.role == UserRole.ADMIN.value:
            if repo.active_admin(session, excluding_id=user_id) is None:
                raise BusinessRuleError("At least one active administrator is required")
        user.is_active = active
        session.add(user)

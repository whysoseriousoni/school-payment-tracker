from sqlmodel import Session, select

from data_management.dao import AppUser
from statics import UserRole


def by_username(session: Session, username: str) -> AppUser | None:
    return session.exec(select(AppUser).where(AppUser.username == username.strip().lower())).first()


def active_admin(session: Session, excluding_id: int | None = None) -> AppUser | None:
    query = select(AppUser).where(AppUser.role == UserRole.ADMIN.value, AppUser.is_active == True)  # noqa: E712
    if excluding_id is not None:
        query = query.where(AppUser.id != excluding_id)
    return session.exec(query).first()


def list_all(session: Session) -> list[AppUser]:
    return list(session.exec(select(AppUser).order_by(AppUser.username)))

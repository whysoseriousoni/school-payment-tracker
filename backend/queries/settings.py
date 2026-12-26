from typing import Dict

from sqlmodel import Session, select

from data_management.dao import AppSetting


def all_settings(session: Session) -> Dict[str, str]:
    return {row.key: row.value for row in session.exec(select(AppSetting))}

from sqlalchemy import text, update
from sqlmodel import Session, select

from data_management.dao import StudentGuardian

_LIST_SQL = """
SELECT g.id, g.name, g.mobile_number, g.year_of_birth,
       GROUP_CONCAT(s.name || ' (' || sg.relation_type || ')', ', ') AS students
  FROM guardian g
  LEFT JOIN student_guardian sg ON sg.guardian_id = g.id
  LEFT JOIN student s ON s.id = sg.student_id
 WHERE (:text IS NULL OR g.name LIKE '%' || :text || '%' OR g.mobile_number LIKE '%' || :text || '%')
 GROUP BY g.id
 ORDER BY g.name
 LIMIT 500
"""


def search(session: Session, search_text: str | None) -> list[dict]:
    return [dict(row) for row in session.execute(text(_LIST_SQL), {"text": search_text}).mappings()]


def is_linked(session: Session, guardian_id: int) -> bool:
    return (
        session.exec(select(StudentGuardian).where(StudentGuardian.guardian_id == guardian_id)).first()
        is not None
    )


def link_between(session: Session, student_id: int, guardian_id: int) -> StudentGuardian | None:
    return session.exec(
        select(StudentGuardian).where(
            StudentGuardian.student_id == student_id, StudentGuardian.guardian_id == guardian_id
        )
    ).first()


def primary_link(session: Session, student_id: int) -> StudentGuardian | None:
    return session.exec(
        select(StudentGuardian).where(
            StudentGuardian.student_id == student_id, StudentGuardian.is_primary == True
        )
    ).first()  # noqa: E712


def any_link(session: Session, student_id: int) -> StudentGuardian | None:
    return session.exec(select(StudentGuardian).where(StudentGuardian.student_id == student_id)).first()


def clear_primary(session: Session, student_id: int) -> None:
    session.execute(
        update(StudentGuardian).where(StudentGuardian.student_id == student_id).values(is_primary=False)
    )
    session.flush()

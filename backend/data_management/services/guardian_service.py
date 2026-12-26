"""Guardians and their links to students (one guardian -> many students)."""
from typing import List, Optional

from sqlmodel import Session

from data_management.dao import Guardian, Student, StudentGuardian
from data_management.dto.guardian import GuardianCreate, GuardianLinkInput, GuardianRead, GuardianUpdate
from data_management.services.errors import BusinessRuleError, NotFoundError
from data_management.sql_manager import session_scope
from queries import guardians as repo

def _read(row: dict) -> GuardianRead:
    students = row.pop("students")
    return GuardianRead(**row, students=students.split(", ") if students else [])


def list_guardians(search_text: Optional[str] = None) -> List[GuardianRead]:
    with session_scope() as session:
        rows = repo.search(session, (search_text or "").strip() or None)
        return [_read(row) for row in rows]


def create_guardian(data: GuardianCreate) -> GuardianRead:
    with session_scope() as session:
        guardian = Guardian(**data.model_dump())
        session.add(guardian)
        session.flush()
        return GuardianRead.model_validate(guardian)


def update_guardian(guardian_id: int, data: GuardianUpdate) -> None:
    with session_scope() as session:
        guardian = session.get(Guardian, guardian_id)
        if guardian is None:
            raise NotFoundError("Guardian not found")
        for field, value in data.model_dump().items():
            setattr(guardian, field, value)
        session.add(guardian)


def delete_guardian(guardian_id: int) -> None:
    with session_scope() as session:
        guardian = session.get(Guardian, guardian_id)
        if guardian is None:
            raise NotFoundError("Guardian not found")
        if repo.is_linked(session, guardian_id):
            raise BusinessRuleError("Unlink this guardian from all students before deleting")
        session.delete(guardian)


def link_in_session(session: Session, student_id: int, link: GuardianLinkInput) -> StudentGuardian:
    if session.get(Student, student_id) is None:
        raise NotFoundError("Student not found")
    if link.guardian_id is not None:
        if session.get(Guardian, link.guardian_id) is None:
            raise NotFoundError("Guardian not found")
        guardian_id = link.guardian_id
    else:
        guardian = Guardian(**link.new_guardian.model_dump())
        session.add(guardian)
        session.flush()
        guardian_id = guardian.id

    if repo.link_between(session, student_id, guardian_id):
        raise BusinessRuleError("This guardian is already linked to the student")

    has_primary = repo.primary_link(session, student_id)
    make_primary = link.is_primary or has_primary is None
    if make_primary and has_primary:
        repo.clear_primary(session, student_id)
    row = StudentGuardian(student_id=student_id, guardian_id=guardian_id,
                          relation_type=link.relation_type, is_primary=make_primary)
    session.add(row)
    session.flush()
    return row


def link_guardian(student_id: int, link: GuardianLinkInput) -> None:
    with session_scope() as session:
        link_in_session(session, student_id, link)


def set_primary(link_id: int) -> None:
    with session_scope() as session:
        row = session.get(StudentGuardian, link_id)
        if row is None:
            raise NotFoundError("Link not found")
        repo.clear_primary(session, row.student_id)
        row.is_primary = True
        session.add(row)


def unlink(link_id: int) -> None:
    with session_scope() as session:
        row = session.get(StudentGuardian, link_id)
        if row is None:
            raise NotFoundError("Link not found")
        student_id, was_primary = row.student_id, row.is_primary
        session.delete(row)
        session.flush()
        if was_primary:
            replacement = repo.any_link(session, student_id)
            if replacement:
                replacement.is_primary = True
                session.add(replacement)

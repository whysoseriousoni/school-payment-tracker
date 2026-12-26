"""Students, enrollments, identifiers and guardians."""
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException

from api.security import admin_user, current_user, require_admin
from data_management.dto.common import DTO
from data_management.dto.guardian import GuardianCreate, GuardianLinkInput, GuardianUpdate
from data_management.dto.student import (
    EnrollmentInput,
    EnrollmentUpdate,
    IdentifierInput,
    StudentCreate,
    StudentLeaving,
    StudentSearch,
    StudentUpdate,
)
from data_management.dto.user import UserRead
from data_management.services import fee_service, guardian_service, student_service
from statics import FeeType

router = APIRouter(tags=["students"], dependencies=[Depends(current_user)])


class ClassChange(DTO):
    student_class: str


class DeleteConfirmation(DTO):
    admission_no: str


class RollNumbers(DTO):
    academic_year_id: int
    student_class: str
    section: str
    only_missing: bool = True


@router.get("/students")
def search(criteria: StudentSearch = Depends()):
    return student_service.search_students(criteria)


@router.get("/students/lookup")
def lookup(value: str):
    profile = student_service.find_by_id_or_admission_no(value)
    if profile is None:
        raise HTTPException(404, f"No student found for '{value.strip()}'.")
    return profile


@router.get("/students/{student_id}")
def profile(student_id: int):
    return student_service.get_profile(student_id)


@router.post("/students")
def create(data: StudentCreate):
    created = student_service.create_student(data)
    ledger = fee_service.get_ledger(created.enrollments[0].enrollment_id)
    return {"student": created, "has_tuition": any(d.fee_type == FeeType.TUITION.value for d in ledger)}


@router.put("/students/{student_id}")
def update(student_id: int, data: StudentUpdate):
    return student_service.update_student(student_id, data)


@router.delete("/students/{student_id}", dependencies=[Depends(admin_user)])
def delete(student_id: int, data: DeleteConfirmation):
    if data.admission_no != student_service.get_profile(student_id).admission_no:
        raise HTTPException(409, "The admission number does not match.")
    student_service.delete_student(student_id)
    return {}


@router.put("/students/{student_id}/identifier")
def save_identifier(student_id: int, data: IdentifierInput):
    student_service.update_identifier(student_id, data)
    return {}


@router.post("/students/{student_id}/identifier/reveal")
def reveal_identifier(student_id: int, user: UserRead = Depends(admin_user)):
    return {"number": student_service.reveal_identifier(student_id, user.username)}


@router.post("/students/{student_id}/enrollments")
def enroll(student_id: int, data: EnrollmentInput):
    return student_service.enroll_existing_student(student_id, data.academic_year_id, data.student_class,
                                                   data.section, data.roll_no)


@router.put("/enrollments/{enrollment_id}")
def update_enrollment(enrollment_id: int, data: EnrollmentUpdate):
    student_service.update_enrollment(enrollment_id, data)
    return {}


@router.post("/enrollments/{enrollment_id}/class", dependencies=[Depends(admin_user)])
def change_class(enrollment_id: int, data: ClassChange):
    student_service.change_class(enrollment_id, data.student_class)
    return {}


@router.post("/students/{student_id}/leave")
def leave(student_id: int, data: StudentLeaving):
    return student_service.mark_left(student_id, data)


@router.post("/students/{student_id}/reactivate")
def reactivate(student_id: int):
    student_service.reactivate(student_id)
    return {}


@router.post("/roll-numbers")
def roll_numbers(data: RollNumbers, user: UserRead = Depends(current_user)):
    if not data.only_missing:
        require_admin(user)
    count = student_service.auto_assign_roll_numbers(data.academic_year_id, data.student_class, data.section,
                                                     data.only_missing)
    return {"assigned": count}


# ---------- guardians ----------

@router.get("/guardians")
def guardians(search: Optional[str] = None):
    return guardian_service.list_guardians(search)


@router.post("/guardians")
def add_guardian(data: GuardianCreate):
    return guardian_service.create_guardian(data)


@router.put("/guardians/{guardian_id}")
def edit_guardian(guardian_id: int, data: GuardianUpdate):
    guardian_service.update_guardian(guardian_id, data)
    return {}


@router.delete("/guardians/{guardian_id}")
def remove_guardian(guardian_id: int):
    guardian_service.delete_guardian(guardian_id)
    return {}


@router.post("/students/{student_id}/guardians")
def link_guardian(student_id: int, data: GuardianLinkInput):
    guardian_service.link_guardian(student_id, data)
    return {}


@router.post("/guardian-links/{link_id}/primary")
def primary_guardian(link_id: int):
    guardian_service.set_primary(link_id)
    return {}


@router.delete("/guardian-links/{link_id}")
def unlink_guardian(link_id: int):
    guardian_service.unlink(link_id)
    return {}

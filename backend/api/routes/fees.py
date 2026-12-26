"""Fee plans, payment milestones and bulk assignment (administrators)."""
from typing import List, Optional

from fastapi import APIRouter, Depends

from api.security import admin_user, current_user
from data_management.dto.common import DTO
from data_management.dto.fee import FeeAssignment, FeePlanInput, MilestoneSet, fee_type_label
from data_management.services import fee_service
from data_management.services.errors import ServiceError
from pydantic import Field, ValidationError

router = APIRouter(prefix="/fees", tags=["fees"], dependencies=[Depends(current_user)])
ADMIN = [Depends(admin_user)]


class AssignDefaults(DTO):
    academic_year_id: int
    student_class: Optional[str] = None


class BulkAssignment(DTO):
    enrollment_ids: List[int] = Field(min_length=1)
    fee_type: str
    fee_plan_id: Optional[int] = None
    custom_amount_paise: Optional[int] = None
    reason: Optional[str] = None


class CopyPlans(DTO):
    from_year_id: int
    to_year_id: int
    increase_percent: float = Field(default=0, ge=0, le=100)


@router.get("/plans")
def plans(academic_year_id: int, fee_type: Optional[str] = None, active_only: bool = False):
    return [{**p.model_dump(), "label": p.label, "fee_label": fee_type_label(p.fee_type)}
            for p in fee_service.list_plans(academic_year_id, fee_type, active_only)]


@router.post("/plans", dependencies=ADMIN)
def create_plan(data: FeePlanInput):
    return fee_service.save_plan(data)


@router.put("/plans/{plan_id}", dependencies=ADMIN)
def update_plan(plan_id: int, data: FeePlanInput):
    return fee_service.save_plan(data, plan_id)


@router.delete("/plans/{plan_id}", dependencies=ADMIN)
def delete_plan(plan_id: int):
    fee_service.delete_plan(plan_id)
    return {}


@router.get("/assignments", dependencies=ADMIN)
def assignments(academic_year_id: int, student_class: Optional[str] = None, section: Optional[str] = None,
                category: Optional[str] = None):
    return fee_service.assignment_rows(academic_year_id, student_class or None, section or None, category or None)


@router.post("/assign-defaults", dependencies=ADMIN)
def assign_defaults(data: AssignDefaults):
    return fee_service.assign_defaults(data.academic_year_id, data.student_class or None)


@router.post("/assign-bulk", dependencies=ADMIN)
def assign_bulk(data: BulkAssignment):
    done, failed = 0, []
    for enrollment_id in data.enrollment_ids:
        try:
            fee_service.assign(FeeAssignment(enrollment_id=enrollment_id,
                                             **data.model_dump(exclude={"enrollment_ids"})))
            done += 1
        except (ServiceError, ValidationError) as error:  # report per student, keep going
            text = "; ".join(e["msg"].removeprefix("Value error, ") for e in error.errors()) \
                if isinstance(error, ValidationError) else str(error)
            failed.append({"enrollment_id": enrollment_id, "error": text})
    return {"done": done, "failed": failed}


@router.get("/milestones")
def milestones(academic_year_id: int):
    return fee_service.get_milestones(academic_year_id)


@router.put("/milestones", dependencies=ADMIN)
def save_milestones(data: MilestoneSet):
    fee_service.save_milestones(data)
    return {}


@router.post("/copy", dependencies=ADMIN)
def copy_plans(data: CopyPlans):
    return {"copied": fee_service.copy_plans(data.from_year_id, data.to_year_id, data.increase_percent)}

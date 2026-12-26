"""A student's ledger, one-off fees, annual fee assignment and receipts."""

import threading
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse
from pydantic import Field

from api.security import admin_user, current_user, require_admin
from data_management.dto.common import DTO
from data_management.dto.fee import FeeAssignment, OneOffDueCreate
from data_management.dto.payment import PaymentCreate, VoidRequest
from data_management.dto.user import UserRead
from data_management.services import fee_service, payment_service
from helper import fee_rules
from helper.money import amount_in_words_inr
from reports.receipt import render_receipt_html
from statics import RECEIPT_SOFT_LIMIT, FeeType

router = APIRouter(tags=["billing"], dependencies=[Depends(current_user)])

# A double click or a retried request must not create a second receipt.
_issued: dict[tuple[int, str], tuple[str, int]] = {}
_issue_lock = threading.Lock()


class PaymentRequest(PaymentCreate):
    request_id: str = Field(min_length=8, max_length=64)


class VoidReason(DTO):
    reason: str


def _due(due, status) -> dict:
    if due.is_annual:
        overdue = fee_rules.overdue_amount(
            due.amount_due_paise, due.amount_paid_paise, status["expected_percent"]
        )
    else:
        overdue = due.balance_paise if due.created_on <= status["as_of"] else 0
    return {
        **due.model_dump(),
        "label": due.label,
        "status": due.status,
        "is_annual": due.is_annual,
        "overdue_paise": overdue,
    }


@router.get("/enrollments/{enrollment_id}/billing")
def billing(enrollment_id: int):
    status = fee_service.payment_status(enrollment_id)
    milestone = status["next_milestone"]
    return {
        **status,
        "next_milestone": {"due_date": milestone[0], "percent": milestone[1]} if milestone else None,
        "soft_limit": RECEIPT_SOFT_LIMIT,
        "dues": [_due(due, status) for due in fee_service.get_ledger(enrollment_id)],
        "receipt_list": payment_service.list_payments(enrollment_id=enrollment_id),
    }


@router.get("/amount-in-words")
def words(paise: int):
    return {"words": amount_in_words_inr(max(0, paise))}


@router.post("/fees/assign")
def assign(data: FeeAssignment, user: UserRead = Depends(current_user)):
    if data.fee_type == FeeType.TUITION.value:
        require_admin(user)
    return fee_service.assign(data)


@router.post("/enrollments/{enrollment_id}/remove-van")
def remove_van(enrollment_id: int):
    return fee_service.remove_van(enrollment_id)


@router.post("/dues")
def add_due(data: OneOffDueCreate):
    return fee_service.add_one_off_due(data)


@router.delete("/enrollments/{enrollment_id}/dues/{fee_due_id}")
def remove_due(enrollment_id: int, fee_due_id: int, user: UserRead = Depends(current_user)):
    due = next((d for d in fee_service.get_ledger(enrollment_id) if d.fee_due_id == fee_due_id), None)
    if due is None:
        raise HTTPException(404, "Fee not found")
    if due.is_annual:
        require_admin(user)
    fee_service.remove_due(fee_due_id)
    return {}


@router.get("/payments")
def payments(
    receipt_no: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    limit: int = 1000,
):
    if receipt_no and receipt_no.strip():
        found = payment_service.find_by_receipt_no(receipt_no)
        return [found] if found else []
    return payment_service.list_payments(date_from=date_from, date_to=date_to, limit=max(1, min(limit, 5000)))


@router.post("/payments")
def pay(data: PaymentRequest, user: UserRead = Depends(current_user)):
    key = (user.id, data.request_id)
    request = PaymentCreate(**data.model_dump(exclude={"request_id"}))
    with _issue_lock:
        if key in _issued:
            previous_body, payment_id = _issued[key]
            if previous_body != request.model_dump_json():
                raise HTTPException(409, "This request was already used. Reload the page and try again.")
            return payment_service.get_payment(payment_id)
        receipt = payment_service.create_payment(request, user.username)
        _issued[key] = (request.model_dump_json(), receipt.id)
    return receipt


@router.post("/payments/{payment_id}/void")
def void(payment_id: int, data: VoidReason, user: UserRead = Depends(admin_user)):
    return payment_service.void_payment(VoidRequest(payment_id=payment_id, reason=data.reason), user.username)


@router.get("/payments/{payment_id}/receipt", response_class=HTMLResponse)
def receipt(payment_id: int):
    return render_receipt_html(payment_service.get_payment(payment_id))

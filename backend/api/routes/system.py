"""On-demand application update from GitHub (administrators)."""

from fastapi import APIRouter, Depends, HTTPException

import updater
from api.security import admin_user, check_throttle, current_user, record_login
from backup_and_restore import service as backups
from data_management.dto.common import DTO
from data_management.dto.user import UserRead
from data_management.services import auth_service

router = APIRouter(prefix="/system", tags=["system"])


class ConfirmPassword(DTO):
    password: str


@router.get("/version", dependencies=[Depends(current_user)])
def version():
    return updater.version()


@router.get("/update", dependencies=[Depends(admin_user)])
def check(fetch: bool = False):
    return updater.status(fetch)


@router.post("/update")
def update(data: ConfirmPassword, user: UserRead = Depends(admin_user)):
    key = f"update|{user.id}"
    check_throttle(key)
    ok = auth_service.authenticate(user.username, data.password) is not None
    record_login(key, ok)
    if not ok:
        raise HTTPException(409, "The password is not correct.")
    try:
        return updater.request_update(backups.create_backup)
    except updater.UpdateError as error:
        raise HTTPException(409, str(error)) from error

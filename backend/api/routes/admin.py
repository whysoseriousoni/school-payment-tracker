"""Terms, school details, promotion, users, backup and restore."""

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from fastapi.responses import FileResponse

from api.security import COOKIE, admin_user, current_user
from backup_and_restore import service as backups
from config import settings
from data_management.dto.academic_year import AcademicYearCreate
from data_management.dto.common import DTO
from data_management.dto.promotion import PromotionRequest
from data_management.dto.user import PasswordChange, UserCreate, UserRead
from data_management.services import (
    academic_year_service,
    auth_service,
    identifier_crypto,
    promotion_service,
    settings_service,
)
from helper.clock import now_ist, today_ist
from statics import (
    CLASSES,
    FEE_TYPE_LABELS,
    GUARDIAN_TYPES,
    ONE_OFF_FEE_TYPES,
    PAYMENT_METHODS,
    SECTIONS,
    STUDENT_CATEGORY,
    StudentStatus,
)

router = APIRouter(tags=["admin"], dependencies=[Depends(current_user)])
admin = APIRouter(prefix="/admin", dependencies=[Depends(admin_user)])
MAX_UPLOAD_BYTES = 200 * 1024 * 1024


@router.get("/meta")
def meta():
    """Fixed lists and terms used by the forms."""
    return {
        "classes": CLASSES,
        "sections": SECTIONS,
        "categories": STUDENT_CATEGORY,
        "relations": GUARDIAN_TYPES,
        "methods": PAYMENT_METHODS,
        "statuses": [s.value for s in StudentStatus],
        "fee_types": {t.value: label for t, label in FEE_TYPE_LABELS.items()},
        "one_off_fee_types": [t.value for t in ONE_OFF_FEE_TYPES],
        "years": academic_year_service.list_years(),
        "today": today_ist(),
        "school": settings_service.get_settings(),
    }


# ---------- terms and school ----------


@admin.post("/years")
def create_year(data: AcademicYearCreate):
    return academic_year_service.create_year(data)


@admin.post("/years/{year_id}/current")
def set_current(year_id: int):
    academic_year_service.set_current_year(year_id)
    return {}


@admin.put("/school")
def save_school(values: dict[str, str]):
    if set(values) - set(settings_service.DEFAULTS):
        raise HTTPException(422, "Unknown setting")
    settings_service.save_settings(values)
    return {}


# ---------- promotion ----------


@admin.get("/promotion")
def candidates(from_year_id: int, student_class: str, section: str | None = None):
    return promotion_service.candidates(from_year_id, student_class, section or None)


@admin.post("/promotion")
def promote(request: PromotionRequest):
    return promotion_service.promote(request)


# ---------- users ----------


class NewPassword(DTO):
    new_password: str


class ActiveFlag(DTO):
    active: bool


@admin.get("/users")
def users():
    return auth_service.list_users()


@admin.post("/users")
def add_user(data: UserCreate):
    return auth_service.create_user(data)


@admin.post("/users/{user_id}/password")
def reset_password(user_id: int, data: NewPassword):
    auth_service.change_password(PasswordChange(user_id=user_id, new_password=data.new_password))
    return {}


@admin.post("/users/{user_id}/active")
def set_active(user_id: int, data: ActiveFlag, user: UserRead = Depends(admin_user)):
    auth_service.set_active(user_id, data.active, user.id)
    return {}


# ---------- backup and restore ----------


def _backup_path(name: str):
    item = next((b for b in backups.list_backups() if b.name == name), None)
    if item is None:  # only names that are really in the backup folder
        raise HTTPException(404, "Backup not found")
    return item.path


def _attachment(content: bytes, name: str, media_type: str = "application/octet-stream") -> Response:
    return Response(
        content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{name}"'}
    )


@admin.get("/backups")
def list_backups():
    return {
        "backups": [
            {"name": b.name, "size_kb": b.size_kb, "created": b.created} for b in backups.list_backups()[:15]
        ],
        "email_to": settings.BACKUP_EMAIL_TO if backups.email_configured() else None,
        "interval_days": settings.AUTO_BACKUP_INTERVAL_DAYS,
        "keep": settings.AUTO_BACKUP_KEEP,
    }


@admin.post("/backups")
def create_backup():
    return {"name": backups.create_backup("manual").name}


@admin.get("/backups/excel")
def excel_backup():
    return _attachment(
        backups.export_excel_backup(),
        f"school_backup_{now_ist():%Y%m%d_%H%M}.xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


@admin.get("/backups/{name}")
def download_backup(name: str):
    return FileResponse(_backup_path(name), filename=name)


@admin.post("/backups/{name}/email")
def email_backup(name: str):
    backups.send_backup_email([_backup_path(name)])
    return {}


@admin.post("/restore")
def restore(response: Response, confirm: str = Form(), file: UploadFile = File()):
    if confirm.strip() != "RESTORE":
        raise HTTPException(409, "Type RESTORE to confirm.")
    content = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "The file is too large.")
    excel = (file.filename or "").lower().endswith(".xlsx")
    result = (backups.restore_from_excel if excel else backups.restore_from_db_file)(content)
    academic_year_service.ensure_current_year()
    response.delete_cookie(COOKIE, path="/")  # accounts may differ now: log in again
    return {"rows": sum(result.rows.values()), "safety_backup": result.safety_backup.name}


@admin.get("/key")
def key_info():
    path = identifier_crypto.key_path()
    return {
        "path": str(path),
        "exists": path.exists(),
        "key_id": identifier_crypto.key_fingerprint() if path.exists() else None,
    }


@admin.get("/key/download")
def key_download():
    path = identifier_crypto.key_path()
    if not path.exists():
        raise HTTPException(404, "No key file yet")
    return _attachment(path.read_bytes(), "identifier.key")


router.include_router(admin)

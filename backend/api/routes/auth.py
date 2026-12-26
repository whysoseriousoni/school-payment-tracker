from fastapi import APIRouter, Depends, HTTPException, Request, Response

from api import security
from config import settings
from data_management.dto.common import DTO
from data_management.dto.user import PasswordChange, UserCreate, UserRead
from data_management.services import auth_service, settings_service
from statics import UserRole

router = APIRouter(prefix="/auth", tags=["auth"])


class Credentials(DTO):
    username: str
    password: str


class OwnPasswordChange(DTO):
    current_password: str
    new_password: str


def _google_configured() -> bool:
    return bool(settings.GOOGLE_CLIENT_ID and settings.GOOGLE_CLIENT_SECRET)


@router.get("/status")
def status(user=Depends(security.optional_user)):
    return {
        "user": user,
        "needs_setup": auth_service.needs_first_admin(),
        "school_name": settings_service.get_settings()[settings_service.SCHOOL_NAME],
        "google": {"configured": _google_configured(), "available": False},
    }


@router.post("/setup")
def first_admin(data: Credentials, response: Response) -> UserRead:
    user = auth_service.create_first_admin(
        UserCreate(username=data.username, password=data.password, role=UserRole.ADMIN.value)
    )
    security.start_session(response, user.id)
    return user


@router.post("/login")
def login(data: Credentials, request: Request, response: Response) -> UserRead:
    key = f"{request.client.host if request.client else '-'}|{data.username.lower()}"
    security.check_throttle(key)
    user = auth_service.authenticate(data.username, data.password)
    security.record_login(key, user is not None)
    if user is None:
        raise HTTPException(401, "Invalid username or password.")
    security.start_session(response, user.id)
    return user


@router.post("/logout")
def logout(request: Request, response: Response):
    security.end_session(request, response)
    return {}


@router.post("/password")
def change_password(
    data: OwnPasswordChange, response: Response, user: UserRead = Depends(security.current_user)
):
    key = f"password|{user.id}"
    security.check_throttle(key)
    ok = auth_service.authenticate(user.username, data.current_password) is not None
    security.record_login(key, ok)
    if not ok:
        raise HTTPException(409, "The current password is not correct.")
    auth_service.change_password(PasswordChange(user_id=user.id, new_password=data.new_password))
    security.start_session(response, user.id)  # the old session is tied to the old password
    return {}


# ---------- Google single sign-on: placeholder ----------
# To implement: redirect to Google in `google_login` (OpenID Connect, with `state` and `nonce`), then in
# `google_callback` verify the ID token, check GOOGLE_ALLOWED_DOMAIN, map the verified e-mail to an existing
# active `app_user` (never create accounts automatically) and call `security.start_session`.


def _not_implemented():
    raise HTTPException(501, "Google sign-in is not implemented yet.")


@router.get("/google/login")
def google_login():
    _not_implemented()


@router.get("/google/callback")
def google_callback():
    _not_implemented()

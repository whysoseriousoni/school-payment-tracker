"""
FastAPI application. Start it with `python run.py` (HTTPS).
"""
import json
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from pydantic import ValidationError

from api.routes import admin, auth, billing, dashboard, fees, students, system
from backup_and_restore.scheduler import start_backup_scheduler
from config import settings
from data_management.migrations.runner import run_pending_migrations
from data_management.services import academic_year_service
from data_management.services.errors import AuthorizationError, BusinessRuleError, NotFoundError, ServiceError
from data_management.services.identifier_crypto import IdentifierKeyError
from helper.logger import configure_logging, get_logger

logger = get_logger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    configure_logging()
    for migration in run_pending_migrations():
        logger.info("Applied migration %03d - %s", migration.version, migration.name)
    academic_year_service.ensure_current_year()
    start_backup_scheduler()
    yield


def _validation_text(errors) -> str:
    messages = []
    for item in errors:
        location = [part for part in item["loc"] if part != "body" and not isinstance(part, int)]
        field = " > ".join(str(part).replace("_", " ") for part in location)
        text = item["msg"].removeprefix("Value error, ")
        if item["type"] in ("missing", "string_type", "date_type", "int_type") and item.get("input") is None:
            text = "This field is required"
        messages.append(f"{field.capitalize()}: {text}" if field else text)
    return "; ".join(messages)


def _error(status: int, message: str) -> JSONResponse:
    return JSONResponse({"detail": message}, status_code=status)


app = FastAPI(title="School Fee Tracker", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def protect(request: Request, call_next):
    # A custom header cannot be sent cross-site without a CORS preflight, which this app never grants.
    if request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get("x-requested-with") != "spt":
        return _error(403, "Request blocked.")
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "same-origin"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(RequestValidationError)
async def invalid_request(_request, error: RequestValidationError):
    return _error(422, _validation_text(error.errors()))


@app.exception_handler(ValidationError)
async def invalid_model(_request, error: ValidationError):
    return _error(422, _validation_text(error.errors()))


@app.exception_handler(ServiceError)
async def service_error(_request, error: ServiceError):
    status = {NotFoundError: 404, AuthorizationError: 403, BusinessRuleError: 409}.get(type(error), 400)
    return _error(status, str(error))


@app.exception_handler(IdentifierKeyError)
async def key_error(_request, error: IdentifierKeyError):
    return _error(409, str(error))


@app.exception_handler(Exception)
async def unexpected(request: Request, error: Exception):
    logger.exception("Unexpected error on %s", request.url.path, exc_info=error)
    return _error(500, "Something went wrong. The details were written to the log file; please try again.")


for module in (auth, students, billing, fees, dashboard, admin, system):
    app.include_router(module.router, prefix="/api")


@app.get("/{path:path}", include_in_schema=False)
def frontend(path: str):
    """Serves the built React app; unknown paths fall back to index.html (client-side routes)."""
    if path.startswith("api/"):
        raise HTTPException(404, "Not found")
    dist = settings.FRONTEND_DIST.resolve()
    target = (dist / path).resolve()
    if path and target.is_file() and target.is_relative_to(dist):
        return FileResponse(target)
    if (dist / "index.html").is_file():
        return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})
    return _error(404, "The user interface is not built yet: run `npm run build` in the frontend folder.")

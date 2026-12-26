"""HTTP layer: authentication, roles, billing flow, HTTPS certificate."""

import io
from pathlib import Path

import bcrypt
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

from api import security
from api.main import app
from config import settings
from data_management.dto.user import UserCreate
from data_management.services import auth_service
from data_management.sql_manager import session_scope
from queries import users as user_queries

HEADERS = {"X-Requested-With": "spt"}


@pytest.fixture
def web(app_db, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "SECRETS_DIR", tmp_path / "secrets")
    monkeypatch.setattr(settings, "BACKUP_DIR", tmp_path / "backups")
    security._failures.clear()
    auth_service.create_user(UserCreate(username="admin", password="admin123", role="ADMIN"))
    auth_service.create_user(UserCreate(username="clerk", password="clerk123", role="BILLER"))

    def client(username=None, password=None) -> TestClient:
        session = TestClient(app, base_url="https://testserver", headers=HEADERS)
        if username:
            assert (
                session.post("/api/auth/login", json={"username": username, "password": password}).status_code
                == 200
            )
        return session

    return client


def _hash_of(username):
    with session_scope() as session:
        return user_queries.by_username(session, username).password_hash


def test_new_passwords_use_argon2id(web):
    assert _hash_of("admin").startswith("$argon2id$")


def test_streamlit_bcrypt_password_still_works_and_is_upgraded(web):
    with session_scope() as session:
        user = user_queries.by_username(session, "clerk")
        user.password_hash = bcrypt.hashpw(b"oldpass123", bcrypt.gensalt()).decode()
        session.add(user)
    web("clerk", "oldpass123")
    assert _hash_of("clerk").startswith("$argon2id$")
    web("clerk", "oldpass123")


def test_session_cookie_is_secure_and_logout_revokes_it(web):
    client = web()
    response = client.post("/api/auth/login", json={"username": "admin", "password": "admin123"})
    cookie = response.headers["set-cookie"].lower()
    assert "secure" in cookie and "httponly" in cookie and "samesite=lax" in cookie
    token = client.cookies[security.COOKIE]
    client.post("/api/auth/logout")
    client.cookies.set(security.COOKIE, token)  # a copied cookie must not work any more
    assert client.get("/api/meta").status_code == 401


def test_tampered_cookie_is_rejected(web):
    client = web("clerk", "clerk123")
    body, signature = client.cookies[security.COOKIE].split(".")
    client.cookies.clear()
    client.cookies.set(security.COOKIE, f"{body}.{'0' * len(signature)}")
    assert client.get("/api/meta").status_code == 401


def test_password_change_and_deactivation_end_other_sessions(web):
    admin, clerk = web("admin", "admin123"), web("clerk", "clerk123")
    clerk_id = next(u["id"] for u in admin.get("/api/admin/users").json() if u["username"] == "clerk")
    admin.post(f"/api/admin/users/{clerk_id}/password", json={"new_password": "changed123"})
    assert clerk.get("/api/meta").status_code == 401
    clerk = web("clerk", "changed123")
    admin.post(f"/api/admin/users/{clerk_id}/active", json={"active": False})
    assert clerk.get("/api/meta").status_code == 401


def test_repeated_failures_are_throttled(web):
    client = web()
    codes = [
        client.post("/api/auth/login", json={"username": "admin", "password": "wrong-pass1"}).status_code
        for _ in range(6)
    ]
    assert codes == [401] * 5 + [429]


def test_changes_need_the_request_header(web):
    client = TestClient(app, base_url="https://testserver")
    response = client.post("/api/auth/login", json={"username": "admin", "password": "admin123"})
    assert response.status_code == 403


@pytest.mark.parametrize(
    "method,path",
    [
        ("get", "/api/admin/users"),
        ("get", "/api/admin/backups"),
        ("get", "/api/admin/backups/excel"),
        ("get", "/api/admin/key"),
        ("get", "/api/admin/promotion?from_year_id=1&student_class=1"),
        ("get", "/api/system/update"),
        ("get", "/api/fees/assignments?academic_year_id=1"),
        ("post", "/api/payments/1/void"),
        ("post", "/api/students/1/identifier/reveal"),
        ("post", "/api/enrollments/1/class"),
        ("delete", "/api/students/1"),
    ],
)
def test_billers_cannot_use_admin_actions(web, method, path):
    body = {"reason": "xxx", "student_class": "1", "admission_no": "x", "password": "x"}
    client = web("clerk", "clerk123")
    response = client.request(method.upper(), path, json=None if method == "get" else body)
    assert response.status_code == 403, response.text
    assert web().get("/api/meta").status_code == 401


def test_billers_cannot_change_tuition(web):
    client = web("clerk", "clerk123")
    data = {"enrollment_id": 1, "fee_type": "TUITION", "custom_amount_paise": 100, "reason": "no"}
    assert client.post("/api/fees/assign", json=data).status_code == 403
    tuition = client.get("/api/enrollments/1/billing").json()["dues"][0]
    assert client.delete(f"/api/enrollments/1/dues/{tuition['fee_due_id']}").status_code == 403
    assert (
        client.post(
            "/api/roll-numbers",
            json={"academic_year_id": 1, "student_class": "2", "section": "A", "only_missing": False},
        ).status_code
        == 403
    )


def test_receipt_is_created_once_even_if_sent_twice(web):
    client = web("clerk", "clerk123")
    due = client.get("/api/enrollments/1/billing").json()["dues"][0]
    body = {
        "request_id": "abcdefgh-1",
        "student_id": 1,
        "enrollment_id": 1,
        "paid_on": "2027-01-15",
        "payment_method": "CASH",
        "billing_name": "Parent",
        "allocations": [{"fee_due_id": due["fee_due_id"], "amount_paise": 100000}],
    }
    first, second = client.post("/api/payments", json=body), client.post("/api/payments", json=body)
    assert first.status_code == 200 and first.json()["receipt_no"] == second.json()["receipt_no"]
    assert first.json()["collected_by"] == "clerk"
    after = client.get("/api/enrollments/1/billing").json()["dues"][0]
    assert due["balance_paise"] - after["balance_paise"] == 100000
    page = client.get(f"/api/payments/{first.json()['id']}/receipt")
    assert first.json()["receipt_no"] in page.text


def test_validation_errors_are_readable(web):
    response = web("admin", "admin123").post("/api/guardians", json={"name": " ", "mobile_number": "123"})
    assert response.status_code == 422
    assert "Name: Name is required" in response.json()["detail"]


def test_reports_download_as_excel(web):
    client = web("admin", "admin123")
    for query in (
        "kind=monthly&month=9&year=2026&include_all=true",
        "kind=financial&start_year=2026",
        "kind=term&academic_year_id=1",
        "kind=custom&date_from=2026-06-01&date_to=2027-01-15",
    ):
        assert client.get(f"/api/reports/preview?{query}").status_code == 200, query
        assert client.get(f"/api/reports/download?{query}").content[:2] == b"PK", query


def test_backup_download_only_serves_listed_files(web):
    client = web("admin", "admin123")
    name = client.post("/api/admin/backups").json()["name"]
    assert client.get(f"/api/admin/backups/{name}").content.startswith(b"SQLite format 3")
    assert client.get("/api/admin/backups/..%2F..%2Fsecrets%2Fsession.key").status_code == 404


def test_google_sign_in_is_only_a_placeholder(web):
    client = web()
    assert client.get("/api/auth/status").json()["google"]["available"] is False
    assert client.get("/api/auth/google/login").status_code == 501


def test_certificate_is_signed_by_the_local_ca(tmp_path, monkeypatch):
    from cryptography import x509

    import certs

    monkeypatch.setattr(settings, "SECRETS_DIR", tmp_path)
    cert_path, _ = certs.ensure_certificates()
    cert = x509.load_pem_x509_certificate(Path(cert_path).read_bytes())
    ca = x509.load_pem_x509_certificate((tmp_path / "tls" / "ca.crt").read_bytes())
    cert.verify_directly_issued_by(ca)
    assert certs.ensure_certificates()[0] == cert_path
    assert cert.serial_number == x509.load_pem_x509_certificate(Path(cert_path).read_bytes()).serial_number


def test_certificate_leaves_out_addresses_the_ca_cannot_sign(monkeypatch):
    import certs

    monkeypatch.setenv("SPT_CERT_HOSTS", "office-pc,192.168.1.20,100.64.0.9,169.254.3.4,8.8.8.8")
    names, addresses = certs._addresses()
    found = {str(a) for a in addresses}
    assert "office-pc" in names and "192.168.1.20" in found
    assert not found & {"100.64.0.9", "169.254.3.4", "8.8.8.8"}


def test_card_reading_needs_a_login_and_a_picture(web):
    files = {"files": ("card.png", b"not a picture", "image/png")}
    assert web().post("/api/ocr/id-card", files=files).status_code == 401
    clerk = web("clerk", "clerk123")
    assert clerk.post("/api/ocr/id-card", files=files).status_code == 422
    huge = {"files": ("card.png", b"0" * (10 * 1024 * 1024 + 1), "image/png")}
    assert clerk.post("/api/ocr/id-card", files=huge).status_code == 413


def test_receipt_picture_fills_the_reference(web):
    image = Image.new("RGB", (900, 400), "white")
    draw, font = ImageDraw.Draw(image), ImageFont.load_default(size=36)
    for row, text in enumerate(["Payment successful", "Amount Rs. 1500", "UPI Ref No 436012345678"]):
        draw.text((60, 60 + row * 90), text, font=font, fill="black")
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    response = web("clerk", "clerk123").post(
        "/api/ocr/receipt", files={"file": ("r.png", buffer.getvalue(), "image/png")}
    )
    assert response.status_code == 200, response.text
    assert response.json()["fields"] == {"reference": "436012345678", "amount_paise": 150000}

"""Automated security and functional test suite for FUNDACREDESA backend."""

import os
from pathlib import Path
import sys

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


@pytest.fixture()
def client(tmp_path, monkeypatch):
    """Creates an isolated temporary SQLite database and TestClient per test."""
    db_file = tmp_path / "test_inventario.db"
    monkeypatch.setenv("FUNDACREDESA_DATABASE_PATH", str(db_file))
    monkeypatch.setenv(
        "FUNDACREDESA_JWT_SECRET",
        "test-only-super-long-random-secret-key-at-least-32-chars",
    )

    import config
    import database
    import main
    from routes.auth import reset_rate_limiter

    config.DATABASE_PATH = db_file
    database.DATABASE_PATH = db_file
    reset_rate_limiter()
    database.init_db()

    from fastapi.testclient import TestClient

    with TestClient(main.app) as test_client:
        yield test_client


def _login(client, username: str, password: str) -> str:
    res = client.post("/api/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def _auth_header(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def test_login_logout_and_token_revocation(client):
    token = _login(client, "presidencia", "presidencia123")
    me = client.get("/api/auth/me", headers=_auth_header(token))
    assert me.status_code == 200
    assert me.json()["username"] == "presidencia"

    out = client.post("/api/auth/logout", headers=_auth_header(token))
    assert out.status_code == 200

    # Token must be invalidated immediately after logout
    me_after = client.get("/api/auth/me", headers=_auth_header(token))
    assert me_after.status_code == 401


def test_login_rate_limiting(client):
    for _ in range(8):
        r = client.post(
            "/api/auth/login", json={"username": "presidencia", "password": "wrong-password"}
        )
        assert r.status_code == 401
    blocked = client.post(
        "/api/auth/login", json={"username": "presidencia", "password": "wrong-password"}
    )
    assert blocked.status_code == 429


def test_admin_cannot_escalate_to_presidencia(client):
    admin_token = _login(client, "admin", "admin123")
    res = client.post(
        "/api/users",
        headers=_auth_header(admin_token),
        json={
            "username": "fake.pres",
            "password": "Password123!",
            "name": "Fake Pres",
            "department": "Presidencia",
            "role": "presidencia",
        },
    )
    assert res.status_code == 403


def test_user_cannot_read_audit_log(client):
    user_token = _login(client, "coord.tic", "tic123")
    res = client.get("/api/reports/audit-log", headers=_auth_header(user_token))
    assert res.status_code == 403


def test_transfer_workflow_and_custodian_assignment(client):
    tic_token = _login(client, "coord.tic", "tic123")
    pres_token = _login(client, "presidencia", "presidencia123")
    finanzas_token = _login(client, "coord.finanzas", "finanzas123")
    bienes_token = _login(client, "bienes", "bienes123")

    # Create a fresh asset in TIC
    created_asset = client.post(
        "/api/assets",
        headers=_auth_header(bienes_token),
        json={
            "code": "FUNDA-PC-2026-0099",
            "category": "computadora",
            "name": "Laptop Auditoría",
            "brand": "Dell",
            "model": "Latitude 5440",
            "serial": "LAT-998877",
            "department": "Tecnologías de la Información (TIC)",
            "status": "operativo",
            "responsible": "Coord. Tecnologías de la Información",
            "value": 1100.0,
            "acquisitionDate": "2026-01-15",
        },
    )
    assert created_asset.status_code == 201, created_asset.text
    asset_id = created_asset.json()["id"]

    # Initiate transfer TIC -> Administración y Finanzas
    tr = client.post(
        "/api/transfers",
        headers=_auth_header(tic_token),
        json={
            "assetId": asset_id,
            "destDept": "Administración y Finanzas",
            "reason": "Asignación operativa para cierre contable anual",
            "transferCode": "4501",
        },
    )
    assert tr.status_code == 201, tr.text
    tr_id = tr.json()["id"]

    # Duplicate concurrent open transfer must be rejected
    dup = client.post(
        "/api/transfers",
        headers=_auth_header(tic_token),
        json={
            "assetId": asset_id,
            "destDept": "Presidencia",
            "reason": "Intento duplicado paralelo",
        },
    )
    assert dup.status_code == 409

    # Bienes Nacionales cannot close before the first 3 signatures
    early_bienes = client.post(
        f"/api/transfers/{tr_id}/sign",
        headers=_auth_header(bienes_token),
        json={"slot": "bienes_nacionales"},
    )
    assert early_bienes.status_code == 400

    # Presidencia, Emisor, Receptor sign
    assert (
        client.post(
            f"/api/transfers/{tr_id}/sign",
            headers=_auth_header(pres_token),
            json={"slot": "presidencia"},
        ).status_code
        == 200
    )
    # Same user (presidencia) cannot sign a second slot
    assert (
        client.post(
            f"/api/transfers/{tr_id}/sign",
            headers=_auth_header(pres_token),
            json={"slot": "emisor"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/transfers/{tr_id}/sign",
            headers=_auth_header(tic_token),
            json={"slot": "emisor"},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/transfers/{tr_id}/sign",
            headers=_auth_header(finanzas_token),
            json={"slot": "receptor"},
        ).status_code
        == 200
    )

    # Final 4th validation by Bienes Nacionales completes transfer
    done = client.post(
        f"/api/transfers/{tr_id}/sign",
        headers=_auth_header(bienes_token),
        json={"slot": "bienes_nacionales"},
    )
    assert done.status_code == 200
    assert done.json()["status"] == "completado"

    # Asset custodian must be receptor (Coord. Administración y Finanzas), NOT Coord. Bienes Nacionales
    updated_asset = client.get(f"/api/assets/{asset_id}", headers=_auth_header(bienes_token)).json()
    assert updated_asset["department"] == "Administración y Finanzas"
    assert "Administración y Finanzas" in updated_asset["responsible"]

    # Verify HMAC signatures
    ver = client.get(f"/api/transfers/{tr_id}/verify", headers=_auth_header(bienes_token))
    assert ver.status_code == 200
    assert all(v["valid"] is True for v in ver.json()["slots"].values())


def test_csv_formula_injection_sanitized(client):
    bienes_token = _login(client, "bienes", "bienes123")
    res = client.post(
        "/api/assets",
        headers=_auth_header(bienes_token),
        json={
            "code": "FUNDA-OTR-2026-0777",
            "category": "otro",
            "name": "=CMD|'/C calc'!A0",
            "brand": "+SUM(1,2)",
            "model": "-1+1",
            "serial": "@Test",
            "department": "Presidencia",
            "status": "operativo",
            "responsible": "Despacho de Presidencia",
            "value": 100.0,
            "acquisitionDate": "2026-02-01",
        },
    )
    assert res.status_code == 201
    csv_res = client.get("/api/reports/export/csv", headers=_auth_header(bienes_token))
    assert csv_res.status_code == 200
    body = csv_res.text
    assert "'=CMD" in body
    assert "'+SUM" in body
    assert "'-1+1" in body
    assert "'@Test" in body

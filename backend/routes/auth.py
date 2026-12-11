"""Authentication routes for login, session validation, logout, and password rotation."""

from collections import defaultdict, deque
import sqlite3
from threading import Lock
import time
from typing import Dict
from fastapi import APIRouter, Depends, HTTPException, Request, status

from config import LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_SECONDS
from database import (
    get_db,
    hash_password,
    log_audit_event,
    normalize_username,
    verify_password,
)
from middleware.auth import create_access_token, get_current_user
from models.user import (
    ChangePasswordRequest,
    LoginRequest,
    TokenResponse,
    UserResponse,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

# In-memory sliding-window rate limiter keyed by (ip, username)
_failed_attempts: Dict[str, deque] = defaultdict(deque)
_rate_lock = Lock()


def _check_rate_limit(key: str) -> None:
    now = time.monotonic()
    with _rate_lock:
        q = _failed_attempts[key]
        while q and now - q[0] > LOGIN_WINDOW_SECONDS:
            q.popleft()
        if len(q) >= LOGIN_MAX_ATTEMPTS:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=(
                    "Demasiados intentos fallidos de inicio de sesión. "
                    "Espere unos minutos antes de reintentar."
                ),
            )


def _record_failed_attempt(key: str) -> None:
    now = time.monotonic()
    with _rate_lock:
        q = _failed_attempts[key]
        while q and now - q[0] > LOGIN_WINDOW_SECONDS:
            q.popleft()
        q.append(now)


def _clear_failed_attempts(key: str) -> None:
    with _rate_lock:
        _failed_attempts.pop(key, None)


def reset_rate_limiter() -> None:
    """Clears rate limiter state (intended for automated tests)."""
    with _rate_lock:
        _failed_attempts.clear()


@router.post("/login", response_model=TokenResponse)
def login(
    req: LoginRequest,
    request: Request,
    db: sqlite3.Connection = Depends(get_db),
):
    """Authenticates credentials with rate-limiting, issues JWT, and logs audit."""
    username_norm = normalize_username(req.username)
    client_ip = request.client.host if request.client else "unknown"
    rate_key = f"{client_ip}:{username_norm}"

    _check_rate_limit(rate_key)

    user = db.execute(
        """
        SELECT id, username, password_hash, name, department, role,
               is_active, token_version, created_at
        FROM users WHERE LOWER(username) = ?;
        """,
        (username_norm,),
    ).fetchone()

    if not user or not verify_password(req.password, user["password_hash"]):
        _record_failed_attempt(rate_key)
        log_audit_event(
            db,
            username=username_norm or req.username,
            action="LOGIN_FALLIDO",
            details="Intento fallido con credenciales inválidas",
            ip_address=client_ip,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Nombre de usuario o contraseña incorrectos",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not bool(user["is_active"]):
        log_audit_event(
            db,
            username=user["username"],
            action="LOGIN_BLOQUEADO",
            details="Intento de acceso con cuenta desactivada",
            user_id=user["id"],
            user_name=user["name"],
            ip_address=client_ip,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Su cuenta institucional se encuentra desactivada. Contacte a Presidencia.",
        )

    _clear_failed_attempts(rate_key)

    token_payload = {
        "sub": user["username"],
        "id": user["id"],
        "role": user["role"],
        "department": user["department"],
        "name": user["name"],
        "tv": int(user["token_version"]),
    }
    access_token = create_access_token(data=token_payload)

    log_audit_event(
        db,
        username=user["username"],
        action="LOGIN_EXITOSO",
        details=f"Acceso concedido al sistema. Rol: {user['role']}",
        user_id=user["id"],
        user_name=user["name"],
        ip_address=client_ip,
    )

    user_resp = UserResponse(
        id=user["id"],
        username=user["username"],
        name=user["name"],
        department=user["department"],
        role=user["role"],
        isActive=bool(user["is_active"]),
        createdAt=user["created_at"],
    )

    return TokenResponse(
        access_token=access_token, token_type="bearer", user=user_resp
    )


@router.get("/me", response_model=UserResponse)
def get_me(current_user: dict = Depends(get_current_user)):
    """Retrieves identity and permissions for the currently authenticated session."""
    return UserResponse(
        id=current_user["id"],
        username=current_user["username"],
        name=current_user["name"],
        department=current_user["department"],
        role=current_user["role"],
        isActive=bool(current_user.get("is_active", 1)),
        createdAt=current_user.get("created_at"),
    )


@router.post("/change-password", response_model=Dict)
def change_password(
    req: ChangePasswordRequest,
    request: Request,
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Allows an authenticated user to rotate their own password and revokes older tokens."""
    row = db.execute(
        "SELECT password_hash FROM users WHERE id = ?;", (current_user["id"],)
    ).fetchone()
    if not row or not verify_password(req.current_password, row["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="La contraseña actual ingresada es incorrecta",
        )

    if req.current_password == req.new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="La nueva contraseña debe ser distinta a la actual",
        )

    new_hash = hash_password(req.new_password)
    db.execute(
        "UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?;",
        (new_hash, current_user["id"]),
    )

    client_ip = request.client.host if request.client else "unknown"
    log_audit_event(
        db,
        username=current_user["username"],
        action="CAMBIO_CLAVE",
        details="El usuario actualizó su contraseña personal y cerró sesiones previas",
        user_id=current_user["id"],
        user_name=current_user["name"],
        ip_address=client_ip,
    )

    return {
        "success": True,
        "message": "Contraseña actualizada. Inicie sesión nuevamente con su nueva clave.",
    }


@router.post("/logout", response_model=Dict)
def logout(
    request: Request,
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Revokes the active session token by incrementing token_version."""
    db.execute(
        "UPDATE users SET token_version = token_version + 1 WHERE id = ?;",
        (current_user["id"],),
    )
    client_ip = request.client.host if request.client else "unknown"
    log_audit_event(
        db,
        username=current_user["username"],
        action="LOGOUT",
        details="Cierre de sesión registrado con revocación de token",
        user_id=current_user["id"],
        user_name=current_user["name"],
        ip_address=client_ip,
    )
    return {"success": True, "message": "Sesión cerrada correctamente."}

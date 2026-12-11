"""Authentication and authorization middleware using JWT tokens.

Provides dependency injection for verifying tokens, checking token_version and
account active status, retrieving current users, and enforcing RBAC roles.
"""

from datetime import datetime, timedelta, timezone
import sqlite3
from typing import Callable, Dict, Optional
from fastapi import Depends, HTTPException, Security, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt

from config import ACCESS_TOKEN_EXPIRE_MINUTES, JWT_ALGORITHM, JWT_SECRET_KEY
from database import get_db, normalize_username

security = HTTPBearer(auto_error=False)


def create_access_token(
    data: dict, expires_delta: Optional[timedelta] = None
) -> str:
    """Generates a signed JWT access token with iat and exp claims."""
    now = datetime.now(timezone.utc)
    expire = now + (
        expires_delta
        if expires_delta
        else timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    to_encode = data.copy()
    to_encode.update({"iat": now, "exp": expire})
    return jwt.encode(to_encode, JWT_SECRET_KEY, algorithm=JWT_ALGORITHM)


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Security(security),
    db: sqlite3.Connection = Depends(get_db),
) -> Dict:
    """Extracts and validates the JWT token against active DB state and token_version."""
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token de autenticación no proporcionado",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = credentials.credentials

    try:
        payload = jwt.decode(
            token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM]
        )
        username = normalize_username(payload.get("sub", ""))
        token_version = payload.get("tv")
        if not username:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Payload de token inválido",
                headers={"WWW-Authenticate": "Bearer"},
            )
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="La sesión ha expirado. Inicie sesión nuevamente.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Firma de credenciales no válida",
            headers={"WWW-Authenticate": "Bearer"},
        )

    row = db.execute(
        """
        SELECT id, username, name, department, role, is_active, token_version, created_at
        FROM users WHERE LOWER(username) = ?;
        """,
        (username,),
    ).fetchone()

    if not row or not bool(row["is_active"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario inactivo o no encontrado en el sistema",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if token_version is not None and int(token_version) != int(row["token_version"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="La sesión fue revocada. Inicie sesión nuevamente.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return dict(row)


def require_roles(*allowed_roles: str) -> Callable:
    """Dependency factory restricting route access to specified roles."""

    def role_checker(current_user: Dict = Depends(get_current_user)) -> Dict:
        if current_user.get("role") not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Permisos insuficientes para realizar esta operación",
            )
        return current_user

    return role_checker

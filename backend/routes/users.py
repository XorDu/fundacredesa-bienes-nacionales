"""User account management endpoints with strict RBAC and escalation guards."""

import sqlite3
from typing import Dict, List
import uuid
from fastapi import APIRouter, Depends, HTTPException, Request, status

from database import (
    get_db,
    get_department_zone,
    hash_password,
    log_audit_event,
    normalize_username,
    utc_now_iso,
)
from middleware.auth import require_roles
from models.user import UserCreate, UserResponse, UserUpdate

router = APIRouter(prefix="/api/users", tags=["users"])

ADMIN_ROLES = ["admin", "presidencia"]


def _row_to_user_response(row: sqlite3.Row) -> UserResponse:
    return UserResponse(
        id=row["id"],
        username=row["username"],
        name=row["name"],
        department=row["department"],
        role=row["role"],
        isActive=bool(row["is_active"]),
        createdAt=row["created_at"],
    )


@router.get("", response_model=List[UserResponse])
def list_users(
    current_user: dict = Depends(require_roles(*ADMIN_ROLES)),
    db: sqlite3.Connection = Depends(get_db),
):
    """Retrieves all registered system users (restricted to admin and presidencia)."""
    rows = db.execute(
        """
        SELECT id, username, name, department, role, is_active, created_at
        FROM users ORDER BY username ASC;
        """
    ).fetchall()
    return [_row_to_user_response(row) for row in rows]


@router.post("", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def create_user(
    user_in: UserCreate,
    request: Request,
    current_user: dict = Depends(require_roles(*ADMIN_ROLES)),
    db: sqlite3.Connection = Depends(get_db),
):
    """Registers a new user account with hashed credentials and role-escalation checks."""
    # Admin cannot create Presidencia accounts (prevents signing-authority escalation)
    if user_in.role == "presidencia" and current_user["role"] != "presidencia":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Solo Presidencia puede crear cuentas con rol de Presidencia.",
        )

    dept_name = user_in.department.strip()
    if get_department_zone(db, dept_name) is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El departamento '{dept_name}' no existe en el catálogo oficial de FUNDACREDESA.",
        )

    username_norm = normalize_username(user_in.username)
    if db.execute(
        "SELECT id FROM users WHERE LOWER(username) = ?;", (username_norm,)
    ).fetchone():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El nombre de usuario '{username_norm}' ya está registrado",
        )

    user_id = f"u-{uuid.uuid4().hex[:12]}"
    hashed = hash_password(user_in.password)
    now_iso = utc_now_iso()

    db.execute(
        """
        INSERT INTO users (
            id, username, password_hash, name, department, role,
            is_active, token_version, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?);
        """,
        (
            user_id,
            username_norm,
            hashed,
            user_in.name.strip(),
            dept_name,
            user_in.role,
            now_iso,
        ),
    )

    client_ip = request.client.host if request.client else "unknown"
    log_audit_event(
        db,
        username=current_user["username"],
        action="CREACION_USUARIO",
        details=f"Usuario creado: {username_norm} ({user_in.role}) en {dept_name}",
        user_id=current_user["id"],
        user_name=current_user["name"],
        ip_address=client_ip,
    )

    return UserResponse(
        id=user_id,
        username=username_norm,
        name=user_in.name.strip(),
        department=dept_name,
        role=user_in.role,
        isActive=True,
        createdAt=now_iso,
    )


@router.put("/{user_id}", response_model=UserResponse)
def update_user(
    user_id: str,
    user_update: UserUpdate,
    request: Request,
    current_user: dict = Depends(require_roles(*ADMIN_ROLES)),
    db: sqlite3.Connection = Depends(get_db),
):
    """Updates profile attributes or resets password, enforcing privilege boundaries."""
    row = db.execute("SELECT * FROM users WHERE id = ?;", (user_id,)).fetchone()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Usuario con ID '{user_id}' no encontrado",
        )

    current_data = dict(row)

    # Admin cannot modify Presidencia accounts or promote any account to Presidencia
    if current_data["role"] == "presidencia" and current_user["role"] != "presidencia":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="El rol Administrador no puede modificar cuentas de Presidencia.",
        )

    update_dict = user_update.model_dump(exclude_unset=True)
    if not update_dict:
        return _row_to_user_response(row)

    if update_dict.get("role") == "presidencia" and current_user["role"] != "presidencia":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Solo Presidencia puede asignar el rol de Presidencia.",
        )

    if "department" in update_dict:
        dept_clean = update_dict["department"].strip()
        if get_department_zone(db, dept_clean) is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"El departamento '{dept_clean}' no existe en el catálogo oficial.",
            )
        update_dict["department"] = dept_clean

    if "name" in update_dict:
        update_dict["name"] = update_dict["name"].strip()

    revoke_session = False
    if "password" in update_dict:
        update_dict["password_hash"] = hash_password(update_dict.pop("password"))
        revoke_session = True

    if "role" in update_dict and update_dict["role"] != current_data["role"]:
        revoke_session = True

    if "isActive" in update_dict:
        is_act = bool(update_dict.pop("isActive"))
        if user_id == current_user["id"] and not is_act:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No puede desactivar su propia cuenta en sesión activa",
            )
        update_dict["is_active"] = 1 if is_act else 0
        if not is_act:
            revoke_session = True

    allowed_cols = {"name", "department", "role", "password_hash", "is_active"}
    set_clauses = [f"{col} = ?" for col in update_dict.keys() if col in allowed_cols]
    values = [update_dict[col] for col in update_dict.keys() if col in allowed_cols]

    if revoke_session:
        set_clauses.append("token_version = token_version + 1")

    sql = f"UPDATE users SET {', '.join(set_clauses)} WHERE id = ?;"
    db.execute(sql, tuple(values + [user_id]))

    client_ip = request.client.host if request.client else "unknown"
    log_audit_event(
        db,
        username=current_user["username"],
        action="MODIFICACION_USUARIO",
        details=f"Usuario {current_data['username']} modificado",
        user_id=current_user["id"],
        user_name=current_user["name"],
        ip_address=client_ip,
    )

    updated = db.execute(
        "SELECT id, username, name, department, role, is_active, created_at FROM users WHERE id = ?;",
        (user_id,),
    ).fetchone()
    return _row_to_user_response(updated)


@router.delete("/{user_id}", response_model=Dict)
def delete_user(
    user_id: str,
    request: Request,
    current_user: dict = Depends(require_roles(*ADMIN_ROLES)),
    db: sqlite3.Connection = Depends(get_db),
):
    """Deletes an authorized user account, preventing self-deletion and privilege abuse."""
    if user_id == current_user["id"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No es posible eliminar su propio usuario en sesión activa",
        )

    row = db.execute(
        "SELECT username, role FROM users WHERE id = ?;", (user_id,)
    ).fetchone()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Usuario con ID '{user_id}' no encontrado",
        )

    if row["role"] == "presidencia" and current_user["role"] != "presidencia":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="El rol Administrador no puede eliminar cuentas de Presidencia.",
        )

    target_username = row["username"]
    db.execute("DELETE FROM users WHERE id = ?;", (user_id,))

    client_ip = request.client.host if request.client else "unknown"
    log_audit_event(
        db,
        username=current_user["username"],
        action="ELIMINACION_USUARIO",
        details=f"Usuario {target_username} eliminado del sistema",
        user_id=current_user["id"],
        user_name=current_user["name"],
        ip_address=client_ip,
    )

    return {
        "success": True,
        "message": f"Usuario '{target_username}' eliminado correctamente.",
    }

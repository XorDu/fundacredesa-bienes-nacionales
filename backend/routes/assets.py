"""Asset management endpoints for CRUD, correlative code generation, history, and stats."""

from datetime import datetime, timezone
import re
import sqlite3
from typing import Dict, List, Optional
import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from config import CATEGORY_PREFIX_MAP
from database import get_db, get_department_zone, log_audit_event, utc_now_iso
from middleware.auth import get_current_user, require_roles
from models.asset import AssetCreate, AssetResponse, AssetUpdate

router = APIRouter(prefix="/api/assets", tags=["assets"])

PRIVILEGED_ROLES = ["admin", "bienes_nacionales", "presidencia"]


def row_to_asset_dict(row: sqlite3.Row) -> dict:
    """Transforms an SQLite row into the asset response structure."""
    return {
        "id": row["id"],
        "code": row["code"],
        "category": row["category"],
        "name": row["name"],
        "brand": row["brand"],
        "model": row["model"],
        "serial": row["serial"],
        "department": row["department"],
        "status": row["status"],
        "responsible": row["responsible"],
        "value": float(row["value"]),
        "acquisitionDate": row["acquisition_date"],
        "notes": row["notes"] or "",
        "zone": row["zone"] or "",
        "createdAt": row["created_at"],
    }


@router.get("/departments", response_model=List[Dict])
def list_departments(
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Returns the official catalog of 13 FUNDACREDESA departments."""
    rows = db.execute("SELECT id, name, zone FROM departments ORDER BY name ASC;").fetchall()
    return [dict(r) for r in rows]


@router.get("/next-code", response_model=Dict)
def get_next_asset_code(
    category: str = Query("computadora", description="Asset category key"),
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Computes the next collision-free correlative asset code for a category and year."""
    prefix = CATEGORY_PREFIX_MAP.get(category, "BN")
    year = datetime.now(timezone.utc).year
    pattern = f"FUNDA-{prefix}-{year}-%"

    rows = db.execute(
        "SELECT code FROM assets WHERE code LIKE ?;", (pattern,)
    ).fetchall()

    max_seq = 0
    regex = re.compile(rf"^FUNDA-{re.escape(prefix)}-{year}-(\d+)$")
    for r in rows:
        m = regex.match(r["code"])
        if m:
            max_seq = max(max_seq, int(m.group(1)))

    next_code = f"FUNDA-{prefix}-{year}-{max_seq + 1:04d}"
    return {"code": next_code, "prefix": prefix, "year": year, "sequence": max_seq + 1}


@router.get("/stats", response_model=Dict)
def get_asset_stats(
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Calculates overall metrics, status distributions, and category counts."""
    summary = dict(
        db.execute(
            """
            SELECT
                COUNT(*) AS total_count,
                COALESCE(SUM(value), 0.0) AS total_value,
                SUM(CASE WHEN status = 'operativo' THEN 1 ELSE 0 END) AS operativo_count,
                SUM(CASE WHEN status = 'mantenimiento' THEN 1 ELSE 0 END) AS mantenimiento_count,
                SUM(CASE WHEN status = 'dañado' THEN 1 ELSE 0 END) AS danado_count,
                SUM(CASE WHEN status = 'desincorporado' THEN 1 ELSE 0 END) AS desincorporado_count
            FROM assets;
            """
        ).fetchone()
    )

    categories = {
        row["category"]: row["count"]
        for row in db.execute(
            "SELECT category, COUNT(*) as count FROM assets GROUP BY category;"
        ).fetchall()
    }
    departments = {
        row["department"]: row["count"]
        for row in db.execute(
            "SELECT department, COUNT(*) as count FROM assets GROUP BY department;"
        ).fetchall()
    }

    return {
        "total": summary["total_count"] or 0,
        "totalValue": round(summary["total_value"] or 0.0, 2),
        "operativo": summary["operativo_count"] or 0,
        "mantenimiento": summary["mantenimiento_count"] or 0,
        "danado": summary["danado_count"] or 0,
        "desincorporado": summary["desincorporado_count"] or 0,
        "categories": categories,
        "departments": departments,
    }


@router.get("", response_model=List[AssetResponse])
def list_assets(
    category: Optional[str] = Query(None, description="Filter by category"),
    department: Optional[str] = Query(None, description="Filter by department"),
    status_filter: Optional[str] = Query(None, alias="status", description="Filter by status"),
    q: Optional[str] = Query(None, description="Search query across code, name, serial, brand"),
    limit: int = Query(1000, ge=1, le=5000, description="Max results"),
    offset: int = Query(0, ge=0, description="Offset"),
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Retrieves assets matching optional category, department, or search filters."""
    query = "SELECT * FROM assets WHERE 1=1"
    params = []

    if category:
        query += " AND category = ?"
        params.append(category)

    if department:
        query += " AND department = ?"
        params.append(department)

    if status_filter:
        query += " AND status = ?"
        params.append(status_filter)

    if q:
        search_pattern = f"%{q.strip()}%"
        query += """ AND (
            code LIKE ? OR
            name LIKE ? OR
            serial LIKE ? OR
            brand LIKE ? OR
            model LIKE ? OR
            responsible LIKE ?
        )"""
        params.extend([search_pattern] * 6)

    query += " ORDER BY code ASC LIMIT ? OFFSET ?;"
    params.extend([limit, offset])

    rows = db.execute(query, tuple(params)).fetchall()
    return [row_to_asset_dict(row) for row in rows]


@router.get("/{asset_id}", response_model=AssetResponse)
def get_asset_by_id(
    asset_id: str,
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Retrieves a single asset by its unique identifier."""
    row = db.execute("SELECT * FROM assets WHERE id = ?;", (asset_id,)).fetchone()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Activo con ID '{asset_id}' no encontrado",
        )
    return row_to_asset_dict(row)


@router.get("/{asset_id}/history", response_model=Dict)
def get_asset_history(
    asset_id: str,
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Returns full custody transfer and maintenance history for a specific asset."""
    asset = db.execute("SELECT * FROM assets WHERE id = ?;", (asset_id,)).fetchone()
    if not asset:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Activo con ID '{asset_id}' no encontrado",
        )

    transfers = [
        dict(r)
        for r in db.execute(
            """
            SELECT id, folio, origin_dept, dest_dept, status, created_by, created_at
            FROM transfers WHERE asset_id = ?
            ORDER BY created_at DESC;
            """,
            (asset_id,),
        ).fetchall()
    ]

    maintenances = [
        dict(r)
        for r in db.execute(
            """
            SELECT id, scope, maintenance_type, activity, materials, cost_bs, maintenance_date
            FROM maintenances WHERE asset_id = ?
            ORDER BY maintenance_date DESC;
            """,
            (asset_id,),
        ).fetchall()
    ]

    return {
        "asset": row_to_asset_dict(asset),
        "transfers": transfers,
        "maintenances": maintenances,
    }


@router.post("", response_model=AssetResponse, status_code=status.HTTP_201_CREATED)
def create_asset(
    asset_in: AssetCreate,
    request: Request,
    current_user: dict = Depends(require_roles(*PRIVILEGED_ROLES)),
    db: sqlite3.Connection = Depends(get_db),
):
    """Creates a new asset entry in the National Asset registry."""
    code_clean = asset_in.code.strip().upper()
    if db.execute("SELECT id FROM assets WHERE code = ?;", (code_clean,)).fetchone():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Ya existe un activo con el código '{code_clean}'",
        )

    dept_clean = asset_in.department.strip()
    dept_zone = get_department_zone(db, dept_clean)
    if dept_zone is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El departamento '{dept_clean}' no existe en el catálogo oficial de FUNDACREDESA.",
        )

    asset_id = f"ast-{uuid.uuid4().hex[:12]}"
    now_iso = utc_now_iso()

    db.execute(
        """
        INSERT INTO assets (
            id, code, category, name, brand, model, serial,
            department, status, responsible, value, acquisition_date,
            notes, zone, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        """,
        (
            asset_id,
            code_clean,
            asset_in.category,
            asset_in.name.strip(),
            asset_in.brand.strip(),
            asset_in.model.strip(),
            asset_in.serial.strip(),
            dept_clean,
            asset_in.status,
            asset_in.responsible.strip(),
            asset_in.value,
            asset_in.acquisitionDate,
            (asset_in.notes or "").strip(),
            dept_zone,
            now_iso,
        ),
    )

    client_ip = request.client.host if request.client else "unknown"
    log_audit_event(
        db,
        username=current_user["username"],
        action="REGISTRO_ACTIVO",
        details=f"Nuevo activo registrado: [{code_clean}] {asset_in.name.strip()}",
        user_id=current_user["id"],
        user_name=current_user["name"],
        ip_address=client_ip,
    )

    row = db.execute("SELECT * FROM assets WHERE id = ?;", (asset_id,)).fetchone()
    return row_to_asset_dict(row)


@router.put("/{asset_id}", response_model=AssetResponse)
def update_asset(
    asset_id: str,
    asset_update: AssetUpdate,
    request: Request,
    current_user: dict = Depends(require_roles(*PRIVILEGED_ROLES)),
    db: sqlite3.Connection = Depends(get_db),
):
    """Updates specifications or status for an existing asset."""
    row = db.execute("SELECT * FROM assets WHERE id = ?;", (asset_id,)).fetchone()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Activo con ID '{asset_id}' no encontrado",
        )

    current_data = dict(row)
    update_dict = asset_update.model_dump(exclude_unset=True)

    if "acquisitionDate" in update_dict:
        update_dict["acquisition_date"] = update_dict.pop("acquisitionDate")

    if not update_dict:
        return row_to_asset_dict(row)

    if "code" in update_dict:
        update_dict["code"] = update_dict["code"].strip().upper()
        if update_dict["code"] != current_data["code"]:
            if db.execute(
                "SELECT id FROM assets WHERE code = ? AND id != ?;",
                (update_dict["code"], asset_id),
            ).fetchone():
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"El código '{update_dict['code']}' ya está en uso",
                )

    if "department" in update_dict:
        dept_clean = update_dict["department"].strip()
        dept_zone = get_department_zone(db, dept_clean)
        if dept_zone is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"El departamento '{dept_clean}' no existe en el catálogo oficial.",
            )
        update_dict["department"] = dept_clean
        update_dict["zone"] = dept_zone

    for str_col in ("name", "brand", "model", "serial", "responsible", "notes"):
        if str_col in update_dict and update_dict[str_col] is not None:
            update_dict[str_col] = update_dict[str_col].strip()

    allowed_cols = {
        "code",
        "category",
        "name",
        "brand",
        "model",
        "serial",
        "department",
        "status",
        "responsible",
        "value",
        "acquisition_date",
        "notes",
        "zone",
    }
    set_clauses = [f"{col} = ?" for col in update_dict.keys() if col in allowed_cols]
    values = [update_dict[col] for col in update_dict.keys() if col in allowed_cols]

    db.execute(
        f"UPDATE assets SET {', '.join(set_clauses)} WHERE id = ?;",
        tuple(values + [asset_id]),
    )

    client_ip = request.client.host if request.client else "unknown"
    log_audit_event(
        db,
        username=current_user["username"],
        action="MODIFICACION_ACTIVO",
        details=f"Activo [{current_data['code']}] actualizado: {list(update_dict.keys())}",
        user_id=current_user["id"],
        user_name=current_user["name"],
        ip_address=client_ip,
    )

    updated_row = db.execute("SELECT * FROM assets WHERE id = ?;", (asset_id,)).fetchone()
    return row_to_asset_dict(updated_row)


@router.delete("/{asset_id}", response_model=Dict)
def delete_asset(
    asset_id: str,
    request: Request,
    current_user: dict = Depends(require_roles(*PRIVILEGED_ROLES)),
    db: sqlite3.Connection = Depends(get_db),
):
    """Removes or marks an asset as decommissioned if transfer records exist."""
    row = db.execute("SELECT * FROM assets WHERE id = ?;", (asset_id,)).fetchone()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Activo con ID '{asset_id}' no encontrado",
        )

    asset_data = dict(row)

    active_transfer = db.execute(
        "SELECT folio FROM transfers WHERE asset_id = ? AND status IN ('iniciado', 'en_proceso');",
        (asset_id,),
    ).fetchone()
    if active_transfer:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"El activo [{asset_data['code']}] tiene un traspaso en curso "
                f"({active_transfer['folio']}). Anúlelo o complételo antes de desincorporar."
            ),
        )

    transfer_count = db.execute(
        "SELECT COUNT(*) FROM transfers WHERE asset_id = ?;", (asset_id,)
    ).fetchone()[0]

    client_ip = request.client.host if request.client else "unknown"

    if transfer_count > 0:
        db.execute(
            "UPDATE assets SET status = 'desincorporado' WHERE id = ?;",
            (asset_id,),
        )
        log_audit_event(
            db,
            username=current_user["username"],
            action="DESINCORPORACION_ACTIVO",
            details=f"Activo [{asset_data['code']}] marcado como desincorporado por historial de traspasos",
            user_id=current_user["id"],
            user_name=current_user["name"],
            ip_address=client_ip,
        )
        return {
            "success": True,
            "message": f"El activo [{asset_data['code']}] posee traspasos asociados y fue marcado como desincorporado.",
            "status": "desincorporado",
        }

    db.execute("DELETE FROM assets WHERE id = ?;", (asset_id,))
    log_audit_event(
        db,
        username=current_user["username"],
        action="ELIMINACION_ACTIVO",
        details=f"Activo [{asset_data['code']}] eliminado de la base de datos",
        user_id=current_user["id"],
        user_name=current_user["name"],
        ip_address=client_ip,
    )
    return {
        "success": True,
        "message": f"Activo [{asset_data['code']}] eliminado exitosamente.",
    }

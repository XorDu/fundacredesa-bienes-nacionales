"""Maintenance records endpoints for SUDEBIP technical sheets (Muebles, Inmuebles, Transporte)."""

import sqlite3
from typing import Dict, List, Optional
import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from database import get_db, log_audit_event, utc_now_iso
from middleware.auth import get_current_user, require_roles
from models.maintenance import MaintenanceCreate, MaintenanceResponse

router = APIRouter(prefix="/api/maintenances", tags=["maintenances"])

PRIVILEGED_ROLES = ["admin", "bienes_nacionales", "presidencia"]


def _row_to_maint_dict(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "scope": row["scope"],
        "assetId": row["asset_id"],
        "assetCode": row["asset_code"] or "",
        "specification": row["specification"],
        "locationOrType": row["location_or_type"] or "",
        "maintenanceType": row["maintenance_type"],
        "activity": row["activity"],
        "materials": row["materials"] or "",
        "costBs": float(row["cost_bs"] or 0.0),
        "maintenanceDate": row["maintenance_date"],
        "notes": row["notes"] or "",
        "createdBy": row["created_by"],
        "createdAt": row["created_at"],
    }


@router.get("", response_model=List[MaintenanceResponse])
def list_maintenances(
    scope: Optional[str] = Query(None, description="muebles | inmuebles | transporte"),
    asset_id: Optional[str] = Query(None, description="Filter by asset ID"),
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Retrieves maintenance records for SUDEBIP sheets and asset histories."""
    query = "SELECT * FROM maintenances WHERE 1=1"
    params = []

    if scope:
        query += " AND scope = ?"
        params.append(scope)
    if asset_id:
        query += " AND asset_id = ?"
        params.append(asset_id)

    query += " ORDER BY maintenance_date DESC, created_at DESC;"
    rows = db.execute(query, tuple(params)).fetchall()
    return [_row_to_maint_dict(r) for r in rows]


@router.post("", response_model=MaintenanceResponse, status_code=status.HTTP_201_CREATED)
def create_maintenance(
    req: MaintenanceCreate,
    request: Request,
    current_user: dict = Depends(require_roles(*PRIVILEGED_ROLES)),
    db: sqlite3.Connection = Depends(get_db),
):
    """Creates a new SUDEBIP maintenance record."""
    asset_code = (req.assetCode or "").strip()
    if req.assetId:
        asset_row = db.execute(
            "SELECT id, code FROM assets WHERE id = ?;", (req.assetId,)
        ).fetchone()
        if not asset_row:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Activo '{req.assetId}' no encontrado",
            )
        if not asset_code:
            asset_code = asset_row["code"]

    maint_id = f"mnt-{uuid.uuid4().hex[:12]}"
    now_iso = utc_now_iso()

    db.execute(
        """
        INSERT INTO maintenances (
            id, scope, asset_id, asset_code, specification, location_or_type,
            maintenance_type, activity, materials, cost_bs, maintenance_date,
            notes, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        """,
        (
            maint_id,
            req.scope,
            req.assetId,
            asset_code,
            req.specification.strip(),
            (req.locationOrType or "").strip(),
            req.maintenanceType,
            req.activity.strip(),
            (req.materials or "").strip(),
            req.costBs,
            req.maintenanceDate,
            (req.notes or "").strip(),
            current_user["name"],
            now_iso,
        ),
    )

    client_ip = request.client.host if request.client else "unknown"
    log_audit_event(
        db,
        username=current_user["username"],
        action="REGISTRO_MANTENIMIENTO",
        details=f"Mantenimiento [{req.scope}/{req.maintenanceType}] registrado: {req.specification.strip()} (Bs. {req.costBs:.2f})",
        user_id=current_user["id"],
        user_name=current_user["name"],
        ip_address=client_ip,
    )

    row = db.execute("SELECT * FROM maintenances WHERE id = ?;", (maint_id,)).fetchone()
    return _row_to_maint_dict(row)


@router.delete("/{maint_id}", response_model=Dict)
def delete_maintenance(
    maint_id: str,
    request: Request,
    current_user: dict = Depends(require_roles(*PRIVILEGED_ROLES)),
    db: sqlite3.Connection = Depends(get_db),
):
    """Deletes a SUDEBIP maintenance record."""
    row = db.execute("SELECT * FROM maintenances WHERE id = ?;", (maint_id,)).fetchone()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Registro de mantenimiento '{maint_id}' no encontrado",
        )

    db.execute("DELETE FROM maintenances WHERE id = ?;", (maint_id,))

    client_ip = request.client.host if request.client else "unknown"
    log_audit_event(
        db,
        username=current_user["username"],
        action="ELIMINACION_MANTENIMIENTO",
        details=f"Mantenimiento [{row['scope']}] '{row['specification']}' eliminado",
        user_id=current_user["id"],
        user_name=current_user["name"],
        ip_address=client_ip,
    )
    return {"success": True, "message": "Registro de mantenimiento eliminado."}

"""Reporting, restricted audit log inspection, sanitized CSV export, and JSON backup/restore."""

import csv
import io
import math
import sqlite3
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, Field

from config import CODIGO_RGBP, NOMBRE_COMPLETO_ORGANO, RESPONSABLE_PATRIMONIAL
from database import get_db, get_department_zone, log_audit_event, utc_now_iso
from middleware.auth import get_current_user, require_roles

router = APIRouter(prefix="/api/reports", tags=["reports"])

AUDIT_ROLES = ["admin", "presidencia", "bienes_nacionales"]
BACKUP_ROLES = ["admin", "presidencia"]


def sanitize_csv_cell(value: Any) -> str:
    """Neutralizes Excel/CSV formula injection prefixes (=, +, -, @, tab, CR)."""
    if value is None:
        return ""
    text = str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


class RestoreBackupRequest(BaseModel):
    """Schema for restoring assets from a JSON backup."""

    assets: List[Dict[str, Any]] = Field(..., min_length=1)
    mode: str = Field("merge", pattern=r"^(merge|replace)$")


@router.get("/audit-log")
def get_audit_log(
    page: int = Query(1, ge=1, description="Page number"),
    limit: int = Query(50, ge=1, le=200, description="Items per page"),
    action: Optional[str] = Query(None, description="Filter by action prefix or code"),
    q: Optional[str] = Query(None, description="Text search filter"),
    current_user: dict = Depends(require_roles(*AUDIT_ROLES)),
    db: sqlite3.Connection = Depends(get_db),
):
    """Retrieves paginated audit log entries (restricted to audit-authorized roles)."""
    offset = (page - 1) * limit

    where_clause = "WHERE 1=1"
    params: List[Any] = []
    if action:
        where_clause += " AND a.action LIKE ?"
        params.append(f"{action}%")
    if q:
        pattern = f"%{q.strip()}%"
        where_clause += " AND (a.username LIKE ? OR a.user_name LIKE ? OR a.details LIKE ? OR a.action LIKE ?)"
        params.extend([pattern] * 4)

    total_items = db.execute(
        f"SELECT COUNT(*) FROM audit_log a {where_clause};", tuple(params)
    ).fetchone()[0]

    sql = f"""
        SELECT a.id, a.timestamp, a.user_id, a.username, a.user_name,
               COALESCE(u.role, 'sistema') AS user_role,
               a.action, a.details, a.ip_address
        FROM audit_log a
        LEFT JOIN users u ON u.id = a.user_id
        {where_clause}
        ORDER BY a.timestamp DESC, a.id DESC
        LIMIT ? OFFSET ?;
    """
    rows = db.execute(sql, tuple(params + [limit, offset])).fetchall()

    items = [
        {
            "id": r["id"],
            "timestamp": r["timestamp"],
            "userId": r["user_id"],
            "username": r["username"],
            "userName": r["user_name"],
            "userRole": r["user_role"],
            "action": r["action"],
            "details": r["details"],
            "ipAddress": r["ip_address"],
        }
        for r in rows
    ]

    total_pages = max(1, math.ceil(total_items / limit)) if limit > 0 else 1

    return {
        "items": items,
        "total": total_items,
        "page": page,
        "pages": total_pages,
        "limit": limit,
    }


@router.get("/audit-log/export/csv")
def export_audit_log_csv(
    action: Optional[str] = Query(None),
    current_user: dict = Depends(require_roles(*AUDIT_ROLES)),
    db: sqlite3.Connection = Depends(get_db),
):
    """Exports the system audit log to a formula-safe UTF-8 CSV file."""
    where_clause = "WHERE 1=1"
    params: List[Any] = []
    if action:
        where_clause += " AND a.action LIKE ?"
        params.append(f"{action}%")

    rows = db.execute(
        f"""
        SELECT a.id, a.timestamp, a.username, a.user_name,
               COALESCE(u.role, 'sistema') AS user_role,
               a.action, a.details, a.ip_address
        FROM audit_log a
        LEFT JOIN users u ON u.id = a.user_id
        {where_clause}
        ORDER BY a.timestamp DESC, a.id DESC;
        """,
        tuple(params),
    ).fetchall()

    output = io.StringIO()
    output.write("\ufeff")
    writer = csv.writer(output, delimiter=";", quoting=csv.QUOTE_MINIMAL)
    writer.writerow(["BITÁCORA DE AUDITORÍA DEL SISTEMA — FUNDACREDESA"])
    writer.writerow([f"Código RGBP: {CODIGO_RGBP}"])
    writer.writerow([])
    writer.writerow(
        ["ID", "Fecha / Hora UTC", "Usuario", "Funcionario", "Rol", "Acción", "Detalle", "IP"]
    )

    for r in rows:
        writer.writerow(
            [
                r["id"],
                sanitize_csv_cell(r["timestamp"]),
                sanitize_csv_cell(r["username"]),
                sanitize_csv_cell(r["user_name"] or ""),
                sanitize_csv_cell(r["user_role"]),
                sanitize_csv_cell(r["action"]),
                sanitize_csv_cell(r["details"] or ""),
                sanitize_csv_cell(r["ip_address"] or ""),
            ]
        )

    csv_data = output.getvalue()
    output.close()
    filename = f"bitacora_auditoria_fundacredesa_{CODIGO_RGBP}.csv"
    return Response(
        content=csv_data,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/summary")
def get_reports_summary(
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Compiles grouped metrics across departments, categories, and operational statuses."""
    by_dept = [
        {
            "department": r["department"],
            "count": r["count"],
            "totalValue": round(r["total_value"], 2),
        }
        for r in db.execute(
            """
            SELECT department, COUNT(*) as count, COALESCE(SUM(value), 0.0) as total_value
            FROM assets GROUP BY department ORDER BY count DESC;
            """
        ).fetchall()
    ]

    by_cat = [
        {
            "category": r["category"],
            "count": r["count"],
            "totalValue": round(r["total_value"], 2),
        }
        for r in db.execute(
            """
            SELECT category, COUNT(*) as count, COALESCE(SUM(value), 0.0) as total_value
            FROM assets GROUP BY category ORDER BY count DESC;
            """
        ).fetchall()
    ]

    by_status = [
        {"status": r["status"], "count": r["count"]}
        for r in db.execute(
            "SELECT status, COUNT(*) as count FROM assets GROUP BY status;"
        ).fetchall()
    ]

    tot_row = db.execute(
        "SELECT COUNT(*), COALESCE(SUM(value), 0.0) FROM assets;"
    ).fetchone()

    return {
        "totalAssets": tot_row[0],
        "totalValue": round(tot_row[1], 2),
        "byDepartment": by_dept,
        "byCategory": by_cat,
        "byStatus": by_status,
    }


@router.get("/export/csv")
def export_assets_csv(
    category: Optional[str] = Query(None),
    department: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Generates an RFC-4180 formula-safe CSV export containing registered national assets."""
    query = "SELECT * FROM assets WHERE 1=1"
    params: List[Any] = []

    if category:
        query += " AND category = ?"
        params.append(category)
    if department:
        query += " AND department = ?"
        params.append(department)
    if status_filter:
        query += " AND status = ?"
        params.append(status_filter)

    query += " ORDER BY code ASC;"
    rows = db.execute(query, tuple(params)).fetchall()

    output = io.StringIO()
    output.write("\ufeff")

    writer = csv.writer(output, delimiter=";", quoting=csv.QUOTE_MINIMAL)
    writer.writerow(["REPÚBLICA BOLIVARIANA DE VENEZUELA"])
    writer.writerow([f"{NOMBRE_COMPLETO_ORGANO} (FUNDACREDESA)"])
    writer.writerow([f"Código RGBP:; {CODIGO_RGBP}"])
    writer.writerow([f"Responsable Patrimonial:; {RESPONSABLE_PATRIMONIAL}"])
    writer.writerow(["INVENTARIO DE BIENES NACIONALES — SUDEBIP"])
    writer.writerow([])
    writer.writerow(
        [
            "ID",
            "Código Bien Nacional",
            "Categoría",
            "Denominación / Descripción",
            "Marca",
            "Modelo",
            "Serial",
            "Departamento / Ubicación",
            "Estatus Operativo",
            "Custodio Responsable",
            "Valor Estimado (USD)",
            "Fecha Adquisición",
            "Zona 3D",
            "Observaciones Técnicas",
            "Fecha Registro",
        ]
    )

    for r in rows:
        writer.writerow(
            [
                sanitize_csv_cell(r["id"]),
                sanitize_csv_cell(r["code"]),
                sanitize_csv_cell(r["category"]),
                sanitize_csv_cell(r["name"]),
                sanitize_csv_cell(r["brand"]),
                sanitize_csv_cell(r["model"]),
                sanitize_csv_cell(r["serial"]),
                sanitize_csv_cell(r["department"]),
                sanitize_csv_cell(r["status"]),
                sanitize_csv_cell(r["responsible"]),
                f"{r['value']:.2f}",
                sanitize_csv_cell(r["acquisition_date"]),
                sanitize_csv_cell(r["zone"] or ""),
                sanitize_csv_cell(r["notes"] or ""),
                sanitize_csv_cell(r["created_at"]),
            ]
        )

    csv_data = output.getvalue()
    output.close()

    filename = f"inventario_bienes_fundacredesa_{CODIGO_RGBP}.csv"
    return Response(
        content=csv_data,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/backup")
def export_full_backup_json(
    current_user: dict = Depends(require_roles(*BACKUP_ROLES)),
    db: sqlite3.Connection = Depends(get_db),
):
    """Exports a full structured JSON backup of assets, transfers, and maintenances."""
    assets = [dict(r) for r in db.execute("SELECT * FROM assets ORDER BY code ASC;").fetchall()]
    transfers = [dict(r) for r in db.execute("SELECT * FROM transfers ORDER BY created_at DESC;").fetchall()]
    maintenances = [dict(r) for r in db.execute("SELECT * FROM maintenances ORDER BY maintenance_date DESC;").fetchall()]

    return {
        "institucion": "FUNDACREDESA",
        "codigoRgbp": CODIGO_RGBP,
        "exportDate": utc_now_iso(),
        "exportedBy": current_user["username"],
        "assets": assets,
        "transfers": transfers,
        "maintenances": maintenances,
    }


@router.post("/restore")
def restore_assets_from_backup(
    req: RestoreBackupRequest,
    request: Request,
    current_user: dict = Depends(require_roles(*BACKUP_ROLES)),
    db: sqlite3.Connection = Depends(get_db),
):
    """Validates and restores/merges assets from a JSON backup into SQLite."""
    inserted = 0
    updated = 0
    skipped = 0
    now_iso = utc_now_iso()

    for raw in req.assets:
        code = str(raw.get("code") or "").strip().upper()
        name = str(raw.get("name") or "").strip()
        dept = str(raw.get("department") or "").strip()
        if not code or not name or not dept:
            skipped += 1
            continue

        zone = get_department_zone(db, dept)
        if zone is None:
            skipped += 1
            continue

        category = str(raw.get("category") or "otro").strip()
        brand = str(raw.get("brand") or "S/M").strip()
        model = str(raw.get("model") or "S/M").strip()
        serial = str(raw.get("serial") or "S/N").strip()
        status_val = str(raw.get("status") or "operativo").strip()
        responsible = str(raw.get("responsible") or "Sin asignar").strip()
        try:
            value = max(0.0, float(raw.get("value") or 0.0))
        except (TypeError, ValueError):
            value = 0.0
        acq_date = str(
            raw.get("acquisitionDate") or raw.get("acquisition_date") or now_iso[:10]
        ).strip()
        notes = str(raw.get("notes") or "").strip()

        existing = db.execute("SELECT id FROM assets WHERE code = ?;", (code,)).fetchone()
        if existing:
            db.execute(
                """
                UPDATE assets
                SET category = ?, name = ?, brand = ?, model = ?, serial = ?,
                    department = ?, status = ?, responsible = ?, value = ?,
                    acquisition_date = ?, notes = ?, zone = ?
                WHERE id = ?;
                """,
                (
                    category,
                    name,
                    brand,
                    model,
                    serial,
                    dept,
                    status_val,
                    responsible,
                    value,
                    acq_date,
                    notes,
                    zone,
                    existing["id"],
                ),
            )
            updated += 1
        else:
            asset_id = str(raw.get("id") or f"ast-{code.lower()}")
            if db.execute("SELECT id FROM assets WHERE id = ?;", (asset_id,)).fetchone():
                import uuid
                asset_id = f"ast-{uuid.uuid4().hex[:12]}"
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
                    code,
                    category,
                    name,
                    brand,
                    model,
                    serial,
                    dept,
                    status_val,
                    responsible,
                    value,
                    acq_date,
                    notes,
                    zone,
                    now_iso,
                ),
            )
            inserted += 1

    if inserted == 0 and updated == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se encontraron activos válidos para importar en el respaldo JSON.",
        )

    client_ip = request.client.host if request.client else "unknown"
    log_audit_event(
        db,
        username=current_user["username"],
        action="RESTAURACION_RESPALDO",
        details=f"Importación JSON completada: {inserted} insertados, {updated} actualizados, {skipped} omitidos",
        user_id=current_user["id"],
        user_name=current_user["name"],
        ip_address=client_ip,
    )

    return {
        "success": True,
        "inserted": inserted,
        "updated": updated,
        "skipped": skipped,
        "message": f"Respaldo procesado: {inserted} nuevos, {updated} actualizados ({skipped} omitidos).",
    }

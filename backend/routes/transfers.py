"""Asset transfer workflow routes enforcing the 4-signature institutional protocol."""

from datetime import datetime, timezone
import hashlib
import hmac
import sqlite3
from typing import Dict, List, Optional
import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from config import HMAC_SIGNATURE_KEY
from database import get_db, get_department_zone, log_audit_event, utc_now_iso
from middleware.auth import get_current_user
from models.transfer import (
    CancelTransferRequest,
    SignatureInfo,
    SignatureRequest,
    TransferCreate,
    TransferResponse,
)

router = APIRouter(prefix="/api/transfers", tags=["transfers"])

SLOT_KEYS = ["presidencia", "emisor", "receptor", "bienes_nacionales"]


def _compute_signature_hmac(
    transfer_id: str,
    folio: str,
    asset_id: str,
    slot: str,
    user_id: str,
    signed_at: str,
) -> str:
    """Computes a server-keyed HMAC-SHA256 seal binding transfer, asset, slot, and signer."""
    payload = f"{transfer_id}|{folio}|{asset_id}|{slot}|{user_id}|{signed_at}"
    digest = hmac.new(
        HMAC_SIGNATURE_KEY, payload.encode("utf-8"), hashlib.sha256
    ).hexdigest()[:20].upper()
    return f"HMAC-SHA256-{digest}"


def build_transfer_response(
    transfer_row: sqlite3.Row, db: sqlite3.Connection
) -> dict:
    """Fetches associated signatures and compiles the full TransferResponse dictionary."""
    sig_rows = db.execute(
        """
        SELECT slot_key, signed, signer_name, signer_role, signed_at, signature_hash
        FROM transfer_signatures WHERE transfer_id = ?;
        """,
        (transfer_row["id"],),
    ).fetchall()

    sigs_dict = {
        "presidencia": SignatureInfo(),
        "emisor": SignatureInfo(),
        "receptor": SignatureInfo(),
        "bienes_nacionales": SignatureInfo(),
    }

    for sr in sig_rows:
        slot = sr["slot_key"]
        if slot in sigs_dict:
            sigs_dict[slot] = SignatureInfo(
                signed=bool(sr["signed"]),
                name=sr["signer_name"],
                role=sr["signer_role"],
                date=sr["signed_at"],
                hash=sr["signature_hash"],
            )

    row_keys = transfer_row.keys()
    return {
        "id": transfer_row["id"],
        "folio": transfer_row["folio"],
        "assetId": transfer_row["asset_id"],
        "assetCode": transfer_row["asset_code"],
        "assetName": transfer_row["asset_name"],
        "assetSerial": transfer_row["asset_serial"] or "",
        "originDept": transfer_row["origin_dept"],
        "destDept": transfer_row["dest_dept"],
        "reason": transfer_row["reason"],
        "notes": transfer_row["notes"] or "",
        "transferCode": (transfer_row["transfer_code"] or "")
        if "transfer_code" in row_keys
        else "",
        "status": transfer_row["status"],
        "cancelReason": transfer_row["cancel_reason"],
        "createdBy": transfer_row["created_by"],
        "createdAt": transfer_row["created_at"],
        "signatures": sigs_dict,
    }


@router.get("", response_model=List[TransferResponse])
def list_transfers(
    status_filter: Optional[str] = Query(None, alias="status"),
    limit: int = Query(500, ge=1, le=2000),
    offset: int = Query(0, ge=0),
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Retrieves asset transfers, optionally filtered by status."""
    query = "SELECT * FROM transfers WHERE 1=1"
    params = []

    if status_filter:
        query += " AND status = ?"
        params.append(status_filter)

    query += " ORDER BY created_at DESC LIMIT ? OFFSET ?;"
    params.extend([limit, offset])

    rows = db.execute(query, tuple(params)).fetchall()
    return [build_transfer_response(row, db) for row in rows]


@router.get("/{transfer_id}", response_model=TransferResponse)
def get_transfer_by_id(
    transfer_id: str,
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Retrieves a specific transfer record including the 4 signature slots."""
    row = db.execute("SELECT * FROM transfers WHERE id = ?;", (transfer_id,)).fetchone()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Traspaso con ID '{transfer_id}' no encontrado",
        )
    return build_transfer_response(row, db)


@router.get("/{transfer_id}/verify", response_model=Dict)
def verify_transfer_signatures(
    transfer_id: str,
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Verifies HMAC-SHA256 integrity of electronic signatures on a transfer."""
    transfer = db.execute("SELECT * FROM transfers WHERE id = ?;", (transfer_id,)).fetchone()
    if not transfer:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Traspaso '{transfer_id}' no encontrado",
        )

    sigs = db.execute(
        """
        SELECT slot_key, signed, signer_user_id, signer_name, signed_at, signature_hash
        FROM transfer_signatures WHERE transfer_id = ?;
        """,
        (transfer_id,),
    ).fetchall()

    results = {}
    for s in sigs:
        if not s["signed"]:
            results[s["slot_key"]] = {"signed": False, "valid": None}
            continue
        if (s["signature_hash"] or "").startswith("HMAC-SHA256-") and s["signer_user_id"]:
            expected = _compute_signature_hmac(
                transfer_id,
                transfer["folio"],
                transfer["asset_id"],
                s["slot_key"],
                s["signer_user_id"],
                s["signed_at"],
            )
            results[s["slot_key"]] = {
                "signed": True,
                "valid": hmac.compare_digest(expected, s["signature_hash"]),
                "signer": s["signer_name"],
            }
        else:
            results[s["slot_key"]] = {
                "signed": True,
                "valid": None,
                "note": "Firma heredada previa a HMAC-v2",
                "signer": s["signer_name"],
            }

    return {"transferId": transfer_id, "folio": transfer["folio"], "slots": results}


@router.post("", response_model=TransferResponse, status_code=status.HTTP_201_CREATED)
def create_transfer(
    req: TransferCreate,
    request: Request,
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Initiates an institutional transfer request for a national asset."""
    asset = db.execute("SELECT * FROM assets WHERE id = ?;", (req.assetId,)).fetchone()
    if not asset:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"El activo ID '{req.assetId}' no existe en el inventario",
        )

    if asset["status"] == "desincorporado":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se pueden emitir traspasos para activos desincorporados",
        )

    dest_clean = req.destDept.strip()
    if get_department_zone(db, dest_clean) is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El departamento destino '{dest_clean}' no existe en el catálogo oficial.",
        )

    if asset["department"] == dest_clean:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El departamento de destino no puede ser idéntico al de origen",
        )

    # Prevent multiple concurrent open transfers on the same asset
    existing_open = db.execute(
        """
        SELECT folio FROM transfers
        WHERE asset_id = ? AND status IN ('iniciado', 'en_proceso');
        """,
        (asset["id"],),
    ).fetchone()
    if existing_open:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"El activo [{asset['code']}] ya tiene un traspaso activo en curso "
                f"({existing_open['folio']}). Complete o anule el existente primero."
            ),
        )

    # Department authorization check (Admin cannot initiate transfers for other depts)
    user_role = current_user["role"]
    user_dept = current_user["department"]
    if user_role not in ["presidencia", "bienes_nacionales"]:
        if asset["department"] != user_dept:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Solo el custodio emisor ({asset['department']}), Bienes Nacionales o Presidencia pueden iniciar este traspaso",
            )

    transfer_code = (req.transferCode or "").strip()
    if transfer_code and not transfer_code.isdigit():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El código de traspaso debe ser numérico",
        )

    # Generate collision-free sequential folio per year
    year = datetime.now(timezone.utc).year
    folio_prefix = f"ACTA-TRAS-{year}-"
    existing_folios = db.execute(
        "SELECT folio FROM transfers WHERE folio LIKE ?;", (folio_prefix + "%",)
    ).fetchall()
    max_seq = 0
    for f_row in existing_folios:
        tail = f_row["folio"].replace(folio_prefix, "")
        if tail.isdigit():
            max_seq = max(max_seq, int(tail))

    folio = f"{folio_prefix}{max_seq + 1:04d}"
    transfer_id = f"tras-{uuid.uuid4().hex[:12]}"
    now_iso = utc_now_iso()

    db.execute(
        """
        INSERT INTO transfers (
            id, folio, asset_id, asset_code, asset_name, asset_serial,
            origin_dept, dest_dept, reason, notes, transfer_code, status, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'iniciado', ?, ?);
        """,
        (
            transfer_id,
            folio,
            asset["id"],
            asset["code"],
            asset["name"],
            asset["serial"],
            asset["department"],
            dest_clean,
            req.reason.strip(),
            (req.notes or "").strip(),
            transfer_code,
            f"{current_user['name']} ({current_user['department']})",
            now_iso,
        ),
    )

    for slot in SLOT_KEYS:
        db.execute(
            """
            INSERT INTO transfer_signatures (
                transfer_id, slot_key, signed, signer_user_id, signer_name,
                signer_role, signed_at, signature_hash
            ) VALUES (?, ?, 0, NULL, NULL, NULL, NULL, NULL);
            """,
            (transfer_id, slot),
        )

    client_ip = request.client.host if request.client else "unknown"
    code_log = f" (Cód: {transfer_code})" if transfer_code else ""
    log_audit_event(
        db,
        username=current_user["username"],
        action="CREACION_TRASPASO",
        details=f"Traspaso [{folio}]{code_log} iniciado para [{asset['code']}] {asset['department']} -> {dest_clean}",
        user_id=current_user["id"],
        user_name=current_user["name"],
        ip_address=client_ip,
    )

    new_transfer = db.execute("SELECT * FROM transfers WHERE id = ?;", (transfer_id,)).fetchone()
    return build_transfer_response(new_transfer, db)


@router.post("/{transfer_id}/sign", response_model=TransferResponse)
def sign_transfer(
    transfer_id: str,
    req: SignatureRequest,
    request: Request,
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Applies an HMAC-verified digital signature to an institutional transfer slot."""
    slot = req.slot

    transfer = db.execute("SELECT * FROM transfers WHERE id = ?;", (transfer_id,)).fetchone()
    if not transfer:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Traspaso '{transfer_id}' no encontrado",
        )

    if transfer["status"] in ["completado", "cancelado"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El traspaso se encuentra en estado '{transfer['status']}' y no admite más firmas",
        )

    asset_row = db.execute(
        "SELECT status FROM assets WHERE id = ?;", (transfer["asset_id"],)
    ).fetchone()
    if not asset_row or asset_row["status"] == "desincorporado":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El bien asociado fue desincorporado y no puede completar el traspaso.",
        )

    all_sigs = {
        r["slot_key"]: dict(r)
        for r in db.execute(
            "SELECT * FROM transfer_signatures WHERE transfer_id = ?;",
            (transfer_id,),
        ).fetchall()
    }
    sig_row = all_sigs.get(slot)
    if sig_row and sig_row["signed"] == 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El renglón '{slot}' ya ha sido firmado por {sig_row['signer_name']}",
        )

    # Strict separation of duties: same user cannot sign two different slots on the same acta
    for other_slot, other_data in all_sigs.items():
        if other_data.get("signed") == 1 and other_data.get("signer_user_id") == current_user["id"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    f"Separación de funciones: ya firmó el renglón '{other_slot}' en esta acta "
                    "y no puede firmar múltiples casillas del mismo traspaso."
                ),
            )

    # Strict Institutional Role Validation (Admin NEVER signs)
    user_role = current_user["role"]
    user_dept = current_user["department"]
    origin_dept = transfer["origin_dept"]
    dest_dept = transfer["dest_dept"]

    if user_role == "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="El rol Administrador no tiene atribuciones para firmar actas de traspaso.",
        )

    can_sign = False
    signer_title = ""

    if slot == "presidencia":
        if user_role == "presidencia":
            can_sign = True
            signer_title = "Presidencia (Máxima Autoridad)"
    elif slot == "emisor":
        if user_dept == origin_dept or user_role == "presidencia":
            can_sign = True
            signer_title = f"Custodio Emisor ({origin_dept})"
    elif slot == "receptor":
        if user_dept == dest_dept or user_role == "presidencia":
            can_sign = True
            signer_title = f"Custodio Receptor ({dest_dept})"
    elif slot == "bienes_nacionales":
        if user_role == "bienes_nacionales":
            # Require the 3 operational/authority signatures before final patrimonial validation
            prereqs = ("presidencia", "emisor", "receptor")
            missing = [p for p in prereqs if not all_sigs.get(p, {}).get("signed")]
            if missing:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=(
                        "Bienes Nacionales realiza el cierre y validación final: "
                        f"faltan las firmas de {', '.join(missing)}."
                    ),
                )
            can_sign = True
            signer_title = "Coord. Bienes Nacionales"

    if not can_sign:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"No posee las credenciales requeridas para firmar en el renglón '{slot}'.",
        )

    now_iso = utc_now_iso()
    sig_hash = _compute_signature_hmac(
        transfer_id,
        transfer["folio"],
        transfer["asset_id"],
        slot,
        current_user["id"],
        now_iso,
    )

    # Atomic conditional update preventing race conditions
    cur = db.execute(
        """
        UPDATE transfer_signatures
        SET signed = 1, signer_user_id = ?, signer_name = ?, signer_role = ?,
            signed_at = ?, signature_hash = ?
        WHERE transfer_id = ? AND slot_key = ? AND signed = 0;
        """,
        (
            current_user["id"],
            current_user["name"],
            signer_title,
            now_iso,
            sig_hash,
            transfer_id,
            slot,
        ),
    )
    if cur.rowcount == 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"El renglón '{slot}' fue firmado simultáneamente por otro usuario.",
        )

    signed_count = db.execute(
        "SELECT COUNT(*) FROM transfer_signatures WHERE transfer_id = ? AND signed = 1;",
        (transfer_id,),
    ).fetchone()[0]

    client_ip = request.client.host if request.client else "unknown"

    if signed_count == 4:
        db.execute(
            "UPDATE transfers SET status = 'completado' WHERE id = ?;",
            (transfer_id,),
        )

        dest_zone = get_department_zone(db, dest_dept) or "presidencia"

        # Assign custodian from the RECEPTOR signature (not whoever applied the 4th signature!)
        receptor_sig = db.execute(
            "SELECT signer_name FROM transfer_signatures WHERE transfer_id = ? AND slot_key = 'receptor';",
            (transfer_id,),
        ).fetchone()
        new_custodian = (
            receptor_sig["signer_name"] if receptor_sig and receptor_sig["signer_name"] else current_user["name"]
        )

        db.execute(
            """
            UPDATE assets
            SET department = ?, zone = ?, responsible = ?
            WHERE id = ?;
            """,
            (
                dest_dept,
                dest_zone,
                f"{new_custodian} ({dest_dept})",
                transfer["asset_id"],
            ),
        )

        log_audit_event(
            db,
            username=current_user["username"],
            action="TRASPASO_COMPLETADO",
            details=(
                f"Traspaso [{transfer['folio']}] completado con 4/4 firmas. "
                f"Activo [{transfer['asset_code']}] reubicado en {dest_dept} bajo custodia de {new_custodian}."
            ),
            user_id=current_user["id"],
            user_name=current_user["name"],
            ip_address=client_ip,
        )
    else:
        db.execute(
            "UPDATE transfers SET status = 'en_proceso' WHERE id = ?;",
            (transfer_id,),
        )
        log_audit_event(
            db,
            username=current_user["username"],
            action="FIRMA_TRASPASO",
            details=f"Firma asentada en renglón [{slot}] para traspaso [{transfer['folio']}] ({signed_count}/4)",
            user_id=current_user["id"],
            user_name=current_user["name"],
            ip_address=client_ip,
        )

    updated_transfer = db.execute("SELECT * FROM transfers WHERE id = ?;", (transfer_id,)).fetchone()
    return build_transfer_response(updated_transfer, db)


@router.post("/{transfer_id}/cancel", response_model=TransferResponse)
def cancel_transfer(
    transfer_id: str,
    req: CancelTransferRequest,
    request: Request,
    current_user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Cancels an in-progress transfer (authorized only for Presidencia or Bienes Nacionales)."""
    if current_user["role"] not in ["presidencia", "bienes_nacionales"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Solo la Presidencia o la Coordinación de Bienes Nacionales pueden anular un traspaso",
        )

    transfer = db.execute("SELECT * FROM transfers WHERE id = ?;", (transfer_id,)).fetchone()
    if not transfer:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Traspaso '{transfer_id}' no encontrado",
        )

    if transfer["status"] == "completado":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se puede anular un traspaso que ya ha sido completado y ejecutado",
        )

    if transfer["status"] == "cancelado":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El traspaso ya se encontraba anulado",
        )

    cancel_note = f"Anulado por {current_user['name']} ({current_user['role']}): {req.reason.strip()}"
    db.execute(
        "UPDATE transfers SET status = 'cancelado', cancel_reason = ? WHERE id = ?;",
        (cancel_note, transfer_id),
    )

    client_ip = request.client.host if request.client else "unknown"
    log_audit_event(
        db,
        username=current_user["username"],
        action="ANULACION_TRASPASO",
        details=f"Traspaso [{transfer['folio']}] anulado. Motivo: {req.reason.strip()}",
        user_id=current_user["id"],
        user_name=current_user["name"],
        ip_address=client_ip,
    )

    updated = db.execute("SELECT * FROM transfers WHERE id = ?;", (transfer_id,)).fetchone()
    return build_transfer_response(updated, db)

"""Database connection and initialization module for SQLite.

Defines table schemas, safe schema migrations, indexes, seed data for
FUNDACREDESA departments, default users, sample assets, maintenances,
and audit logging utilities.
"""

from contextlib import contextmanager
from datetime import datetime, timezone
import hashlib
import hmac
import sqlite3
from typing import Generator, Optional
import bcrypt

from config import DATABASE_PATH, HMAC_SIGNATURE_KEY


def utc_now_iso() -> str:
    """Returns the current UTC timestamp in ISO-8601 format with 'Z' suffix."""
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def normalize_username(username: str) -> str:
    """Normalizes usernames consistently across auth and user management."""
    return (username or "").strip().lower()


# 13 Official FUNDACREDESA Departments
FUNDA_DEPARTMENTS_DATA = [
    {"id": "presidencia", "name": "Presidencia", "zone": "presidencia"},
    {
        "id": "dir_invest",
        "name": "Dirección General de Investigación",
        "zone": "dir_invest",
    },
    {
        "id": "planificacion",
        "name": "Planificación, Presupuesto y Organización",
        "zone": "planificacion",
    },
    {
        "id": "salud_nutric",
        "name": "Área de Salud y Nutrición",
        "zone": "salud_nutric",
    },
    {
        "id": "atencion",
        "name": "Oficina de Atención Ciudadana",
        "zone": "atencion",
    },
    {
        "id": "ciencias_soc",
        "name": "Dir. Investigación en Ciencias Sociales",
        "zone": "ciencias_soc",
    },
    {
        "id": "est_poblac",
        "name": "Dir. de Estudios Poblacionales",
        "zone": "est_poblac",
    },
    {
        "id": "auxologia",
        "name": "Dep. de Auxología / Ciencias Biológicas",
        "zone": "auxologia",
    },
    {
        "id": "tic",
        "name": "Tecnologías de la Información (TIC)",
        "zone": "tic",
    },
    {
        "id": "administracion",
        "name": "Administración y Finanzas",
        "zone": "administracion",
    },
    {
        "id": "rrhh",
        "name": "Recursos Humanos / Gestión Humana",
        "zone": "rrhh",
    },
    {
        "id": "familia",
        "name": "Dep. de Familia e Investigaciones Sociales",
        "zone": "familia",
    },
    {
        "id": "archivo",
        "name": "Archivo General y Operaciones",
        "zone": "archivo",
    },
]

# Initial Demo Seed Users (change default passwords via /api/auth/change-password in production)
DEFAULT_USERS_DATA = [
    {
        "id": "u-presidencia",
        "username": "presidencia",
        "password": "presidencia123",
        "name": "Despacho de Presidencia",
        "department": "Presidencia",
        "role": "presidencia",
    },
    {
        "id": "u-bienes",
        "username": "bienes",
        "password": "bienes123",
        "name": "Coord. Bienes Nacionales",
        "department": "Archivo General y Operaciones",
        "role": "bienes_nacionales",
    },
    {
        "id": "u-admin",
        "username": "admin",
        "password": "admin123",
        "name": "Administrador del Sistema",
        "department": "Presidencia",
        "role": "admin",
    },
    {
        "id": "u-tic",
        "username": "coord.tic",
        "password": "tic123",
        "name": "Coord. Tecnologías de la Información",
        "department": "Tecnologías de la Información (TIC)",
        "role": "user",
    },
    {
        "id": "u-finanzas",
        "username": "coord.finanzas",
        "password": "finanzas123",
        "name": "Coord. Administración y Finanzas",
        "department": "Administración y Finanzas",
        "role": "user",
    },
    {
        "id": "u-planificacion",
        "username": "coord.planificacion",
        "password": "plan123",
        "name": "Coord. Planificación y Presupuesto",
        "department": "Planificación, Presupuesto y Organización",
        "role": "user",
    },
    {
        "id": "u-investigacion",
        "username": "coord.investigacion",
        "password": "invest123",
        "name": "Dir. General de Investigación",
        "department": "Dirección General de Investigación",
        "role": "user",
    },
    {
        "id": "u-operaciones",
        "username": "coord.operaciones",
        "password": "oper123",
        "name": "Coord. Archivo General y Operaciones",
        "department": "Archivo General y Operaciones",
        "role": "user",
    },
    {
        "id": "u-atencion",
        "username": "coord.atencion",
        "password": "atencion123",
        "name": "Coord. Atención Ciudadana",
        "department": "Oficina de Atención Ciudadana",
        "role": "user",
    },
    {
        "id": "u-estudios",
        "username": "coord.estudios",
        "password": "estudios123",
        "name": "Dir. de Estudios Poblacionales",
        "department": "Dir. de Estudios Poblacionales",
        "role": "user",
    },
]

# Initial Sample Assets
SAMPLE_ASSETS_DATA = [
    {
        "id": "1",
        "code": "FUNDA-PC-2026-0001",
        "category": "computadora",
        "name": "Workstation Dell Precision 5820 (Procesamiento Estadístico)",
        "brand": "Dell",
        "model": "Precision 5820 Tower",
        "serial": "DP58-9941-K8X",
        "department": "Tecnologías de la Información (TIC)",
        "status": "operativo",
        "responsible": "Coord. Tecnologías de la Información (TIC)",
        "acquisition_date": "2024-03-15",
        "value": 1850.00,
        "notes": "Servidor de cómputo local para microdatos demográficos y encuestas nacionales.",
        "zone": "tic",
    },
    {
        "id": "2",
        "code": "FUNDA-PC-2026-0002",
        "category": "computadora",
        "name": "Laptop Ejecutiva HP EliteBook 840 G8",
        "brand": "HP",
        "model": "EliteBook 840 G8",
        "serial": "5CG2041KPQ",
        "department": "Presidencia",
        "status": "operativo",
        "responsible": "Despacho de Presidencia",
        "acquisition_date": "2024-01-20",
        "value": 1200.00,
        "notes": "Equipo institucional de alta movilidad para despacho y articulación ministerial.",
        "zone": "presidencia",
    },
    {
        "id": "3",
        "code": "FUNDA-MB-2026-0001",
        "category": "mobiliario",
        "name": "Silla Ergonómica Alta Gama Herman Miller Aeron",
        "brand": "Herman Miller",
        "model": "Aeron Size B",
        "serial": "HM-AER-2023-88",
        "department": "Dirección General de Investigación",
        "status": "operativo",
        "responsible": "Dir. General de Investigación",
        "acquisition_date": "2023-08-10",
        "value": 890.00,
        "notes": "Silla con soporte lumbar PostureFit SL para jornadas de análisis documental.",
        "zone": "dir_invest",
    },
    {
        "id": "4",
        "code": "FUNDA-IMP-2026-0001",
        "category": "impresora",
        "name": "Multifuncional Departamental HP LaserJet Enterprise Flow M630",
        "brand": "HP",
        "model": "LaserJet Flow M630z",
        "serial": "CNB1984210",
        "department": "Administración y Finanzas",
        "status": "mantenimiento",
        "responsible": "Coord. Administración y Finanzas",
        "acquisition_date": "2022-11-05",
        "value": 1450.00,
        "notes": "En servicio por reemplazo de rodillo fusor y mantenimiento de bandeja dúplex.",
        "zone": "administracion",
    },
    {
        "id": "5",
        "code": "FUNDA-SRV-2026-0001",
        "category": "servidor",
        "name": "Servidor de Archivo Histórico Dell PowerEdge R740",
        "brand": "Dell",
        "model": "PowerEdge R740 2U",
        "serial": "PE74-4410-X99",
        "department": "Archivo General y Operaciones",
        "status": "operativo",
        "responsible": "Coord. Archivo General y Operaciones",
        "acquisition_date": "2023-05-18",
        "value": 4600.00,
        "notes": "Almacenamiento RAID-6 para actas históricas del Estudio Nacional de Crecimiento.",
        "zone": "archivo",
    },
    {
        "id": "6",
        "code": "FUNDA-PC-2026-0003",
        "category": "computadora",
        "name": "All-in-One Lenovo ThinkCentre M90a Gen 3",
        "brand": "Lenovo",
        "model": "ThinkCentre M90a Gen3",
        "serial": "MJ09XKL8",
        "department": "Oficina de Atención Ciudadana",
        "status": "operativo",
        "responsible": "Coord. Atención Ciudadana",
        "acquisition_date": "2024-04-12",
        "value": 980.00,
        "notes": "Estación de registro presencial y recepción de solicitudes del poder popular.",
        "zone": "atencion",
    },
]

SAMPLE_MAINTENANCES_DATA = [
    {
        "id": "mnt-001",
        "scope": "muebles",
        "asset_id": "4",
        "asset_code": "FUNDA-IMP-2026-0001",
        "specification": "Multifuncional HP LaserJet Flow M630",
        "location_or_type": "Administración y Finanzas",
        "maintenance_type": "correctivo",
        "activity": "Mantenimiento de fusor, lubricación de rodillos y cambio de kit de tracción",
        "materials": "Kit fusor HP, rodillo de arrastre",
        "cost_bs": 1820.00,
        "maintenance_date": "2026-07-22",
        "notes": "Registrado según Ficha SUDEBIP Bienes Muebles",
        "created_by": "Coord. Bienes Nacionales",
    },
    {
        "id": "mnt-002",
        "scope": "inmuebles",
        "asset_id": None,
        "asset_code": "04927",
        "specification": "QTA CALEI (Sede Altamira)",
        "location_or_type": "ALTAMIRA",
        "maintenance_type": "correctivo",
        "activity": "Mantenimiento y acondicionamiento de consultorio médico y sistema eléctrico",
        "materials": "2 galones de pintura, 18 luminarias LED, ducto A/C",
        "cost_bs": 73602.00,
        "maintenance_date": "2023-04-18",
        "notes": "Inmueble sede oficial FUNDACREDESA",
        "created_by": "Coord. Bienes Nacionales",
    },
    {
        "id": "mnt-003",
        "scope": "transporte",
        "asset_id": None,
        "asset_code": "1003",
        "specification": "Chery Pickup",
        "location_or_type": "Terrestre",
        "maintenance_type": "preventivo",
        "activity": "Cambio de filtros de aire, cambio de aceite y recarga de aire acondicionado",
        "materials": "Filtro de aire, Aceite 20W50, Gas R-134",
        "cost_bs": 195000.00,
        "maintenance_date": "2023-07-04",
        "notes": "Parque automotor institucional",
        "created_by": "Coord. Bienes Nacionales",
    },
]


def hash_password(password: str) -> str:
    """Generates a secure bcrypt salt and hash for the plain text password."""
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verifies a plain text password against a stored bcrypt hash."""
    if not plain_password or not hashed_password:
        return False
    try:
        return bcrypt.checkpw(
            plain_password.encode("utf-8"), hashed_password.encode("utf-8")
        )
    except ValueError:
        return False


@contextmanager
def get_db_connection() -> Generator[sqlite3.Connection, None, None]:
    """Provides a transactional database connection context with row factories."""
    conn = sqlite3.connect(DATABASE_PATH, timeout=20.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA busy_timeout = 5000;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_db():
    """FastAPI dependency yielding database connections."""
    with get_db_connection() as conn:
        yield conn


def get_department_zone(conn: sqlite3.Connection, department_name: str) -> Optional[str]:
    """Returns the 3D zone for an official department name, or None if invalid."""
    row = conn.execute(
        "SELECT zone FROM departments WHERE name = ?;", (department_name,)
    ).fetchone()
    return row["zone"] if row else None


def init_db() -> None:
    """Creates database tables, applies migrations, creates indexes, and seeds data."""
    with get_db_connection() as conn:
        cursor = conn.cursor()
        cursor.execute("PRAGMA journal_mode = WAL;")

        # 1. Departments Table
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS departments (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                zone TEXT NOT NULL
            );
            """
        )

        # 2. Users Table
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                username TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                name TEXT NOT NULL,
                department TEXT NOT NULL,
                role TEXT NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 1,
                token_version INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );
            """
        )

        # Safe column migrations for pre-existing users table
        user_cols = {
            col[1] for col in cursor.execute("PRAGMA table_info(users);").fetchall()
        }
        if "is_active" not in user_cols:
            cursor.execute(
                "ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;"
            )
        if "token_version" not in user_cols:
            cursor.execute(
                "ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;"
            )

        # 3. Assets Table
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS assets (
                id TEXT PRIMARY KEY,
                code TEXT NOT NULL UNIQUE,
                category TEXT NOT NULL,
                name TEXT NOT NULL,
                brand TEXT NOT NULL,
                model TEXT NOT NULL,
                serial TEXT NOT NULL,
                department TEXT NOT NULL,
                status TEXT NOT NULL,
                responsible TEXT NOT NULL,
                value REAL NOT NULL DEFAULT 0.0,
                acquisition_date TEXT NOT NULL,
                notes TEXT,
                zone TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            """
        )

        # 4. Transfers Table
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS transfers (
                id TEXT PRIMARY KEY,
                folio TEXT NOT NULL UNIQUE,
                asset_id TEXT NOT NULL,
                asset_code TEXT NOT NULL,
                asset_name TEXT NOT NULL,
                asset_serial TEXT,
                origin_dept TEXT NOT NULL,
                dest_dept TEXT NOT NULL,
                reason TEXT NOT NULL,
                notes TEXT,
                transfer_code TEXT DEFAULT '',
                status TEXT NOT NULL DEFAULT 'iniciado',
                cancel_reason TEXT,
                created_by TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE RESTRICT
            );
            """
        )

        transfer_cols = {
            col[1] for col in cursor.execute("PRAGMA table_info(transfers);").fetchall()
        }
        if "transfer_code" not in transfer_cols:
            cursor.execute(
                "ALTER TABLE transfers ADD COLUMN transfer_code TEXT DEFAULT '';"
            )

        # 5. Transfer Signatures Table
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS transfer_signatures (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                transfer_id TEXT NOT NULL,
                slot_key TEXT NOT NULL,
                signed INTEGER NOT NULL DEFAULT 0,
                signer_user_id TEXT,
                signer_name TEXT,
                signer_role TEXT,
                signed_at TEXT,
                signature_hash TEXT,
                UNIQUE (transfer_id, slot_key),
                FOREIGN KEY (transfer_id) REFERENCES transfers(id) ON DELETE CASCADE
            );
            """
        )

        sig_cols = {
            col[1]
            for col in cursor.execute("PRAGMA table_info(transfer_signatures);").fetchall()
        }
        if "signer_user_id" not in sig_cols:
            cursor.execute(
                "ALTER TABLE transfer_signatures ADD COLUMN signer_user_id TEXT;"
            )

        # 6. Maintenances Table (SUDEBIP)
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS maintenances (
                id TEXT PRIMARY KEY,
                scope TEXT NOT NULL,
                asset_id TEXT,
                asset_code TEXT DEFAULT '',
                specification TEXT NOT NULL,
                location_or_type TEXT DEFAULT '',
                maintenance_type TEXT NOT NULL,
                activity TEXT NOT NULL,
                materials TEXT DEFAULT '',
                cost_bs REAL NOT NULL DEFAULT 0.0,
                maintenance_date TEXT NOT NULL,
                notes TEXT DEFAULT '',
                created_by TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE SET NULL
            );
            """
        )

        # 7. Audit Log Table
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS audit_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                user_id TEXT,
                username TEXT NOT NULL,
                user_name TEXT,
                action TEXT NOT NULL,
                details TEXT,
                ip_address TEXT
            );
            """
        )

        # Indexes for query performance
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_assets_dept ON assets(department);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_assets_cat ON assets(category);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_assets_status ON assets(status);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_transfers_asset ON transfers(asset_id);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_transfers_status ON transfers(status);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_transfers_created ON transfers(created_at DESC);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log(timestamp DESC);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_maint_scope ON maintenances(scope);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_maint_asset ON maintenances(asset_id);")

        # Seed Departments
        cursor.execute("SELECT COUNT(*) FROM departments;")
        if cursor.fetchone()[0] == 0:
            for dept in FUNDA_DEPARTMENTS_DATA:
                cursor.execute(
                    "INSERT INTO departments (id, name, zone) VALUES (?, ?, ?);",
                    (dept["id"], dept["name"], dept["zone"]),
                )

        # Seed Users
        cursor.execute("SELECT COUNT(*) FROM users;")
        if cursor.fetchone()[0] == 0:
            now_iso = utc_now_iso()
            for user in DEFAULT_USERS_DATA:
                hashed = hash_password(user["password"])
                cursor.execute(
                    """
                    INSERT INTO users (
                        id, username, password_hash, name, department, role,
                        is_active, token_version, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?);
                    """,
                    (
                        user["id"],
                        normalize_username(user["username"]),
                        hashed,
                        user["name"],
                        user["department"],
                        user["role"],
                        now_iso,
                    ),
                )

        # Seed Assets
        cursor.execute("SELECT COUNT(*) FROM assets;")
        if cursor.fetchone()[0] == 0:
            now_iso = utc_now_iso()
            for asset in SAMPLE_ASSETS_DATA:
                cursor.execute(
                    """
                    INSERT INTO assets (
                        id, code, category, name, brand, model, serial,
                        department, status, responsible, value, acquisition_date,
                        notes, zone, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                    """,
                    (
                        asset["id"],
                        asset["code"],
                        asset["category"],
                        asset["name"],
                        asset["brand"],
                        asset["model"],
                        asset["serial"],
                        asset["department"],
                        asset["status"],
                        asset["responsible"],
                        asset["value"],
                        asset["acquisition_date"],
                        asset["notes"],
                        asset["zone"],
                        now_iso,
                    ),
                )

        # Seed Sample Transfer (demonstrative transfer with 2/4 signatures)
        cursor.execute("SELECT COUNT(*) FROM transfers;")
        if cursor.fetchone()[0] == 0:
            cursor.execute(
                """
                INSERT INTO transfers (
                    id, folio, asset_id, asset_code, asset_name, asset_serial,
                    origin_dept, dest_dept, reason, notes, status, created_by, created_at
                ) VALUES (
                    'tras-2026-0001',
                    'ACTA-TRAS-2026-0001',
                    '1',
                    'FUNDA-PC-2026-0001',
                    'Workstation Dell Precision 5820 (Procesamiento Estadístico)',
                    'DP58-9941-K8X',
                    'Tecnologías de la Información (TIC)',
                    'Presidencia',
                    'Reasignación de estación de alto cómputo para el procesamiento directo de microdatos y formulación de metas presidenciales.',
                    'Incluye doble monitor y periféricos originales revisados por soporte técnico.',
                    'en_proceso',
                    'Coord. Tecnologías de la Información (TIC)',
                    '2026-11-02T10:30:00.000Z'
                );
                """
            )
            sig_pres = (
                "HMAC-SHA256-"
                + hmac.new(
                    HMAC_SIGNATURE_KEY,
                    b"tras-2026-0001|ACTA-TRAS-2026-0001|1|presidencia|u-presidencia|2026-11-02T11:45:10.000Z",
                    hashlib.sha256,
                )
                .hexdigest()[:20]
                .upper()
            )
            sig_emis = (
                "HMAC-SHA256-"
                + hmac.new(
                    HMAC_SIGNATURE_KEY,
                    b"tras-2026-0001|ACTA-TRAS-2026-0001|1|emisor|u-tic|2026-11-02T14:20:30.000Z",
                    hashlib.sha256,
                )
                .hexdigest()[:20]
                .upper()
            )
            cursor.execute(
                """
                INSERT INTO transfer_signatures (
                    transfer_id, slot_key, signed, signer_user_id, signer_name,
                    signer_role, signed_at, signature_hash
                )
                VALUES
                ('tras-2026-0001', 'presidencia', 1, 'u-presidencia', 'Despacho de Presidencia', 'Presidencia (Máxima Autoridad)', '2026-11-02T11:45:10.000Z', ?),
                ('tras-2026-0001', 'emisor', 1, 'u-tic', 'Coord. Tecnologías de la Información', 'Custodio Emisor (Tecnologías de la Información (TIC))', '2026-11-02T14:20:30.000Z', ?),
                ('tras-2026-0001', 'receptor', 0, NULL, NULL, NULL, NULL, NULL),
                ('tras-2026-0001', 'bienes_nacionales', 0, NULL, NULL, NULL, NULL, NULL);
                """,
                (sig_pres, sig_emis),
            )

        # Seed Sample Maintenances (SUDEBIP)
        cursor.execute("SELECT COUNT(*) FROM maintenances;")
        if cursor.fetchone()[0] == 0:
            now_iso = utc_now_iso()
            for mnt in SAMPLE_MAINTENANCES_DATA:
                cursor.execute(
                    """
                    INSERT INTO maintenances (
                        id, scope, asset_id, asset_code, specification, location_or_type,
                        maintenance_type, activity, materials, cost_bs, maintenance_date,
                        notes, created_by, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                    """,
                    (
                        mnt["id"],
                        mnt["scope"],
                        mnt["asset_id"],
                        mnt["asset_code"],
                        mnt["specification"],
                        mnt["location_or_type"],
                        mnt["maintenance_type"],
                        mnt["activity"],
                        mnt["materials"],
                        mnt["cost_bs"],
                        mnt["maintenance_date"],
                        mnt["notes"],
                        mnt["created_by"],
                        now_iso,
                    ),
                )


def log_audit_event(
    conn: sqlite3.Connection,
    username: str,
    action: str,
    details: str,
    user_id: Optional[str] = None,
    user_name: Optional[str] = None,
    ip_address: Optional[str] = None,
) -> None:
    """Inserts a record into the audit_log table."""
    now_iso = utc_now_iso()
    conn.execute(
        """
        INSERT INTO audit_log (timestamp, user_id, username, user_name, action, details, ip_address)
        VALUES (?, ?, ?, ?, ?, ?, ?);
        """,
        (now_iso, user_id, username, user_name, action, details, ip_address),
    )

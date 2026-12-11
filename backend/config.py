"""Configuration settings for the FUNDACREDESA Asset Management backend.

Loads runtime configuration from environment variables (and optional .env file),
manages persistent cryptographic secrets, and defines official SUDEBIP catalogs.
"""

import hashlib
import os
from pathlib import Path
import secrets

# Base Paths
BASE_DIR = Path(__file__).resolve().parent
DATABASE_PATH = Path(
    os.getenv("FUNDACREDESA_DATABASE_PATH", str(BASE_DIR / "inventario.db"))
)
FRONTEND_DIR = BASE_DIR.parent / "frontend"
SECRET_FILE = BASE_DIR / ".jwt_secret"


def _load_dotenv_if_present() -> None:
    """Loads simple KEY=VALUE pairs from a local .env file without overriding OS env."""
    env_path = BASE_DIR / ".env"
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ and value != "":
            os.environ[key] = value


_load_dotenv_if_present()


def _resolve_jwt_secret() -> str:
    """Returns JWT secret from env or a persisted random secret file (0600)."""
    env_secret = os.getenv("FUNDACREDESA_JWT_SECRET", "").strip()
    if env_secret:
        if len(env_secret) < 32:
            raise ValueError(
                "FUNDACREDESA_JWT_SECRET debe tener al menos 32 caracteres."
            )
        return env_secret

    if SECRET_FILE.exists():
        stored = SECRET_FILE.read_text(encoding="utf-8").strip()
        if len(stored) >= 32:
            return stored

    generated = secrets.token_urlsafe(48)
    SECRET_FILE.write_text(generated, encoding="utf-8")
    try:
        os.chmod(SECRET_FILE, 0o600)
    except OSError:
        pass
    return generated


# Security & JWT Settings
JWT_SECRET_KEY = _resolve_jwt_secret()
HMAC_SIGNATURE_KEY = hashlib.sha256(
    (JWT_SECRET_KEY + "|fundacredesa-acta-hmac-v2").encode("utf-8")
).digest()
JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = int(
    os.getenv("FUNDACREDESA_TOKEN_EXPIRE_MINUTES", str(60 * 8))
)

# Login Rate Limiting
LOGIN_MAX_ATTEMPTS = int(os.getenv("FUNDACREDESA_LOGIN_MAX_ATTEMPTS", "8"))
LOGIN_WINDOW_SECONDS = int(os.getenv("FUNDACREDESA_LOGIN_WINDOW_SECONDS", "300"))

# Server Runtime Settings
SERVER_HOST = os.getenv("FUNDACREDESA_HOST", "127.0.0.1")
SERVER_PORT = int(os.getenv("FUNDACREDESA_PORT", "8000"))
SERVER_RELOAD = os.getenv("FUNDACREDESA_RELOAD", "false").lower() in {
    "1",
    "true",
    "yes",
}

# Application Constants
APP_TITLE = "FUNDACREDESA - Sistema de Gestión de Bienes Nacionales"
APP_VERSION = "3.0.0"

# Datos Institucionales SUDEBIP
CODIGO_RGBP = "NAC-EJE-FUE-00439"
NOMBRE_ORGANO = "FUNDACREDESA"
RESPONSABLE_PATRIMONIAL = "MARGARITA GONZALEZ"
NOMBRE_COMPLETO_ORGANO = (
    "FUNDACIÓN CENTRO DE ESTUDIOS SOBRE CRECIMIENTO Y DESARROLLO "
    "DE LA POBLACIÓN VENEZOLANA"
)

# Official Catalogs (Single source of truth)
VALID_ROLES = ("presidencia", "bienes_nacionales", "admin", "user")
VALID_CATEGORIES = (
    "computadora",
    "impresora",
    "mobiliario",
    "servidor",
    "vehiculo",
    "telecomunicaciones",
    "audiovisual",
    "laboratorio",
    "electricidad",
    "otro",
)
VALID_STATUSES = ("operativo", "mantenimiento", "dañado", "desincorporado")
VALID_MAINTENANCE_SCOPES = ("muebles", "inmuebles", "transporte")
VALID_MAINTENANCE_TYPES = ("preventivo", "correctivo")

CATEGORY_PREFIX_MAP = {
    "computadora": "PC",
    "impresora": "IMP",
    "mobiliario": "MB",
    "servidor": "SRV",
    "vehiculo": "VEH",
    "telecomunicaciones": "TEL",
    "audiovisual": "AV",
    "laboratorio": "LAB",
    "electricidad": "ELEC",
    "otro": "BN",
}

# CORS Configuration (no '*' wildcard when allow_credentials=True)
_raw_origins = os.getenv(
    "FUNDACREDESA_ALLOWED_ORIGINS",
    "http://localhost:8000,http://127.0.0.1:8000",
)
ALLOWED_ORIGINS = [
    o.strip() for o in _raw_origins.split(",") if o.strip() and o.strip() != "*"
]

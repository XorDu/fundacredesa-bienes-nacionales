# FUNDACREDESA — Sistema de Control de Bienes Nacionales

Plataforma full-stack de gestión patrimonial, mantenimiento SUDEBIP, flujo de traspasos institucionales con 4 firmas electrónicas HMAC-SHA256 y gemelo digital 3D para **FUNDACREDESA**.

> Nota: Esta versión pública contiene únicamente datos sintéticos de demostración. No incluye credenciales reales, llaves de producción ni información personal.

---

## Arquitectura

```mermaid
flowchart LR
    UI["Frontend SPA (Vanilla ES Modules + Three.js)"] -->|JWT Bearer| API["FastAPI REST API"]
    API --> AUTH["RBAC + Token Revocation + Rate Limiter"]
    API --> HMAC["Motor de 4 Firmas HMAC-SHA256"]
    API --> DB["SQLite (WAL Mode) + Audit Log"]
    API --> EXPORT["CSV Safe Export + JSON Backup/Restore"]
```

### Stack Tecnológico

| Capa | Tecnologías |
| :--- | :--- |
| **Backend** | Python, FastAPI, Uvicorn, Pydantic v2, PyJWT, bcrypt |
| **Persistencia** | SQLite en modo WAL, migraciones idempotentes, índices compuestos y bitácora de auditoría |
| **Frontend** | HTML5, CSS3 modular (modo claro/oscuro institucional SUDEBIP), JavaScript ES Modules, Three.js (r128) |
| **Pruebas & CI** | Pytest, FastAPI TestClient, GitHub Actions |

---

## Características Técnicas

- **Autenticación y Control de Acceso (RBAC)**: Tokens JWT firmados con revocación inmediata en servidor mediante `token_version` (invalidación en logout y cambio de contraseña), protección contra fuerza bruta (`429 Too Many Requests`) y controles anti-escalación de privilegios.
- **Protocolo de Traspasos con 4 Firmas Electrónicas (HMAC-SHA256)**:
  - Separación estricta de funciones: un mismo usuario no puede firmar dos casillas distintas en la misma acta y el rol `admin` no puede firmar traspasos.
  - Prevención de traspasos paralelos sobre un mismo bien (`409 Conflict`).
  - Cierre atómico por `bienes_nacionales` únicamente cuando `presidencia`, `emisor` y `receptor` han firmado, actualizando automáticamente el custodio y la ubicación del activo.
  - Endpoint de verificación criptográfica independiente por acta (`/api/transfers/{id}/verify`).
- **Gemelo Digital 3D**: Visualización interactiva por zonas departamentales construida con Three.js y OrbitControls, sincronizada en tiempo real con el estado del inventario.
- **Mantenimiento SUDEBIP y Reportes**: Registro de mantenimientos preventivos/correctivos, respaldo/restauración JSON y exportación CSV protegida contra inyección de fórmulas (`=`, `+`, `-`, `@`).

---

## Estructura del Proyecto

```text
.
├── .github/workflows/
│   └── ci.yml                  # Ejecución automática de pruebas en CI
├── backend/
│   ├── .env.example            # Plantilla de variables de entorno
│   ├── config.py               # Configuración por entorno, JWT/HMAC y catálogos SUDEBIP
│   ├── database.py             # SQLite WAL, esquema, migraciones y seed de demostración
│   ├── main.py                 # Aplicación FastAPI, cabeceras de seguridad y montaje SPA
│   ├── run.py                  # Punto de entrada Uvicorn
│   ├── requirements.txt        # Dependencias Python
│   ├── middleware/
│   │   └── auth.py             # Validación JWT, token_version y RBAC
│   ├── models/                 # Esquemas Pydantic (asset, maintenance, transfer, user)
│   ├── routes/                 # Endpoints REST (assets, auth, maintenances, reports, transfers, users)
│   └── tests/
│       └── test_suite.py       # Suite automatizada de seguridad y lógica de negocio
└── frontend/
    ├── css/                    # Sistema de diseño modular SUDEBIP (light/dark + print)
    ├── js/                     # Módulos ES (api, auth, inventory, transfers, reports, viewer3d)
    └── index.html              # SPA principal
```

---

## Instalación y Ejecución Local

1. Crear y activar un entorno virtual e instalar dependencias:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
```

2. (Opcional) Configurar variables de entorno a partir de la plantilla:

```bash
cp backend/.env.example backend/.env
```

Si `FUNDACREDESA_JWT_SECRET` no se define, el servidor genera automáticamente un secreto criptográfico local (`0600`) en `.jwt_secret` (ignorado por Git).

3. Iniciar el servidor:

```bash
cd backend
python run.py
```

4. Abrir en el navegador: `http://127.0.0.1:8000` (documentación OpenAPI en `/docs`).

---

## Cuentas de Demostración

| Usuario | Contraseña | Rol | Permisos Principales |
| :--- | :--- | :--- | :--- |
| `presidencia` | `presidencia123` | `presidencia` | Aprobación máxima de traspasos, auditoría, gestión total |
| `bienes` | `bienes123` | `bienes_nacionales` | Gestión de activos, mantenimientos, cierre final de traspasos |
| `admin` | `admin123` | `admin` | Administración de cuentas (sin escalar a `presidencia` ni firmar traspasos) |
| `coord.tic` | `tic123` | `user` | Consulta, solicitud y firma de traspasos departamentales (TIC) |
| `coord.finanzas` | `finanzas123` | `user` | Consulta, solicitud y firma de traspasos departamentales (Finanzas) |

---

## Pruebas Automatizadas

La suite en `backend/tests/test_suite.py` valida revocación de JWT, rate-limiting de login, protección anti-escalación de privilegios, aislamiento del log de auditoría, flujo completo de 4 firmas HMAC-SHA256 y sanitización contra inyección de fórmulas en CSV.

```bash
cd backend
pytest tests/test_suite.py -v
```

---

## Licencia

Distribuido bajo la licencia [MIT](LICENSE).

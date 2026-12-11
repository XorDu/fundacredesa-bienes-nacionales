# FUNDACREDESA — Sistema de Control de Bienes Nacionales

Sistema web full-stack para el **control patrimonial, trazabilidad de activos, mantenimiento SUDEBIP y traspasos internos con firma electrónica** de bienes nacionales.

> Nota de privacidad: Esta versión pública utiliza exclusivamente datos sintéticos de demostración. No contiene credenciales reales, llaves de producción ni información personal.

---

## ¿Qué hace este sistema?

Reemplaza hojas de cálculo manuales y actas en papel por una plataforma centralizada y auditable que cubre el ciclo de vida completo de cada activo institucional:

1. **Inventario Patrimonial (Estándar SUDEBIP)**  
   Registra equipos, mobiliario, servidores y vehículos con código correlativo institucional, serial, valor, estado operativo, departamento y custodio responsable. Permite filtrar en tiempo real, ver historial de movimientos y exportar a CSV protegido contra inyección de fórmulas.
2. **Flujo de Traspasos con 4 Firmas Electrónicas (HMAC-SHA256)**  
   Cuando un bien cambia de departamento, el sistema genera un acta oficial que requiere cuatro validaciones independientes: **Presidencia**, **Custodio Emisor**, **Custodio Receptor** y **Coordinación de Bienes Nacionales**. Cada firma genera un sello criptográfico verificable y, al completarse la cuarta firma, transfiere automáticamente la custodia del activo.
3. **Gemelo Digital 3D**  
   Representación interactiva en 3D (Three.js) de las áreas y departamentos de la institución, sincronizada con la base de datos para ubicar visualmente los bienes por zona y estado operativo.
4. **Mantenimiento, Auditoría y Respaldos**  
   Control de mantenimientos preventivos/correctivos, bitácora inmutable de auditoría por usuario, gestión de cuentas con control de roles (RBAC) y respaldo/restauración en JSON.

---

## Arquitectura

```mermaid
flowchart LR
    UI["Frontend SPA (ES Modules + Three.js)"] -->|JWT Bearer| API["FastAPI REST API"]
    API --> AUTH["RBAC + Revocación token_version + Rate Limit"]
    API --> HMAC["Motor de 4 Firmas HMAC-SHA256"]
    API --> DB["SQLite (WAL Mode) + Audit Log"]
    API --> EXPORT["Exportación CSV Segura + Backup JSON"]
```

### Stack Tecnológico

| Capa | Tecnologías |
| :--- | :--- |
| **Backend** | Python, FastAPI, Uvicorn, Pydantic v2, PyJWT, bcrypt |
| **Base de Datos** | SQLite en modo WAL, migraciones idempotentes, índices compuestos |
| **Frontend** | HTML5, CSS3 modular (modo claro/oscuro + hojas de impresión), JavaScript ES Modules, Three.js |
| **Pruebas & CI** | Pytest, FastAPI TestClient, GitHub Actions |

---

## Reglas de Seguridad Implementadas

- **Autenticación JWT con revocación inmediata**: Cada cuenta mantiene un campo `token_version`; al cerrar sesión o cambiar contraseña, los tokens anteriores quedan invalidados al instante.
- **Protección contra fuerza bruta**: Límite de intentos fallidos en `/api/auth/login` (`429 Too Many Requests`).
- **Separación de funciones (Anti-escalación)**:
  - El rol `admin` gestiona cuentas operativas, pero no puede crear ni modificar usuarios `presidencia` ni firmar traspasos.
  - Un mismo usuario no puede firmar dos casillas distintas en una misma acta.
  - No se permiten traspasos paralelos sobre un mismo activo (`409 Conflict`).
  - `bienes_nacionales` solo puede cerrar el acta cuando las tres firmas previas están completas.
- **Sanitización CSV**: Prevención de inyección de fórmulas Excel (`=`, `+`, `-`, `@`).

---

## Estructura del Proyecto

```text
.
├── .github/workflows/ci.yml    # Ejecución automática de pruebas de seguridad en CI
├── backend/
│   ├── .env.example            # Plantilla de variables de entorno
│   ├── config.py               # Configuración por entorno, secretos JWT/HMAC y catálogos
│   ├── database.py             # SQLite WAL, esquema, migraciones y seed de demostración
│   ├── main.py                 # Aplicación FastAPI, cabeceras de seguridad y montaje SPA
│   ├── middleware/auth.py      # Validación JWT Bearer, token_version y RBAC
│   ├── models/                 # Esquemas Pydantic (asset, maintenance, transfer, user)
│   ├── routes/                 # Endpoints REST (assets, auth, maintenances, reports, transfers, users)
│   └── tests/test_suite.py     # Suite automatizada de seguridad y lógica de negocio
└── frontend/
    ├── css/                    # Sistema de diseño modular SUDEBIP (light/dark + print)
    ├── js/                     # Módulos ES (api, auth, inventory, transfers, reports, viewer3d)
    └── index.html              # SPA principal
```

---

## Instalación y Ejecución Local

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt

# Opcional: configurar variables de entorno propias
cp backend/.env.example backend/.env

cd backend
python run.py
```

- Aplicación web: `http://127.0.0.1:8000`
- Documentación interactiva OpenAPI: `http://127.0.0.1:8000/docs`

---

## Cuentas de Demostración

| Usuario | Contraseña | Rol | Permisos |
| :--- | :--- | :--- | :--- |
| `presidencia` | `presidencia123` | `presidencia` | Aprobación máxima de traspasos, auditoría, gestión total |
| `bienes` | `bienes123` | `bienes_nacionales` | Gestión de activos, mantenimientos, cierre final de traspasos |
| `admin` | `admin123` | `admin` | Administración de usuarios (sin escalar a `presidencia` ni firmar) |
| `coord.tic` | `tic123` | `user` | Consulta, solicitud y firma de traspasos departamentales (TIC) |
| `coord.finanzas` | `finanzas123` | `user` | Consulta, solicitud y firma de traspasos departamentales (Finanzas) |

---

## Pruebas Automatizadas

```bash
cd backend
pytest tests/test_suite.py -v
```

Valida revocación de JWT, rate-limiting de login, bloqueo de escalación de privilegios, aislamiento de auditoría, flujo completo de 4 firmas HMAC-SHA256 y sanitización CSV.

---

## Licencia

Distribuido bajo licencia [MIT](LICENSE).

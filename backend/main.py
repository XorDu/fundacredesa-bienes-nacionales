"""Main entry point for the FUNDACREDESA Asset Management backend API.

Configures FastAPI, registers CORS & HTTP security headers middleware,
attaches API routers, initializes the database schema, and mounts the SPA.
"""

from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from config import ALLOWED_ORIGINS, APP_TITLE, APP_VERSION, FRONTEND_DIR
from database import init_db
from routes import assets, auth, maintenances, reports, transfers, users


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Lifecycle event handler initializing database schemas on startup."""
    init_db()
    yield


app = FastAPI(
    title=APP_TITLE,
    version=APP_VERSION,
    description="Backend API for FUNDACREDESA National Assets Management System",
    lifespan=lifespan,
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    """Applies defensive HTTP security headers on all responses."""
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


# CORS Middleware (restricted origins, no wildcard '*')
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

# Register API Routers
app.include_router(auth.router)
app.include_router(assets.router)
app.include_router(users.router)
app.include_router(transfers.router)
app.include_router(maintenances.router)
app.include_router(reports.router)


@app.get("/api/health", include_in_schema=False)
def healthcheck():
    """Lightweight liveness check endpoint."""
    return {"status": "ok", "version": APP_VERSION}


# Mount Frontend Single-Page Application (SPA)
@app.get("/", include_in_schema=False)
@app.get("/index.html", include_in_schema=False)
def serve_spa_root():
    """Serves the main single page application shell."""
    return FileResponse(str(FRONTEND_DIR / "index.html"))


if FRONTEND_DIR.exists():
    app.mount(
        "/",
        StaticFiles(directory=str(FRONTEND_DIR), html=True),
        name="frontend",
    )

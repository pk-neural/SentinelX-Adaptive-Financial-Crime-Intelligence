from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.config import APP_NAME, APP_VERSION, CORS_ORIGINS, FRONTEND_DIR
from backend.db import init_db
from backend.routes import core, graph, monitor, workflow
from backend.store import get_store


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    init_db()
    get_store()
    yield


app = FastAPI(
    title="SentinelX API",
    description=(
        "Adaptive financial-crime intelligence API. Covers verified alert triage, cohort-scoped evaluation, "
        "graph investigation, deterministic grounded assistance, monitoring, feedback, cases and evidence briefs."
    ),
    version=APP_VERSION,
    docs_url="/api/docs-ui",
    redoc_url=None,
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "OPTIONS"],
    allow_headers=["Content-Type", "Accept", "Authorization"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    return response


@app.exception_handler(LookupError)
async def lookup_error_handler(_: Request, exc: LookupError) -> JSONResponse:
    message = str(exc).strip("'\"") or "Resource not found."
    return JSONResponse(status_code=404, content={"detail": message})


@app.exception_handler(ValueError)
async def value_error_handler(_: Request, exc: ValueError) -> JSONResponse:
    return JSONResponse(status_code=422, content={"detail": str(exc)})


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
    first = exc.errors()[0] if exc.errors() else {"msg": "Invalid request."}
    location = ".".join(str(part) for part in first.get("loc", []) if part != "body")
    message = first.get("msg", "Invalid request.")
    return JSONResponse(
        status_code=422,
        content={
            "detail": f"{location}: {message}" if location else message,
            "errors": [
                {"loc": list(err.get("loc", [])), "msg": err.get("msg", ""), "type": err.get("type", "")}
                for err in exc.errors()[:8]
            ],
        },
    )


@app.get("/api", include_in_schema=False)
def api_root() -> dict[str, str]:
    return {
        "name": APP_NAME,
        "version": APP_VERSION,
        "documentation": "/api/docs-ui",
        "openapi": "/api/openapi.json",
        "health": "/api/health",
    }


app.include_router(core.router)
app.include_router(graph.router)
app.include_router(monitor.router)
app.include_router(workflow.router)

if FRONTEND_DIR.exists() and (FRONTEND_DIR / "index.html").exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
else:

    @app.get("/", include_in_schema=False)
    def dev_root() -> dict[str, str]:
        return {
            "message": "SentinelX API is running. The static frontend has not been built yet; use the Next.js dev server or run `npm run build`.",
            "health": "/api/health",
            "docs": "/api/docs-ui",
        }

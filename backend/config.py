from __future__ import annotations

import os
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
ARTIFACTS_DIR = Path(os.getenv("SENTINELX_ARTIFACTS_DIR", ROOT_DIR / "artifacts"))
FRONTEND_DIR = Path(os.getenv("SENTINELX_FRONTEND_DIR", ROOT_DIR / "out"))
DOCS_DIR = Path(os.getenv("SENTINELX_DOCS_DIR", ROOT_DIR / "docs"))
DATA_DIR = ROOT_DIR / "data"

APP_NAME = "SentinelX"
APP_VERSION = "1.0.0"
HIGH_THRESHOLD_DEFAULT = float(os.getenv("SENTINELX_HIGH_THRESHOLD", "99.0"))
MEDIUM_THRESHOLD_DEFAULT = float(os.getenv("SENTINELX_MEDIUM_THRESHOLD", "97.0"))
CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "SENTINELX_CORS_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000,https://sentinel-x-adaptive-financial-crime-six.vercel.app",
    ).split(",")
    if origin.strip()
]


def get_db_path() -> Path:
    override = os.getenv("SENTINELX_DB_PATH")
    path = Path(override) if override else DATA_DIR / "sentinelx.db"
    path.parent.mkdir(parents=True, exist_ok=True)
    return path

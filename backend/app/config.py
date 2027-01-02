import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def _resolve_credentials_path(raw_path: str) -> str:
    if not raw_path:
        return ""
    candidate = Path(raw_path)
    if candidate.is_absolute() or candidate.exists():
        return str(candidate)
    rel_to_backend = BASE_DIR / raw_path
    if rel_to_backend.exists():
        return str(rel_to_backend)
    return raw_path


class Config:
    """Application configuration loaded from environment variables."""

    SECRET_KEY = os.getenv("SECRET_KEY", "dailyflow-dev-secret-change-in-production")
    FLASK_ENV = os.getenv("FLASK_ENV", "development")
    PORT = int(os.getenv("FLASK_PORT", "5000"))
    CORS_ORIGINS = [
        origin.strip()
        for origin in os.getenv(
            "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",")
        if origin.strip()
    ]
    FIREBASE_CREDENTIALS_PATH = _resolve_credentials_path(
        os.getenv("FIREBASE_CREDENTIALS_PATH", "")
    )
    FIREBASE_CREDENTIALS_JSON = os.getenv("FIREBASE_CREDENTIALS_JSON", "")

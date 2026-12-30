import os
import secrets
import sys
from functools import lru_cache
from pathlib import Path

from app.version import VERSION

APP_NAME = "FormBench"
BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_DIR = BACKEND_DIR.parent


def raw(name: str) -> str | None:
    value = os.environ.get(name)
    if (value is None or value.strip() == "") and name.startswith("FB_"):
        value = os.environ.get("FR_" + name[3:])
    return value


def pop(name: str) -> str:
    value = os.environ.pop(name, "") or ""
    old = os.environ.pop("FR_" + name[3:], "") if name.startswith("FB_") else ""
    return value or old or ""


def _env(name: str, default: str = "") -> str:
    value = raw(name)
    return default if value is None or value.strip() == "" else value.strip()


def _flag(name: str, default: bool = False) -> bool:
    value = raw(name)
    if value is None or value.strip() == "":
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


def _list(name: str, default: str = "") -> list[str]:
    return [item.strip() for item in _env(name, default).split(",") if item.strip()]


ENV = _env("FB_ENV", "development")
PRODUCTION = ENV == "production"
ANDROID = _env("FB_PLATFORM").lower() == "android"
HOST = _env("FB_HOST", "127.0.0.1")
PORT = int(_env("FB_PORT", "8280"))
FRONTEND_PORT = int(_env("FB_FRONTEND_PORT", "5280"))

DATA_DIR = Path(_env("FB_DATA_DIR", str(REPO_DIR / "var"))).resolve()
REPO_DATA_DIR = Path(_env("FB_REPO_DATA_DIR", str(REPO_DIR / "data"))).resolve()
EXPORT_DATA_DIR = Path(_env("FB_EXPORT_DATA_DIR", str(DATA_DIR / "data" if ENV == "desktop" else REPO_DATA_DIR))).resolve()
UPLOAD_DIR = DATA_DIR / "uploads"
LEGACY_TRACKER = REPO_DATA_DIR / "legacy" / "FormAI-Parity-Tracker-v5.16.html"
PARITY_LATEST_URL = _env("FB_PARITY_URL", "https://formai.tools/benchmarks/data/latest.json")
PARITY_FALLBACK_URL = "" if _env("FB_PARITY_URL") else "https://formai.wiki/data/latest.json"
SITE_URL = _env("FB_SITE_URL", "https://formai.tools").rstrip("/")

DATABASE_URL = _env("FB_DATABASE_URL", f"sqlite:///{DATA_DIR / 'formbench.db'}")
OLD_BASE_PATH = "/ranker"
BASE_PATH = "/" + _env("FB_BASE_PATH", "/bench").strip("/") if _env("FB_BASE_PATH", "/bench").strip("/") else ""
PUBLIC_URL = _env("FB_PUBLIC_URL", f"http://127.0.0.1:{FRONTEND_PORT}{BASE_PATH}").rstrip("/")
STRICT_IMPORTS = _flag("FB_STRICT_IMPORTS", PRODUCTION)

COOKIE_DOMAIN = _env("FB_COOKIE_DOMAIN") or None
COOKIE_SECURE = _flag("FB_COOKIE_SECURE", PUBLIC_URL.startswith("https://"))
SESSION_COOKIE = "fr_session"
SESSION_DAYS = int(_env("FB_SESSION_DAYS", "30"))

DEV_LOGIN = _flag("FB_DEV_LOGIN", False) and not PRODUCTION

GITHUB_CLIENT_ID = _env("FB_GITHUB_CLIENT_ID")
GITHUB_CLIENT_SECRET = _env("FB_GITHUB_CLIENT_SECRET")
GITHUB_APP_ID = _env("FB_GITHUB_APP_ID")
GITHUB_APP_PRIVATE_KEY_FILE = _env("FB_GITHUB_APP_PRIVATE_KEY_FILE")
GITHUB_WEBHOOK_SECRET = _env("FB_GITHUB_WEBHOOK_SECRET")
GITHUB_TOKEN = _env("FB_GITHUB_TOKEN")
GITHUB_API = _env("FB_GITHUB_API", "https://api.github.com").rstrip("/")
GITHUB_WEB = _env("FB_GITHUB_WEB", "https://github.com").rstrip("/")
CATALOGUE_URL = _env("FB_CATALOGUE_URL", "https://formai.tools/catalog/v1/apps.json")

LOCAL = _flag("FB_LOCAL", not PRODUCTION)
OWNER_HANDLE = _env("FB_OWNER_HANDLE", "owner").lower()

ADMINS = [a.lower() for a in _list("FB_ADMINS")]
MAINTAINERS = [m.lower() for m in _list("FB_MAINTAINERS")]
OPEN_READ = _flag("FB_OPEN_READ", False)

WEBAUTHN_RP_ID = _env("FB_WEBAUTHN_RP_ID", PUBLIC_URL.split("://", 1)[-1].split("/", 1)[0].split(":", 1)[0])
WEBAUTHN_RP_NAME = _env("FB_WEBAUTHN_RP_NAME", APP_NAME)
WEBAUTHN_ORIGINS = _list("FB_WEBAUTHN_ORIGINS", PUBLIC_URL)

PUBLIC_CORS = _list("FB_PUBLIC_CORS", "https://formai.tools,https://www.formai.tools")
MAX_UPLOAD_MB = int(_env("FB_MAX_UPLOAD_MB", "10"))


@lru_cache(maxsize=1)
def secret_key() -> str:
    configured = _env("FB_SECRET_KEY")
    if configured:
        return configured
    if PRODUCTION:
        raise RuntimeError("FB_SECRET_KEY must be set when FB_ENV=production")
    keyfile = DATA_DIR / ".secret_key"
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if keyfile.exists():
        return keyfile.read_text().strip()
    key = secrets.token_urlsafe(48)
    keyfile.write_text(key)
    return key


def static_dir() -> Path | None:
    configured = _env("FB_STATIC_DIR")
    path = Path(configured) if configured else REPO_DIR / "frontend" / "dist"
    return path if (path / "index.html").exists() else None


NOTICES_NAME = "THIRD-PARTY-NOTICES.txt"


def notices_path() -> Path:
    if _env("FB_NOTICES"):
        return Path(_env("FB_NOTICES"))
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", "")) / NOTICES_NAME
    return REPO_DIR / NOTICES_NAME


def ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


def window_origins() -> list[str]:
    ports = (FRONTEND_PORT, FRONTEND_PORT + 1)
    return [f"http://{name}:{port}" for port in ports for name in ("localhost", "127.0.0.1")] + ["tauri://localhost", "http://tauri.localhost"]


def describe() -> dict:
    return {
        "name": APP_NAME,
        "version": VERSION,
        "env": ENV,
        "public_url": PUBLIC_URL,
        "open_read": OPEN_READ,
        "local": LOCAL,
        "sign_in": {
            "github": bool(GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET),
            "password": True,
            "passkeys": not ANDROID,
            "dev": DEV_LOGIN,
        },
        "tickets": {"github_app": bool(GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY_FILE), "token": bool(GITHUB_TOKEN)},
    }

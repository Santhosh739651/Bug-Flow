import os
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse
from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

# Load root .env automatically in local development when app.database is imported standalone
_BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load_dotenv(os.path.join(_BASE_DIR, ".env"))

_ENVIRONMENT = os.getenv("ENVIRONMENT", "development").strip().lower()
_IS_PRODUCTION = (
    _ENVIRONMENT == "production"
    or bool(os.getenv("RENDER"))
    or bool(os.getenv("RENDER_SERVICE_ID"))
)


def _resolve_database_url() -> str:
    """Resolve PostgreSQL URL from DATABASE_URL, enforce cloud safety in production, and normalize psycopg3 driver."""
    raw_url = os.getenv("DATABASE_URL", "").strip()
    if not raw_url:
        raise RuntimeError(
            "DATABASE_URL environment variable is not set. "
            "Configure your Render PostgreSQL URL in Render Environment Variables or in local .env."
        )

    if raw_url.startswith("postgres://"):
        normalized_url = "postgresql+psycopg://" + raw_url[len("postgres://") :]
    elif raw_url.startswith("postgresql://"):
        normalized_url = "postgresql+psycopg://" + raw_url[len("postgresql://") :]
    else:
        normalized_url = raw_url

    parsed = urlparse(normalized_url)
    host = (parsed.hostname or "").lower()

    if _IS_PRODUCTION and host in ("localhost", "127.0.0.1", "::1", ""):
        raise RuntimeError(
            "Localhost PostgreSQL is disallowed in production/Render. "
            "Set DATABASE_URL to your Render cloud PostgreSQL connection string."
        )

    # Ensure Render external PostgreSQL connections use SSL when sslmode is not explicitly provided
    if host.endswith(".render.com"):
        query_params = dict(parse_qsl(parsed.query, keep_blank_values=True))
        if "sslmode" not in query_params:
            query_params["sslmode"] = "require"
            normalized_url = urlunparse(parsed._replace(query=urlencode(query_params)))

    return normalized_url


DATABASE_URL = _resolve_database_url()

_POOL_SIZE = int(os.getenv("DB_POOL_SIZE", "5" if _IS_PRODUCTION else "20"))
_MAX_OVERFLOW = int(os.getenv("DB_MAX_OVERFLOW", "10" if _IS_PRODUCTION else "30"))

engine = create_engine(
    DATABASE_URL,
    echo=False,
    pool_size=_POOL_SIZE,
    max_overflow=_MAX_OVERFLOW,
    pool_pre_ping=True,
    pool_recycle=1800,
    connect_args={"connect_timeout": 10},
)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)

Base = declarative_base()

"""Database tables and connection.

Uses Postgres when DATABASE_URL (or POSTGRES_URL) is set — e.g. Neon added from the
Vercel dashboard — otherwise a local SQLite file for development.
"""
import os
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import (
    Boolean, Column, DateTime, Float, ForeignKey, Integer, LargeBinary, MetaData,
    String, Table, Text, UniqueConstraint, create_engine, text,
)
from sqlalchemy.pool import NullPool

# Columns added after the tables already existed in production. metadata.create_all()
# only creates missing tables, not missing columns, so new columns need a manual
# idempotent ALTER TABLE here instead of a real migration tool.
NEW_COLUMNS = [
    ("items", "sold_gross_price", "DOUBLE PRECISION", "REAL"),
    ("items", "shipping_cost", "DOUBLE PRECISION", "REAL"),
]

metadata = MetaData()


def now():
    return datetime.now(timezone.utc)


users = Table(
    "users", metadata,
    Column("id", Integer, primary_key=True),
    Column("username", String(40), nullable=False, unique=True),
    Column("pw_hash", String(200), nullable=False),
    Column("is_admin", Boolean, nullable=False, default=False),
    Column("api_key_hash", String(64), index=True),
    Column("settings", Text),  # JSON
    Column("trip", Text),      # JSON: current sourcing-trip defaults
    Column("created_at", DateTime(timezone=True), default=now),
)

categories = Table(
    "categories", metadata,
    Column("id", Integer, primary_key=True),
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
    Column("name", String(60), nullable=False),
    Column("created_at", DateTime(timezone=True), default=now),
    UniqueConstraint("user_id", "name"),
)

items = Table(
    "items", metadata,
    Column("id", Integer, primary_key=True),
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
    Column("category_id", Integer, ForeignKey("categories.id", ondelete="SET NULL")),
    Column("sku", String(60), nullable=False),
    Column("title", String(300), nullable=False),
    Column("code", String(20), index=True),   # barcode: ISBN / UPC / EAN
    Column("asin", String(10)),
    Column("image_url", String(500)),
    Column("media", String(10), nullable=False, default="other"),  # book dvd music game other
    Column("condition", String(12), nullable=False, default="good"),  # new like_new very_good good acceptable
    Column("condition_note", Text),
    Column("quantity", Integer, nullable=False, default=1),
    Column("cost", Float, nullable=False, default=0),  # per unit
    Column("source", String(100)),
    Column("purchased_on", String(10)),  # YYYY-MM-DD
    Column("channel", String(10), nullable=False, default="amazon"),  # amazon ebay other
    Column("list_price", Float),
    Column("amazon_price", Float),       # price the Amazon fee estimate was made at
    Column("amazon_fee_fixed", Float),   # Amazon fees minus the 15% referral (FBA + closing fee)
    Column("ebay_price", Float),
    Column("shipping_cost", Float, nullable=False, default=0),  # what you expect to pay to ship it out
    Column("status", String(10), nullable=False, default="sourced"),  # sourced listed shipped sold
    Column("sold_price", Float),        # net proceeds per unit, after fees & shipping
    Column("sold_gross_price", Float),  # what the buyer paid per unit, before fees — informational only
    Column("sold_on", String(10)),
    Column("notes", Text),
    Column("created_at", DateTime(timezone=True), default=now),
    Column("updated_at", DateTime(timezone=True), default=now, onupdate=now),
)

photos = Table(
    "photos", metadata,
    Column("id", Integer, primary_key=True),
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
    Column("item_id", Integer, ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True),
    Column("key", String(40), nullable=False, unique=True),  # random; used in the public URL
    Column("content_type", String(40), nullable=False),
    Column("data", LargeBinary, nullable=False),
    Column("size", Integer, nullable=False),
    Column("position", Integer, nullable=False, default=0),
    Column("created_at", DateTime(timezone=True), default=now),
)


def _url() -> str:
    url = os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL")
    if not url:
        data = Path(__file__).resolve().parent.parent / "data"
        data.mkdir(exist_ok=True)
        return f"sqlite:///{data / 'inventory.db'}"
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


def is_postgres() -> bool:
    return _url().startswith("postgresql")


def _migrate(eng) -> None:
    postgres = eng.dialect.name == "postgresql"
    with eng.begin() as conn:
        for table, column, pg_type, sqlite_type in NEW_COLUMNS:
            if postgres:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {column} {pg_type}"))
            else:
                existing = {row[1] for row in conn.execute(text(f"PRAGMA table_info({table})"))}
                if column not in existing:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {sqlite_type}"))


_engine = None


def engine():
    global _engine
    if _engine is None:
        url = _url()
        if url.startswith("sqlite"):
            _engine = create_engine(url, connect_args={"check_same_thread": False})
            from sqlalchemy import event

            @event.listens_for(_engine, "connect")
            def _fk_on(conn, _):
                conn.execute("PRAGMA foreign_keys=ON")
        else:
            # Serverless: no pool kept between invocations; Neon's pooler can't use
            # server-side prepared statements.
            _engine = create_engine(url, poolclass=NullPool, connect_args={"prepare_threshold": None})
        metadata.create_all(_engine)
        _migrate(_engine)
    return _engine

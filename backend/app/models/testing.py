from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, now

OBSERVED = ("works", "partial", "broken", "missing", "skip")
OBSERVED_POINTS = {"works": 1.0, "partial": 0.5, "broken": 0.0, "missing": 0.0}
MODES = ("manual", "agent")


class TestSession(Base):
    __tablename__ = "test_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[str] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    release: Mapped[str] = mapped_column(String(40))
    environment: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    mode: Mapped[str] = mapped_column(String(12), default="manual")
    agent: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(12), default="open", index=True)
    scope: Mapped[list[str]] = mapped_column(JSON, default=list)
    scope_info: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    drafts: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    started_at: Mapped[datetime] = mapped_column(default=now, index=True)
    finished_at: Mapped[datetime | None]
    transcript: Mapped[str] = mapped_column(Text, default="")
    transcript_sha256: Mapped[str | None] = mapped_column(String(64))
    summary: Mapped[str] = mapped_column(Text, default="")
    rows_total: Mapped[int] = mapped_column(Integer, default=0)
    rows_done: Mapped[int] = mapped_column(Integer, default=0)


class Result(Base):
    __tablename__ = "results"
    __table_args__ = (UniqueConstraint("session_id", "row_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("test_sessions.id", ondelete="CASCADE"), index=True)
    row_id: Mapped[str] = mapped_column(ForeignKey("rows.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[str] = mapped_column(String(32), index=True)
    release: Mapped[str] = mapped_column(String(40), index=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    observed: Mapped[str] = mapped_column(String(12))
    note: Mapped[str] = mapped_column(Text, default="")
    suggestion: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    attachments: Mapped[list[int]] = mapped_column(JSON, default=list)
    guided: Mapped[bool] = mapped_column(Boolean, default=False)
    command_seen: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(default=now)
    updated_at: Mapped[datetime] = mapped_column(default=now, onupdate=now)


class RowVerification(Base):
    __tablename__ = "row_verifications"
    __table_args__ = (UniqueConstraint("row_id", "release"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    row_id: Mapped[str] = mapped_column(ForeignKey("rows.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[str] = mapped_column(String(32), index=True)
    release: Mapped[str] = mapped_column(String(40))
    observed: Mapped[str] = mapped_column(String(12))
    via: Mapped[str] = mapped_column(String(20))
    supporting: Mapped[list[int]] = mapped_column(JSON, default=list)
    verified_at: Mapped[datetime] = mapped_column(default=now)

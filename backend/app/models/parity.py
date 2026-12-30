from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, now

GRADES = ("full", "partial", "none", "untested")
POINTS = {"full": 1.0, "partial": 0.5, "none": 0.0}


class Product(Base):
    __tablename__ = "products"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(32), default="")
    summary: Mapped[str] = mapped_column(Text, default="")
    alt_of: Mapped[str] = mapped_column(String(120), default="")
    family_group: Mapped[str] = mapped_column(String(20), default="")
    ranker_group: Mapped[str] = mapped_column(String(20), default="other")
    status: Mapped[str] = mapped_column(String(20), default="available")
    repository: Mapped[str] = mapped_column(String(200), default="")
    identifier: Mapped[str] = mapped_column(String(120), default="")
    licence: Mapped[str] = mapped_column(String(40), default="Apache-2.0")
    hue: Mapped[str | None] = mapped_column(String(20))
    sort: Mapped[int] = mapped_column(Integer, default=0)
    legacy_id: Mapped[str | None] = mapped_column(String(32), unique=True)
    release_version: Mapped[str | None] = mapped_column(String(40))
    release_date: Mapped[str | None] = mapped_column(String(40))
    release_url: Mapped[str | None] = mapped_column(String(300))
    commits: Mapped[int | None] = mapped_column(Integer)
    commits_counted_at: Mapped[str | None] = mapped_column(String(40))
    registry_note: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(default=now)
    updated_at: Mapped[datetime] = mapped_column(default=now, onupdate=now)


class Comparison(Base):
    __tablename__ = "comparisons"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    product_id: Mapped[str] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), unique=True)
    title: Mapped[str] = mapped_column(String(300), default="")
    h1: Mapped[str] = mapped_column(String(300), default="")
    baseline_name: Mapped[str] = mapped_column(String(160), default="")
    baseline_note: Mapped[str] = mapped_column(String(300), default="")
    baseline_extra: Mapped[list[Any]] = mapped_column(JSON, default=list)
    revision: Mapped[str] = mapped_column(String(40), default="")
    tested_version: Mapped[str | None] = mapped_column(String(40))
    lanes: Mapped[list[Any]] = mapped_column(JSON, default=list)
    categories: Mapped[list[Any]] = mapped_column(JSON, default=list)
    sections: Mapped[list[Any]] = mapped_column(JSON, default=list)
    refs: Mapped[list[Any]] = mapped_column(JSON, default=list)
    legacy: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    score_check: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    needs_reverify: Mapped[bool] = mapped_column(Boolean, default=False)
    reverify_release: Mapped[str | None] = mapped_column(String(40))
    release: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    release_version: Mapped[str | None] = mapped_column(String(40))
    updated_at: Mapped[datetime] = mapped_column(default=now, onupdate=now)
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"))


class Row(Base):
    __tablename__ = "rows"

    id: Mapped[str] = mapped_column(String(48), primary_key=True)
    comparison_id: Mapped[int] = mapped_column(ForeignKey("comparisons.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[str] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    cat: Mapped[int] = mapped_column(Integer, default=0)
    feature: Mapped[str] = mapped_column(Text)
    baseline_note: Mapped[str] = mapped_column(Text, default="")
    sources: Mapped[list[str]] = mapped_column(JSON, default=list)
    confidence: Mapped[str] = mapped_column(String(20), default="")
    scored: Mapped[bool] = mapped_column(Boolean, default=True)
    beyond: Mapped[bool] = mapped_column(Boolean, default=False)
    dist: Mapped[bool] = mapped_column(Boolean, default=False)
    added_in: Mapped[str | None] = mapped_column(String(40))
    grades: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    extra: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    section: Mapped[str] = mapped_column(String(20), default="parity")
    category: Mapped[str] = mapped_column(String(80), default="")
    gap: Mapped[Any] = mapped_column(JSON, nullable=True)
    probe: Mapped[Any] = mapped_column(JSON, nullable=True)
    history: Mapped[list[Any]] = mapped_column(JSON, default=list)
    retired_in: Mapped[str | None] = mapped_column(String(40))
    updated_at: Mapped[datetime] = mapped_column(default=now, onupdate=now)
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"))


class Source(Base):
    __tablename__ = "sources"
    __table_args__ = (UniqueConstraint("comparison_id", "tag"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    comparison_id: Mapped[int] = mapped_column(ForeignKey("comparisons.id", ondelete="CASCADE"), index=True)
    tag: Mapped[str] = mapped_column(String(80))
    title: Mapped[str] = mapped_column(Text, default="")
    publisher: Mapped[str] = mapped_column(String(200), default="")
    date_read: Mapped[str] = mapped_column(String(200), default="")
    url: Mapped[str] = mapped_column(String(600), default="")
    kind: Mapped[str] = mapped_column(String(60), default="")
    note: Mapped[str] = mapped_column(Text, default="")


class RowRevision(Base):
    __tablename__ = "row_revisions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    row_id: Mapped[str] = mapped_column(ForeignKey("rows.id", ondelete="CASCADE"), index=True)
    account_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"))
    at: Mapped[datetime] = mapped_column(default=now, index=True)
    reason: Mapped[str] = mapped_column(Text, default="")
    before: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    after: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)


class GradeProposal(Base):
    __tablename__ = "grade_proposals"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    row_id: Mapped[str] = mapped_column(ForeignKey("rows.id", ondelete="CASCADE"), index=True)
    lane: Mapped[str] = mapped_column(String(32), default="m")
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    grade: Mapped[str] = mapped_column(String(20))
    evidence: Mapped[str] = mapped_column(Text, default="")
    release: Mapped[str | None] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(20), default="open", index=True)
    resolved_by: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"))
    resolved_at: Mapped[datetime | None]
    note: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(default=now)


class ShippedRow(Base):
    __tablename__ = "shipped_rows"

    row_id: Mapped[str] = mapped_column(ForeignKey("rows.id", ondelete="CASCADE"), primary_key=True)
    revision: Mapped[str] = mapped_column(String(40), default="")
    fields: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    loaded_at: Mapped[datetime] = mapped_column(default=now, onupdate=now)


class RowConflict(Base):
    __tablename__ = "row_conflicts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    row_id: Mapped[str] = mapped_column(ForeignKey("rows.id", ondelete="CASCADE"), index=True)
    field: Mapped[str] = mapped_column(String(64))
    base: Mapped[Any] = mapped_column(JSON, nullable=True)
    mine: Mapped[Any] = mapped_column(JSON, nullable=True)
    shipped: Mapped[Any] = mapped_column(JSON, nullable=True)
    revision: Mapped[str] = mapped_column(String(40), default="")
    status: Mapped[str] = mapped_column(String(20), default="open", index=True)
    created_at: Mapped[datetime] = mapped_column(default=now)
    resolved_by: Mapped[int | None] = mapped_column(ForeignKey("accounts.id", ondelete="SET NULL"))
    resolved_at: Mapped[datetime | None]


class ParityRelease(Base):
    __tablename__ = "parity_release"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    version: Mapped[str] = mapped_column(String(40), default="")
    released: Mapped[str] = mapped_column(String(40), default="")
    methodology_version: Mapped[str] = mapped_column(String(40), default="")
    source: Mapped[str] = mapped_column(String(20), default="bundled")
    sha256: Mapped[str] = mapped_column(String(64), default="")
    path: Mapped[str] = mapped_column(Text, default="")
    counts: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    products: Mapped[list[Any]] = mapped_column(JSON, default=list)
    loaded_at: Mapped[datetime] = mapped_column(default=now)
    newest_version: Mapped[str | None] = mapped_column(String(40))
    newest_checked_at: Mapped[datetime | None]
    family: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)

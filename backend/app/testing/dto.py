from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import iso
from app.engine.dto import accounts_by_ids
from app.models.parity import Row
from app.models.testing import Result, RowVerification, TestSession
from app.testing import scope, scores


def session_dto(item: TestSession, accounts: dict[int, dict[str, Any]]) -> dict[str, Any]:
    return {
        "id": item.id, "account": accounts.get(item.account_id), "product": item.product_id, "release": item.release,
        "environment": item.environment or {}, "mode": item.mode, "agent": item.agent or {}, "status": item.status,
        "started_at": iso(item.started_at), "finished_at": iso(item.finished_at), "summary": item.summary or "",
        "rows_total": item.rows_total or 0, "rows_done": item.rows_done or 0, "has_transcript": bool(item.transcript_sha256),
        "scope": scope.dto(item),
    }


def sessions(db: Session, items: list[TestSession]) -> list[dict[str, Any]]:
    accounts = accounts_by_ids(db, {item.account_id for item in items})
    return [session_dto(item, accounts) for item in items]


def result_dto(item: Result, accounts: dict[int, dict[str, Any]]) -> dict[str, Any]:
    return {
        "id": item.id, "session": item.session_id, "row": item.row_id, "product": item.product_id, "release": item.release,
        "account": accounts.get(item.account_id), "observed": item.observed, "note": item.note or "", "suggestion": item.suggestion or None,
        "attachments": list(item.attachments or []), "guided": bool(item.guided), "command_seen": bool(item.command_seen), "created_at": iso(item.created_at), "updated_at": iso(item.updated_at),
    }


def verification_dto(item: RowVerification | None) -> dict[str, Any] | None:
    if item is None:
        return None
    supporting = list(item.supporting or [])
    verified = item.via == "review"
    return {"row": item.row_id, "release": item.release, "observed": item.observed, "via": item.via, "verified": verified,
            "testers": len(supporting), "supporting": supporting, "agreed_at": iso(item.verified_at),
            "verified_at": iso(item.verified_at) if verified else None}


def session_detail(db: Session, item: TestSession) -> dict[str, Any]:
    comparison = scores.comparison_of(db, item.product_id)
    key = scores.form_key(comparison)
    ids = list(item.scope or [])
    drafts = item.drafts or {}
    rows = {row.id: row for row in db.scalars(select(Row).where(Row.id.in_(ids))).all()} if ids else {}
    results = {result.row_id: result for result in db.scalars(select(Result).where(Result.session_id == item.id)).all()}
    accounts = accounts_by_ids(db, {item.account_id})
    out_rows = []
    for row_id in ids:
        row = rows.get(row_id)
        if row is None:
            continue
        result = results.get(row_id)
        out_rows.append({"id": row.id, "cat": row.cat, "feature": row.feature, "baseline_note": row.baseline_note or "",
                         "official": scores.grade_of(row, key), "starred": scores.starred(row, key), "guided": scope.guided(row), "checkable": scope.checkable(row),
                         "draft": drafts.get(row_id), "result": result_dto(result, accounts) if result is not None else None})
    return {"session": session_dto(item, accounts), "rows": out_rows, "categories": scores.categories(comparison)}

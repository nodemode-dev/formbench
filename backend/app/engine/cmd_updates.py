from typing import Any

from sqlalchemy import select

from app.core.db import iso, now
from app.engine.cmd_parity import apply_row, need_row
from app.engine.commands import CommandError, Ctx, command
from app.models.parity import Row, RowConflict
from app.parity import merge

CHOICES = ("mine", "shipped")


def current(row: Row, field: str) -> Any:
    if field == merge.DROPPED:
        return row.feature
    return merge.row_fields(row).get(field)


def conflict_dto(c: RowConflict, row: Row) -> dict:
    return {"id": c.id, "row": c.row_id, "product": row.product_id, "feature": row.feature, "field": c.field,
            "base": c.base, "mine": current(row, c.field), "shipped": c.shipped, "revision": c.revision,
            "status": c.status, "created_at": iso(c.created_at)}


@command("updates.list", "List the changes in new parity data that clash with edits made here", {"product": {"type": "string"}},
         mutates=False, role="maintainer", scope="maintain", tool="list_data_update_questions",
         when="Use after new parity data loads, to see each field both the data and this computer changed, waiting for a decision.")
def updates_list(ctx: Ctx, product: str | None = None) -> list[dict]:
    q = select(RowConflict, Row).join(Row, Row.id == RowConflict.row_id).where(RowConflict.status == merge.OPEN)
    if product:
        q = q.where(Row.product_id == product)
    q = q.order_by(Row.product_id, Row.position, RowConflict.field)
    return [conflict_dto(c, r) for c, r in ctx.db.execute(q)]


def take_shipped(ctx: Ctx, c: RowConflict, row: Row) -> None:
    reason = f"Took the shipped value from parity data {c.revision}".rstrip()
    if c.field == merge.DROPPED:
        ctx.db.delete(row)
        ctx.db.flush()
        ctx.emit("row.updated", row=c.row_id, product=row.product_id, before={"feature": row.feature}, after={}, reason=reason)
        return
    if c.field.startswith("grades."):
        lane = c.field.removeprefix("grades.")
        if c.shipped is None:
            apply_row(ctx, row, {"grades": {k: v for k, v in row.grades.items() if k != lane}}, reason)
        else:
            apply_row(ctx, row, {"grade_cell": (lane, c.shipped)}, reason)
        return
    apply_row(ctx, row, {c.field: c.shipped}, reason)


@command("updates.resolve", "Keep the local value or take the shipped one for a clashing field", {
    "conflict": {"type": "integer", "required": True}, "choice": {"type": "string", "required": True, "enum": list(CHOICES)}},
    role="maintainer", scope="maintain", tool="resolve_data_update_question",
    when="Use only when the person decides a clash between new parity data and their own edit: mine keeps theirs, shipped takes the data's.")
def updates_resolve(ctx: Ctx, conflict: int, choice: str) -> dict:
    if choice not in CHOICES:
        raise CommandError("choice is mine or shipped", 422)
    c = ctx.db.get(RowConflict, conflict)
    if c is None:
        raise CommandError("No such question", 404)
    if c.status != merge.OPEN:
        raise CommandError(f"This question is already answered ({c.status})", 409)
    row = need_row(ctx.db, c.row_id)
    status = merge.KEPT if choice == "mine" else "shipped"
    out = {**conflict_dto(c, row), "status": status}
    removes_row = choice == "shipped" and c.field == merge.DROPPED
    if not removes_row:
        c.status = status
        c.resolved_by = ctx.account_id
        c.resolved_at = now()
    if choice == "shipped":
        take_shipped(ctx, c, row)
    ctx.db.flush()
    ctx.emit("updates.resolved", conflict=conflict, choice=choice)
    return out

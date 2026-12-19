import threading
from typing import Any

from app.engine import hooks
from app.engine.commands import Ctx, command
from app.parity import analytics

_lock = threading.Lock()
_cache: dict[str, Any] = {"key": None, "value": None}
_previous: dict[str, Any] = {}


def forget(*_: Any, **__: Any) -> None:
    with _lock:
        _cache["key"] = None
        _cache["value"] = None


hooks.on("row.updated")(forget)
hooks.on("release.published")(forget)


@command("analytics.get", "Summarise the parity data for the dashboards", mutates=False, tool="get_analytics",
         when="Use for dashboard figures in one read: totals and change since the previous release, every Form app's grades, "
              "categories, grade-change history, sources by kind and age, grade flows, rivals and testing activity.")
def analytics_get(ctx: Ctx) -> dict:
    key = analytics.fingerprint(ctx.db)
    ctx.db.commit()
    with _lock:
        if _cache["key"] == key and _cache["value"] is not None:
            return _cache["value"]
        value = analytics.build(ctx.db, _previous)
        _cache["key"] = key
        _cache["value"] = value
        return value

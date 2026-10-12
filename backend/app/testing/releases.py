from typing import Any

from app.engine import activity, hooks
from app.engine.commands import Ctx
from app.testing import scores
from app.testing.signals import relay


def _product_id(product: Any) -> str | None:
    if isinstance(product, str):
        value = product.strip()
        return value[len("product:"):] if value.startswith("product:") else value or None
    return getattr(product, "id", None) or getattr(product, "product_id", None)


def _version(version: Any) -> str | None:
    if isinstance(version, str):
        return version.strip() or None
    found = getattr(version, "version", None)
    return found.strip() or None if isinstance(found, str) else None


@hooks.on("release.published")
def flag_reverify(ctx: Ctx, product: Any = None, version: Any = None, **_: Any) -> None:
    pid = _product_id(product)
    ver = _version(version)
    if not pid or not ver:
        return
    comparison = scores.comparison_of(ctx.db, pid)
    if comparison is not None:
        if comparison.needs_reverify and comparison.reverify_release == ver:
            return
        comparison.needs_reverify = True
        comparison.reverify_release = ver
        ctx.emit("comparison", product=pid, action="reverify")
    activity.record(relay(ctx), "release.published", target=f"product:{pid}", product=pid, data={"version": ver})
    activity.notify_followers(relay(ctx), f"product:{pid}", "release.published", data={"version": ver})

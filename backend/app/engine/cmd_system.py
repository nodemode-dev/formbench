from app.core import config
from app.engine import cmd_release, cmd_submissions, settings
from app.engine.commands import CommandError, Ctx, command


@command("system.info", "Show FormBench's version and sign-in options", mutates=False, tool="get_system_info",
         when="Use first to check that FormBench answers and which version and sign-in methods it offers.")
def system_info(ctx: Ctx) -> dict:
    out = config.describe()
    out["you"] = None if ctx.account is None else {"handle": ctx.account.handle, "role": ctx.account.role}
    out["via"] = ctx.via
    return out


@command("settings.get", "Read FormBench settings", mutates=False, tool="get_settings",
         when="Use to read verification thresholds and other site rules; admins see every setting.")
def settings_get(ctx: Ctx) -> dict:
    return settings.snapshot(ctx.db, public_only=not ctx.at_least("admin"))


@command("settings.set", "Change a FormBench setting", {"key": {"type": "string", "required": True, "enum": sorted(settings.DEFAULTS)},
                                                          "value": {"required": True, "description": "The new value, as JSON"}},
         role="admin", scope="admin", tool="set_setting", when="Use only when an admin asks to change a site rule such as the verification threshold.")
def settings_set(ctx: Ctx, key: str, value) -> dict:
    current = settings.DEFAULTS[key]
    if isinstance(current, bool) and not isinstance(value, bool):
        raise CommandError(f"{key} takes true or false", 422)
    if isinstance(current, int) and not isinstance(current, bool) and (not isinstance(value, int) or isinstance(value, bool)):
        raise CommandError(f"{key} takes a whole number", 422)
    if key == "parity_checkout":
        if not isinstance(value, str):
            raise CommandError("parity_checkout takes the folder of a formai-parity checkout, as text", 422)
        cmd_release.require_owner(ctx, "choose the formai-parity checkout")
        value = str(cmd_release.valid_checkout(value.strip())) if value.strip() else ""
    if key in ("review_key", "review_login"):
        if not isinstance(value, str):
            raise CommandError(f"{key} takes text", 422)
        cmd_release.require_owner(ctx, "choose the key that signs reviews")
        value = cmd_submissions.valid_key(value) if key == "review_key" else cmd_submissions.valid_login(value)
    settings.put(ctx.db, key, value, ctx.account_id)
    ctx.emit("settings.changed", key=key)
    return {"key": key, "value": value}

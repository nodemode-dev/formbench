from app.core import config, events, lifecycle
from app.core.db import iso, now
from app.engine.commands import CommandError, Ctx, command
from app.engine import stage_phone
from app.engine.stage_ids import catalogue_id
from app.stage import family, frame_proxy

place = stage_phone if config.ANDROID else family

PRODUCT = {"type": "string", "required": True, "maxLength": 40, "description": "Form app id, for example formlit"}
HERE_ONLY = "The test stage works only in FormBench on this computer, not on a hosted FormBench."


def _plain(value: str) -> str:
    text = (value or "").strip().lower()
    return text[len("product:"):] if text.startswith("product:") else text


def _here() -> None:
    if not config.LOCAL:
        raise CommandError(HERE_ONLY, 403)


def _local(ctx: Ctx) -> bool:
    return config.LOCAL and ctx.scopes is None and ctx.via in ("window", "cli")


def _approved(ctx: Ctx) -> bool:
    return config.LOCAL and ctx.via == "mcp" and ctx.confirmed


def _window(ctx: Ctx) -> bool:
    return config.LOCAL and ctx.scopes is None and ctx.via == "window"


def link_for(product: str) -> str:
    return "formai://app/%s" % catalogue_id(product)


def _with_link(item: dict) -> dict:
    return {**item, "link": link_for(item["product"])}


@command("stage.apps", "List the Form apps the test stage can open", mutates=False, tool="list_stage_apps",
         when="Use to see which Form apps are installed or running on this computer, their window address and whether FormBench can show that window.")
def stage_apps(ctx: Ctx) -> list:
    _here()
    return [_with_link(item) for item in place.list_all(with_claim=_window(ctx))]


@command("stage.open", "Open a Form app on the test stage", {"product": PRODUCT}, role="tester", scope="test", tool="open_stage_app",
         when="Use to start a Form app for a guided test if it is not running and get its window address and whether it can be framed. For an outside agent the person is asked first, and the app then opens on the Stage page in their window.")
def stage_open(ctx: Ctx, product: str) -> dict:
    _here()
    pid = _plain(product)
    try:
        before = place.status(pid)
    except family.FamilyError as exc:
        raise CommandError(str(exc), 404)
    started = False
    note = ""
    if config.ANDROID or not before["running"]:
        if not before["can_start"] and (before["installed"] or before["checkout"]):
            return {**_with_link(before), "started": False, "next": before["why"] or "%s has no window to start." % before["name"]}
        if not before["can_start"]:
            return {**_with_link(before), "started": False,
                    "next": "%s is not installed. Install it with FormPortal (%s), then open it again." % (before["name"], link_for(pid))}
        if not _local(ctx) and not _approved(ctx):
            return {**_with_link(before), "started": False, "next": "Start %s from the FormBench window, or start it yourself, then ask again." % before["name"]}
        try:
            started = place.start(pid)["started"]
        except family.FamilyError as exc:
            raise CommandError(str(exc), 409)
    after = place.status(pid, with_claim=_local(ctx))
    if not before["running"]:
        note = ("FormBench started %s; its window appears here once it answers." % after["name"] if after["opens_here"] else
                "FormBench started %s as its own app, outside FormBench: %s" % (after["name"], after["why"]))
    if _approved(ctx) and after["opens_here"]:
        ctx.emit("stage.show", product=pid)
        note = "%s The Stage page in FormBench shows it to the person." % (note or "%s was already running." % after["name"])
    return {**_with_link(after), "started": started, "next": note}


@command("stage.stop", "Stop a Form app the test stage started", {"product": PRODUCT}, role="tester", scope="test", tool="stop_stage_app",
         when="Use to quit a Form app that FormBench started for a test; apps started some other way are left alone.")
def stage_stop(ctx: Ctx, product: str) -> dict:
    _here()
    if not _local(ctx) and not _approved(ctx):
        raise CommandError("Only the FormBench window or command line stops apps", 403)
    try:
        return place.stop(_plain(product))
    except family.FamilyError as exc:
        raise CommandError(str(exc), 409)


@command("stage.install", "Hand an app's install to FormPortal",
         {"product": PRODUCT,
          "confirm": {"type": "boolean", "description": "true from the FormBench window to open the link in FormPortal; otherwise only the link is returned"}},
         role="tester", scope="test", tool="get_install_link",
         when="Use when the app to test is not installed: it returns the formai:// link that opens the app's page in FormPortal, where the person installs it. FormBench never installs anything itself.")
def stage_install(ctx: Ctx, product: str, confirm: bool | None = None) -> dict:
    _here()
    pid = _plain(product)
    try:
        a = family.app(pid)
    except family.FamilyError as exc:
        raise CommandError(str(exc), 404)
    link = link_for(pid)
    opened = False
    if confirm:
        if not _window(ctx):
            raise CommandError("Only the FormBench window opens FormPortal; pass the link to the person instead", 403)
        opened = place.open_link(link)
    return {"product": pid, "name": a["name"], "link": link, "opened": opened,
            "next": "FormPortal shows %s's page; install it there, then press Start in FormBench." % a["name"] if opened else
            "Open %s to install %s with FormPortal." % (link, a["name"])}


def _ran(product: str, name: str, ok: bool) -> None:
    events.publish("stage.ran", product=product, command=name, ok=ok, via="relay", at=iso(now()))


@lifecycle.on_startup(order=60, engine_only=True)
def _reap_left() -> None:
    if config.LOCAL and not config.ANDROID:
        family.reap()
        frame_proxy.on_command(_ran)


@lifecycle.on_shutdown
def _stop_started() -> None:
    family.stop_all()

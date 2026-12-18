from app.core import lifecycle
from app.engine.commands import CommandError, Ctx, command
from app.engine.stage_ids import catalogue_id
from app.stage import family

PRODUCT = {"type": "string", "required": True, "maxLength": 40, "description": "Form app id, for example formlit"}


def _plain(value: str) -> str:
    text = (value or "").strip().lower()
    return text[len("product:"):] if text.startswith("product:") else text


def _local(ctx: Ctx) -> bool:
    return ctx.scopes is None and ctx.via in ("window", "cli")


def link_for(product: str) -> str:
    return "formai://app/%s" % catalogue_id(product)


def _with_link(item: dict) -> dict:
    return {**item, "link": link_for(item["product"])}


@command("stage.apps", "List the Form apps the test stage can open", mutates=False, tool="list_stage_apps",
         when="Use to see which Form apps are installed or running on this computer, their window address and whether FormBench can show that window.")
def stage_apps(ctx: Ctx) -> list:
    return [_with_link(item) for item in family.list_all()]


@command("stage.open", "Open a Form app on the test stage", {"product": PRODUCT}, role="tester", scope="test", tool="open_stage_app",
         when="Use to start a Form app for a guided test if it is not running and get its window address and whether it can be framed; only the FormBench window or command line starts apps.")
def stage_open(ctx: Ctx, product: str) -> dict:
    pid = _plain(product)
    try:
        before = family.status(pid)
    except family.FamilyError as exc:
        raise CommandError(str(exc), 404)
    started = False
    note = ""
    if not before["running"]:
        if not before["can_start"]:
            return {**_with_link(before), "started": False,
                    "next": "%s is not installed. Install it with FormPortal (%s), then open it again." % (before["name"], link_for(pid))}
        if not _local(ctx):
            return {**_with_link(before), "started": False, "next": "Start %s from the FormBench window, or start it yourself, then ask again." % before["name"]}
        try:
            started = family.start(pid)["started"]
        except family.FamilyError as exc:
            raise CommandError(str(exc), 409)
        note = "FormBench started %s; its window appears here once it answers." % before["name"]
    after = family.status(pid, with_claim=_local(ctx))
    return {**_with_link(after), "started": started, "next": note}


@command("stage.stop", "Stop a Form app the test stage started", {"product": PRODUCT}, role="tester", scope="test", tool="stop_stage_app",
         when="Use to quit a Form app that FormBench started for a test; apps started some other way are left alone.")
def stage_stop(ctx: Ctx, product: str) -> dict:
    if not _local(ctx):
        raise CommandError("Only the FormBench window or command line stops apps", 403)
    try:
        return family.stop(_plain(product))
    except family.FamilyError as exc:
        raise CommandError(str(exc), 409)


@command("stage.install", "Hand an app's install to FormPortal",
         {"product": PRODUCT,
          "confirm": {"type": "boolean", "description": "true from the FormBench window to open the link in FormPortal; otherwise only the link is returned"}},
         role="tester", scope="test", tool="get_install_link",
         when="Use when the app to test is not installed: it returns the formai:// link that opens the app's page in FormPortal, where the person installs it. FormBench never installs anything itself.")
def stage_install(ctx: Ctx, product: str, confirm: bool | None = None) -> dict:
    pid = _plain(product)
    try:
        a = family.app(pid)
    except family.FamilyError as exc:
        raise CommandError(str(exc), 404)
    link = link_for(pid)
    opened = False
    if confirm:
        if ctx.scopes is not None or ctx.via != "window":
            raise CommandError("Only the FormBench window opens FormPortal; pass the link to the person instead", 403)
        opened = family.open_link(link)
    return {"product": pid, "name": a["name"], "link": link, "opened": opened,
            "next": "FormPortal shows %s's page; install it there, then press Start in FormBench." % a["name"] if opened else
            "Open %s to install %s with FormPortal." % (link, a["name"])}


@lifecycle.on_shutdown
def _stop_started() -> None:
    family.stop_all()

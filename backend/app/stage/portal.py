import json
import os
import sys
from pathlib import Path

STATE_FILE = "installed.json"
PREFS_FILE = "preferences.json"
APP_FILE = "form-app.json"
APP_FORMAT = "form-app"
APP_FORMAT_VERSIONS = (1, 2)
CHANNELS = ("stable", "beta", "nightly")
ROOT_ENV = "FORMPORTAL_ROOT"
SEARCH_DEPTH = 4
HELPERS = {"engine", "server", "backend", "core", "node", "cli", "mcp"}


def _home() -> Path:
    raw = os.environ.get("HOME") or os.environ.get("USERPROFILE")
    return Path(raw) if raw else Path.home()


def default_roots() -> list[Path]:
    home = _home()
    if sys.platform == "darwin":
        support = home / "Library" / "Application Support"
        return [support / "studio.formai.portal", support / "dev.formai.portal"]
    if os.name == "nt":
        local = os.environ.get("LOCALAPPDATA")
        return [(Path(local) if local else home / "AppData" / "Local") / "FormPortal"]
    xdg = os.environ.get("XDG_DATA_HOME", "").strip()
    return [(Path(xdg) if xdg and Path(xdg).is_absolute() else home / ".local" / "share") / "formportal"]


def _looks_like_root(folder: Path) -> bool:
    return (folder / STATE_FILE).is_file() or (folder / PREFS_FILE).is_file() or (folder / "apps").is_dir()


def candidates() -> list[Path]:
    out: list[Path] = []
    env = os.environ.get(ROOT_ENV, "").strip()
    if env:
        out.append(Path(env).expanduser())
    out.extend(default_roots())
    return out


def locate() -> Path | None:
    for folder in candidates():
        try:
            if folder.is_dir() and _looks_like_root(folder):
                return folder
        except OSError:
            continue
    return None


def _read_json(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _text(value) -> str:
    return value.strip() if isinstance(value, str) else ""


def _apps_folders(root: Path) -> set[Path]:
    data = _read_json(root / PREFS_FILE)
    folders = data.get("app_folders") if isinstance(data.get("app_folders"), dict) else {}
    out = {Path(_text(data.get("apps_folder"))).expanduser() if _text(data.get("apps_folder")) else root / "apps"}
    out |= {Path(_text(v)).expanduser() for v in folders.values() if _text(v)}
    return out


def _version_entry(raw) -> dict | None:
    if not isinstance(raw, dict) or not _text(raw.get("path")):
        return None
    return {"version": _text(raw.get("version")), "path": _text(raw.get("path"))}


def find_app_file(folder: Path, depth: int = SEARCH_DEPTH) -> Path | None:
    stack = [(folder, 0)]
    while stack:
        at, level = stack.pop(0)
        try:
            entries = sorted(os.scandir(at), key=lambda e: e.name)
        except OSError:
            continue
        for entry in entries:
            if entry.is_file() and entry.name == APP_FILE:
                return Path(entry.path)
        if level < depth:
            stack.extend((Path(e.path), level + 1) for e in entries if e.is_dir(follow_symlinks=False))
    return None


def read_app_file(path: Path | None) -> dict:
    if path is None:
        return {}
    data = _read_json(path)
    if data.get("format") != APP_FORMAT:
        return {}
    version = data.get("format_version", 1)
    if not isinstance(version, int) or version not in APP_FORMAT_VERSIONS:
        return {}
    return data


def installs() -> list[dict]:
    root = locate()
    if root is None:
        return []
    out: list[dict] = []
    for raw in _read_json(root / STATE_FILE).get("installs") or []:
        if not isinstance(raw, dict):
            continue
        product = _text(raw.get("product"))
        channel = _text(raw.get("channel")).lower()
        current = _version_entry(raw.get("current"))
        if product and channel in CHANNELS and current is not None:
            out.append({"product": product, "channel": channel, "version": current["version"], "path": current["path"]})
    known = {(i["product"], i["channel"]) for i in out}
    for base in sorted(_apps_folders(root)):
        try:
            products = sorted((e for e in os.scandir(base) if e.is_dir() and not e.name.startswith(".")), key=lambda e: e.name)
        except OSError:
            continue
        for entry in products:
            for channel in CHANNELS:
                folder = Path(entry.path) / channel
                if (entry.name, channel) in known or not folder.is_dir():
                    continue
                version = _text(read_app_file(find_app_file(folder)).get("version"))
                out.append({"product": entry.name, "channel": channel, "version": version, "path": str(folder)})
    for install in out:
        if not install["version"] and Path(install["path"]).is_dir():
            install["version"] = _text(read_app_file(find_app_file(Path(install["path"]))).get("version"))
    return [i for i in out if Path(i["path"]).exists()]


def install_of(names: tuple[str, ...], found: list[dict]) -> dict | None:
    wanted = {n.lower() for n in names}
    hits = [i for i in found if i["product"].lower() in wanted]
    hits.sort(key=lambda i: CHANNELS.index(i["channel"]))
    return hits[0] if hits else None


def program_in(folder: Path, product: str) -> Path | None:
    try:
        files = sorted(Path(e.path) for e in os.scandir(folder) if e.is_file() and os.access(e.path, os.X_OK))
    except OSError:
        return None
    named = {p.name.lower(): p for p in files}
    windows = [p for p in files if not set(p.stem.lower().split("-")) & HELPERS]
    return named.get(product) or named.get(product + "-desktop") or next(iter(windows), None)


def _open_target(folder: Path, product: str) -> Path | None:
    try:
        entries = sorted(Path(e.path) for e in os.scandir(folder) if e.name != APP_FILE)
    except OSError:
        return None
    if len(entries) == 1 and entries[0].is_dir() and entries[0].suffix != ".app":
        return _open_target(entries[0], product)
    if sys.platform == "darwin":
        return next((p for p in entries if p.suffix == ".app"), None)
    if os.name == "nt":
        exes = [p for p in entries if p.suffix.lower() == ".exe" and "uninstall" not in p.name.lower()]
        named = [p for p in exes if p.stem.lower().replace(" ", "") == product.lower()]
        return (named or exes or [None])[0]
    image = next((p for p in entries if p.suffix.lower() == ".appimage"), None)
    if image:
        return image
    files = [p for p in entries if p.is_file() and os.access(p, os.X_OK)]
    return next((p for p in files if p.name.lower() == product.lower()), next(iter(files), None)) or program_in(folder / "usr" / "bin", product.lower()) or program_in(folder / "bin", product.lower())


def executable(install: dict) -> Path | None:
    target = _open_target(Path(install["path"]), install["product"])
    if target is None:
        return None
    if target.suffix == ".app":
        inner = target / "Contents" / "MacOS"
        try:
            return next((p for p in sorted(inner.iterdir()) if p.is_file() and os.access(p, os.X_OK)), None)
        except OSError:
            return None
    return target

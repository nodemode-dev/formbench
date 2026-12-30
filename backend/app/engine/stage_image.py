import os
import shutil
import signal
import subprocess
import sys
import threading
from pathlib import Path

from app.core import config

MOUNT_WAIT = 15.0
UNPACK_WAIT = 900.0
END_WAIT = 5.0
OUTER = ("APPIMAGE", "APPDIR", "OWD", "ARGV0")


class Image:
    def __init__(self, folder: Path, proc: subprocess.Popen | None = None) -> None:
        self.folder = folder
        self.proc = proc

    def end(self) -> None:
        if self.proc is not None:
            _end(self.proc)


def is_image(path: Path) -> bool:
    return sys.platform.startswith("linux") and path.suffix.lower() == ".appimage"


def open_image(path: Path, product: str) -> Image | None:
    return _mount(path) or _unpack(path, product)


def _env() -> dict:
    return {k: v for k, v in os.environ.items() if k not in OUTER}


def _end(proc: subprocess.Popen) -> None:
    for sign in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.killpg(proc.pid, sign)
            proc.wait(END_WAIT)
            return
        except ProcessLookupError:
            return
        except (OSError, subprocess.TimeoutExpired):
            continue


def _mount(path: Path) -> Image | None:
    try:
        proc = subprocess.Popen([str(path), "--appimage-mount"], env=_env(), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, start_new_session=True)
    except OSError:
        return None
    said: list[bytes] = []
    reader = threading.Thread(target=lambda: said.append(proc.stdout.readline()), name="stage-image", daemon=True)
    reader.start()
    reader.join(MOUNT_WAIT)
    folder = Path(said[0].decode("utf-8", errors="replace").strip()) if said else Path()
    if folder.is_absolute() and folder.is_dir():
        return Image(folder, proc)
    _end(proc)
    return None


def _unpack(path: Path, product: str) -> Image | None:
    try:
        info = path.stat()
        home = config.DATA_DIR / "stage-images" / product
        mine = home / ("%d-%d" % (info.st_size, info.st_mtime_ns))
        root = mine / "squashfs-root"
        if (mine / "whole").is_file() and root.is_dir():
            return Image(root)
        shutil.rmtree(home, ignore_errors=True)
        mine.mkdir(parents=True)
        done = subprocess.run([str(path), "--appimage-extract"], cwd=mine, env=_env(), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                              stderr=subprocess.DEVNULL, timeout=UNPACK_WAIT, check=False)
        if done.returncode == 0 and root.is_dir():
            (mine / "whole").touch()
            return Image(root)
        shutil.rmtree(home, ignore_errors=True)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return None

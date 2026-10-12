import hashlib
import json
import os
import re
import struct
import tempfile
from dataclasses import dataclass
from pathlib import Path

from app.core import config

MP4_BRANDS = frozenset({b"isom", b"iso2", b"iso3", b"iso4", b"iso5", b"iso6", b"mp41", b"mp42", b"mp71", b"avc1", b"av01", b"M4V ", b"M4VH",
                        b"M4VP", b"dash", b"mmp4", b"MSNV", b"f4v "})
SOF = frozenset(range(0xC0, 0xD0)) - {0xC4, 0xC8, 0xCC}
TEXT_EXT = {".json": "application/json", ".log": "text/plain", ".txt": "text/plain"}
INLINE = ("image/", "video/")
MAX_SIDE = 100_000


class Rejected(Exception):
    pass


@dataclass
class Sniffed:
    mime: str
    ext: str
    width: int | None = None
    height: int | None = None


def _dims(width: int, height: int) -> tuple[int | None, int | None]:
    if 0 < width <= MAX_SIDE and 0 < height <= MAX_SIDE:
        return width, height
    return None, None


def _png(data: bytes) -> Sniffed:
    if len(data) < 24 or data[12:16] != b"IHDR":
        raise Rejected("This PNG file is damaged.")
    return Sniffed("image/png", ".png", *_dims(*struct.unpack(">II", data[16:24])))


def _gif(data: bytes) -> Sniffed:
    if len(data) < 10:
        raise Rejected("This GIF file is damaged.")
    return Sniffed("image/gif", ".gif", *_dims(*struct.unpack("<HH", data[6:10])))


def _webp(data: bytes) -> Sniffed:
    chunk = data[12:16]
    width = height = 0
    if chunk == b"VP8 " and len(data) >= 30 and data[23:26] == b"\x9d\x01\x2a":
        width = struct.unpack("<H", data[26:28])[0] & 0x3FFF
        height = struct.unpack("<H", data[28:30])[0] & 0x3FFF
    elif chunk == b"VP8L" and len(data) >= 25 and data[20] == 0x2F:
        bits = int.from_bytes(data[21:25], "little")
        width = (bits & 0x3FFF) + 1
        height = ((bits >> 14) & 0x3FFF) + 1
    elif chunk == b"VP8X" and len(data) >= 30:
        width = int.from_bytes(data[24:27], "little") + 1
        height = int.from_bytes(data[27:30], "little") + 1
    else:
        raise Rejected("This WebP file is damaged.")
    return Sniffed("image/webp", ".webp", *_dims(width, height))


def _exif_orientation(tiff: bytes) -> int:
    if len(tiff) < 8 or tiff[:2] not in (b"II", b"MM"):
        return 1
    e = "<" if tiff[:2] == b"II" else ">"
    if struct.unpack(e + "H", tiff[2:4])[0] != 42:
        return 1
    start = struct.unpack(e + "I", tiff[4:8])[0]
    if start + 2 > len(tiff):
        return 1
    for k in range(struct.unpack(e + "H", tiff[start:start + 2])[0]):
        p = start + 2 + k * 12
        if p + 12 > len(tiff):
            return 1
        tag, kind = struct.unpack(e + "HH", tiff[p:p + 4])
        if tag == 0x0112:
            return struct.unpack(e + "H", tiff[p + 8:p + 10])[0] if kind == 3 else 1
    return 1


def _jpeg(data: bytes) -> Sniffed:
    i, n = 2, len(data)
    orientation = 1
    while i + 4 <= n:
        if data[i] != 0xFF:
            break
        marker = data[i + 1]
        if marker == 0xFF:
            i += 1
            continue
        if marker == 0x01 or 0xD0 <= marker <= 0xD8:
            i += 2
            continue
        if marker in (0xD9, 0xDA):
            break
        size = struct.unpack(">H", data[i + 2:i + 4])[0]
        if size < 2:
            break
        segment = data[i + 4:i + 2 + size]
        if marker == 0xE1 and segment[:6] == b"Exif\x00\x00":
            orientation = _exif_orientation(segment[6:])
        elif marker in SOF and len(segment) >= 5:
            height, width = struct.unpack(">HH", segment[1:5])
            if orientation in (5, 6, 7, 8):
                width, height = height, width
            return Sniffed("image/jpeg", ".jpg", *_dims(width, height))
        i += 2 + size
    return Sniffed("image/jpeg", ".jpg")


def _text(data: bytes, filename: str) -> Sniffed:
    if b"\x00" in data:
        raise Rejected("Only images (PNG, JPEG, WebP, GIF), videos (MP4, WebM) and text logs (TXT, LOG, JSON) can be attached.")
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise Rejected("Only images (PNG, JPEG, WebP, GIF), videos (MP4, WebM) and text logs (TXT, LOG, JSON) can be attached.") from exc
    if re.search(r"[\x01-\x08\x0e-\x1a\x1c-\x1f\x7f]", text[:65536]):
        raise Rejected("Only images (PNG, JPEG, WebP, GIF), videos (MP4, WebM) and text logs (TXT, LOG, JSON) can be attached.")
    ext = Path(filename or "").suffix.lower()
    if ext == ".json":
        try:
            json.loads(text)
        except ValueError:
            ext = ".txt"
    if ext not in TEXT_EXT:
        ext = ".txt"
    return Sniffed(TEXT_EXT[ext], ext)


def sniff(data: bytes, filename: str) -> Sniffed:
    if not data:
        raise Rejected("The file is empty.")
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return _png(data)
    if data.startswith(b"\xff\xd8\xff"):
        return _jpeg(data)
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return _gif(data)
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return _webp(data)
    if data[4:8] == b"ftyp":
        if data[8:12] in MP4_BRANDS:
            return Sniffed("video/mp4", ".mp4")
        if data[8:12] == b"qt  ":
            raise Rejected("QuickTime movies cannot be attached. Export the recording as MP4 and try again.")
        raise Rejected("Only images (PNG, JPEG, WebP, GIF), videos (MP4, WebM) and text logs (TXT, LOG, JSON) can be attached.")
    if data[:4] == b"\x1a\x45\xdf\xa3":
        at = data.find(b"\x42\x82", 4, 64)
        if at >= 0 and b"webm" in data[at:at + 8]:
            return Sniffed("video/webm", ".webm")
        raise Rejected("Only WebM videos can be attached, not other Matroska files.")
    return _text(data, filename)


def safe_name(filename: str, ext: str) -> str:
    base = os.path.basename((filename or "").replace("\\", "/"))
    stem = base.rsplit(".", 1)[0] if "." in base else base
    stem = re.sub(r"[^A-Za-z0-9._-]+", "-", stem).strip("-._")[:80].strip("-._")
    return (stem or "attachment") + ext


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def relative_path(sha: str, ext: str) -> str:
    return f"{sha[:2]}/{sha}{ext}"


def store(data: bytes, rel: str) -> Path:
    root = config.UPLOAD_DIR.resolve()
    dest = (root / rel).resolve()
    if root not in dest.parents:
        raise Rejected("The upload could not be stored.")
    if dest.is_file() and dest.stat().st_size == len(data):
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=dest.parent, prefix=".upload-")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        os.replace(tmp, dest)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
    return dest


def locate(rel: str) -> Path | None:
    root = config.UPLOAD_DIR.resolve()
    path = (root / rel).resolve()
    if root not in path.parents or not path.is_file():
        return None
    return path


def disposition(mime: str) -> str:
    return "inline" if mime.startswith(INLINE) else "attachment"

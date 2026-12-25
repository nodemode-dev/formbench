import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

NAMESPACE = "formbench-review"
WAIT = 60.0
BEGIN = "-----BEGIN SSH SIGNATURE-----"
END = "-----END SSH SIGNATURE-----"
WINDOWS_PLACES = (r"System32\OpenSSH\ssh-keygen.exe", r"Sysnative\OpenSSH\ssh-keygen.exe")
NO_TOOL = ("ssh-keygen was not found on this computer. macOS and most Linux systems have it; on Windows add the optional feature OpenSSH Client "
           "in Settings, then try again.")


class SignError(Exception):
    pass


def tool() -> str:
    found = shutil.which("ssh-keygen")
    if found:
        return found
    if os.name == "nt":
        root = Path(os.environ.get("SYSTEMROOT", r"C:\Windows"))
        for place in WINDOWS_PLACES:
            if (root / place).is_file():
                return str(root / place)
    raise SignError(NO_TOOL)


def clean_env() -> dict[str, str]:
    env = dict(os.environ)
    if getattr(sys, "frozen", False):
        for name in ("LD_LIBRARY_PATH", "DYLD_LIBRARY_PATH"):
            before = env.pop(f"{name}_ORIG", None)
            env.pop(name, None)
            if before:
                env[name] = before
    env["SSH_ASKPASS_REQUIRE"] = "never"
    env["LC_ALL"] = "C"
    return env


def run(args: list[str], stdin: bytes = b"") -> subprocess.CompletedProcess[bytes]:
    alone: dict[str, Any] = {"creationflags": subprocess.DETACHED_PROCESS} if os.name == "nt" else {"start_new_session": True}
    try:
        return subprocess.run([tool(), *args], input=stdin, capture_output=True, timeout=WAIT, check=False, env=clean_env(), **alone)
    except subprocess.TimeoutExpired:
        raise SignError("ssh-keygen did not answer within a minute. If the key is on a security key, touch it when it blinks; if it asks for a "
                        "passphrase, add it to your SSH agent first.") from None
    except OSError as err:
        raise SignError(f"ssh-keygen could not start: {err.strerror or err}") from None


def explain(key: str, stderr: str) -> str:
    text = stderr.lower()
    if "passphrase" in text:
        return (f"The key {key} has a passphrase, and FormBench never asks for one. Add the key to your SSH agent (ssh-add {key}), then try again.")
    if "unprotected private key" in text or "bad permissions" in text:
        return f"Other people on this computer can read {key}, so ssh-keygen refuses it. Make it private to you (chmod 600), then try again."
    if "no private key" in text or "couldn't find" in text:
        return f"The private half of {key} was not found. Add the key to your SSH agent (ssh-add), or choose the private key file."
    if "couldn't load" in text or "invalid format" in text or "error in libcrypto" in text or "not a public key" in text:
        return f"{key} is not there, or it is not an SSH key that ssh-keygen can read. Choose the key again."
    last = [line.strip() for line in stderr.splitlines() if line.strip()]
    return f"ssh-keygen could not sign with {key}{': ' + last[-1][:200] if last else '.'}"


def payload(fields: dict[str, Any]) -> str:
    return json.dumps(fields, ensure_ascii=True, separators=(",", ":"))


def queue_payload(reviewer: str, at: str, after: str = "") -> str:
    return payload({"action": "queue", "reviewer": reviewer, "at": at, **({"after": after} if after else {})})


def review_payload(submission: str, sha256: str, decision: str, reason: str, reviewer: str, at: str) -> str:
    return payload({"submission": submission, "sha256": sha256, "decision": decision, "reason": reason, "reviewer": reviewer, "at": at})


def sign(key: str, text: str) -> str:
    done = run(["-Y", "sign", "-n", NAMESPACE, "-f", key], text.encode("ascii"))
    out = done.stdout.decode("ascii", "replace").replace("\r\n", "\n").strip()
    if done.returncode != 0 or not (out.startswith(BEGIN) and out.endswith(END)):
        raise SignError(explain(key, done.stderr.decode("utf-8", "replace")))
    return out + "\n"


def signed(key: str, text: str) -> dict[str, str]:
    return {"payload": text, "signature": sign(key, text)}


def fingerprint(key: str) -> str:
    done = run(["-l", "-E", "sha256", "-f", key])
    found = next((part for part in done.stdout.decode("utf-8", "replace").split() if part.startswith("SHA256:")), "")
    if done.returncode != 0 or not found:
        raise SignError(explain(key, done.stderr.decode("utf-8", "replace")))
    return found

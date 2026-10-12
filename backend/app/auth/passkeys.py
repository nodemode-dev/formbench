import hashlib
import hmac
import re
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session
from webauthn import generate_authentication_options, generate_registration_options, verify_authentication_response, verify_registration_response
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url, options_to_json_dict, parse_client_data_json
from webauthn.helpers.structs import (
    AttestationConveyancePreference,
    AuthenticatorSelectionCriteria,
    AuthenticatorTransport,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from app.core import config
from app.core.db import now
from app.models.account import AuthChallenge, Passkey

TTL = timedelta(minutes=5)
PER_ACCOUNT = 20
TRANSPORTS = {t.value: t for t in AuthenticatorTransport}


class PasskeyError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def user_handle(handle: str) -> bytes:
    return hmac.new(config.secret_key().encode("utf-8"), f"formranker-webauthn-user:{handle}".encode("utf-8"), hashlib.sha256).digest()


def _store(db: Session, purpose: str, challenge: bytes, account_id: int | None = None, data: dict | None = None) -> None:
    stamp = now()
    db.execute(delete(AuthChallenge).where(AuthChallenge.expires_at < stamp))
    db.add(AuthChallenge(purpose=purpose, challenge=bytes_to_base64url(challenge), account_id=account_id, data=data or {},
                         created_at=stamp, expires_at=stamp + TTL))


def _client_challenge(credential: Any) -> str:
    response = credential.get("response") if isinstance(credential, dict) else None
    raw = response.get("clientDataJSON") if isinstance(response, dict) else None
    if not isinstance(raw, str) or not raw or len(raw) > 8192:
        raise PasskeyError("The passkey response was incomplete. Try again.")
    try:
        return bytes_to_base64url(parse_client_data_json(base64url_to_bytes(raw)).challenge)
    except Exception as exc:
        raise PasskeyError("The passkey response could not be read. Try again.") from exc


def take(db: Session, credential: Any, purpose: str, account_id: int | None = None) -> AuthChallenge:
    challenge = _client_challenge(credential)
    row = db.scalars(select(AuthChallenge).where(AuthChallenge.challenge == challenge, AuthChallenge.purpose == purpose)).one_or_none()
    if row is None:
        raise PasskeyError("This passkey request expired or was already used. Try again.")
    gone = db.execute(delete(AuthChallenge).where(AuthChallenge.id == row.id))
    db.commit()
    if gone.rowcount != 1 or row.expires_at < now():
        raise PasskeyError("This passkey request expired or was already used. Try again.")
    if account_id is not None and row.account_id != account_id:
        raise PasskeyError("This passkey request belongs to another session. Try again.", 403)
    return row


def _descriptor(item: Passkey) -> PublicKeyCredentialDescriptor:
    transports = [TRANSPORTS[t] for t in item.transports or [] if t in TRANSPORTS]
    return PublicKeyCredentialDescriptor(id=base64url_to_bytes(item.credential_id), transports=transports or None)


def registration_options(db: Session, purpose: str, handle: str, display_name: str, account_id: int | None = None,
                         existing: list[Passkey] | None = None, data: dict | None = None) -> dict:
    options = generate_registration_options(
        rp_id=config.WEBAUTHN_RP_ID, rp_name=config.WEBAUTHN_RP_NAME, user_name=handle, user_id=user_handle(handle),
        user_display_name=display_name or handle, timeout=int(TTL.total_seconds() * 1000), attestation=AttestationConveyancePreference.NONE,
        authenticator_selection=AuthenticatorSelectionCriteria(resident_key=ResidentKeyRequirement.REQUIRED,
                                                               user_verification=UserVerificationRequirement.PREFERRED),
        exclude_credentials=[_descriptor(p) for p in existing or []])
    _store(db, purpose, options.challenge, account_id, data)
    return options_to_json_dict(options)


def authentication_options(db: Session) -> dict:
    options = generate_authentication_options(rp_id=config.WEBAUTHN_RP_ID, timeout=int(TTL.total_seconds() * 1000),
                                              user_verification=UserVerificationRequirement.PREFERRED)
    _store(db, "login", options.challenge)
    return options_to_json_dict(options)


def verify_new(credential: Any, challenge: AuthChallenge):
    try:
        return verify_registration_response(credential=credential, expected_challenge=base64url_to_bytes(challenge.challenge),
                                            expected_rp_id=config.WEBAUTHN_RP_ID, expected_origin=config.WEBAUTHN_ORIGINS,
                                            require_user_verification=False)
    except Exception as exc:
        raise PasskeyError("The passkey could not be verified. Try again, or use another device.") from exc


def save(db: Session, account_id: int, verified: Any, credential: dict, name: str) -> Passkey:
    credential_id = bytes_to_base64url(verified.credential_id)
    if db.scalar(select(Passkey.id).where(Passkey.credential_id == credential_id)) is not None:
        raise PasskeyError("This passkey is already registered.", 409)
    if len(db.scalars(select(Passkey.id).where(Passkey.account_id == account_id)).all()) >= PER_ACCOUNT:
        raise PasskeyError(f"An account can hold {PER_ACCOUNT} passkeys. Remove one you no longer use first.", 409)
    response = credential.get("response") if isinstance(credential.get("response"), dict) else {}
    transports = [t for t in response.get("transports") or [] if isinstance(t, str) and t in TRANSPORTS][:8]
    item = Passkey(account_id=account_id, credential_id=credential_id, public_key=bytes_to_base64url(verified.credential_public_key),
                   sign_count=verified.sign_count, transports=transports, aaguid=str(verified.aaguid)[:64], name=name[:80] or "Passkey")
    db.add(item)
    db.flush()
    return item


def verify_login(db: Session, credential: Any, challenge: AuthChallenge) -> Passkey:
    raw = (credential.get("rawId") or credential.get("id")) if isinstance(credential, dict) else None
    if not isinstance(raw, str) or not raw or len(raw) > 1400:
        raise PasskeyError("The passkey response was incomplete. Try again.")
    try:
        credential_id = bytes_to_base64url(base64url_to_bytes(raw))
    except Exception as exc:
        raise PasskeyError("The passkey response could not be read. Try again.") from exc
    item = db.scalars(select(Passkey).where(Passkey.credential_id == credential_id)).one_or_none()
    if item is None:
        raise PasskeyError("This passkey is not registered with FormRanker. Create an account or sign in another way.", 401)
    try:
        verified = verify_authentication_response(credential=credential, expected_challenge=base64url_to_bytes(challenge.challenge),
                                                  expected_rp_id=config.WEBAUTHN_RP_ID, expected_origin=config.WEBAUTHN_ORIGINS,
                                                  credential_public_key=base64url_to_bytes(item.public_key),
                                                  credential_current_sign_count=item.sign_count, require_user_verification=False)
    except Exception as exc:
        raise PasskeyError("The passkey could not be verified. Try again.", 401) from exc
    item.sign_count = verified.new_sign_count
    item.last_used_at = now()
    return item


_BROWSERS = (("Edg/", "Edge"), ("OPR/", "Opera"), ("Firefox/", "Firefox"), ("Chrome/", "Chrome"), ("Safari/", "Safari"))
_SYSTEMS = (("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"), ("Windows", "Windows"), ("Mac OS X", "macOS"),
            ("CrOS", "ChromeOS"), ("Linux", "Linux"))


def default_name(user_agent: str) -> str:
    browser = next((label for key, label in _BROWSERS if key in user_agent), "")
    system = next((label for key, label in _SYSTEMS if key in user_agent), "")
    if browser and system:
        return f"{browser} on {system}"
    return browser or system or "Passkey"


def clean_name(value: Any, user_agent: str) -> str:
    text = re.sub(r"\s+", " ", value).strip()[:80] if isinstance(value, str) else ""
    return text or default_name(user_agent)

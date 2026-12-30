from typing import Any, NoReturn

PER_ACCOUNT = 0


class PasskeyError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def _refuse(*_given: Any, **_named: Any) -> NoReturn:
    raise PasskeyError("FormBench on Android has no passkeys: it signs you in by itself.", 409)


registration_options = authentication_options = take = verify_new = verify_login = save = clean_name = _refuse

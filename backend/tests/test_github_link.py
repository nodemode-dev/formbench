import json

import pytest

from test_submissions import PRODUCT, VERSION, go, owner, refused, session  # noqa: F401

DEVICE = "3584d83530557fdd1f46af8289938c8ef79f9dc5"
PROOF = "eyJpZCI6NTgzMjMxLCJsb2dpbiI6Ik9jdG8tQ2F0IiwiYXQiOjF9.c2lnbmF0dXJlLXNpZ25hdHVyZS1zaWduYXR1cmU"
START = {"user_code": "WDJB-MJHT", "device_code": DEVICE, "page": "https://evil.example/login", "expires_in": 900, "interval": 5}
LINKED = {"status": "linked", "id": 583231, "login": "Octo-Cat", "proof": PROOF}


@pytest.fixture
def site(monkeypatch):
    from app.submissions import site as real

    calls, answers = [], {}

    def call(method, path, content=None, params=None, more=None):
        calls.append((method, path, content, more))
        return answers.get(path, (404, {}, None))

    monkeypatch.setattr(real, "call", call)
    return calls, answers


@pytest.fixture
def linked(owner, site):  # noqa: F811
    calls, answers = site
    answers["/github/finish"] = (200, LINKED, None)
    assert go("github.finish", owner, device_code=DEVICE) == {"status": "linked", "login": "Octo-Cat"}
    calls.clear()
    yield calls, answers
    go("github.unlink", owner)


def test_the_code_opens_github_and_no_other_page(owner, site):  # noqa: F811
    calls, answers = site
    answers["/github/start"] = (200, START, None)
    assert go("github.start", owner) == {**START, "page": "https://github.com/login/device"}
    assert calls == [("POST", "/github/start", b"{}", None)]
    answers["/github/start"] = (200, {**START, "user_code": "<b>x</b>"}, None)
    refused("github.start", owner, 502)
    answers["/github/start"] = (503, {"error": "Linking GitHub is not switched on here yet."}, None)
    refused("github.start", owner, 502, "not switched on")


def test_only_the_name_and_the_number_are_kept_and_unlink_forgets_them(owner, linked):  # noqa: F811
    from app.core import db
    from app.engine import settings
    from app.models.account import Account

    with db.session() as s:
        account = s.get(Account, owner.account_id)
        assert (account.github_id, account.github_login, account.email, account.avatar_url) == (583231, "Octo-Cat", None, None)
        assert settings.get(s, "github_proof") == PROOF and "github_proof" not in settings.snapshot(s, False)
    assert PROOF not in json.dumps(go("account.me", owner)) and "583231" not in json.dumps(go("account.me", owner))
    assert go("github.unlink", owner) == {"status": "none"}
    with db.session() as s:
        account = s.get(Account, owner.account_id)
        assert account.github_id is None and account.github_login is None and settings.get(s, "github_proof") == ""


@pytest.mark.parametrize("answer", [{"status": "waiting", "interval": 7}, {"status": "refused"}, {"status": "expired"}])
def test_nothing_is_linked_before_github_says_so(owner, site, answer):  # noqa: F811
    site[1]["/github/finish"] = (200, answer, None)
    assert go("github.finish", owner, device_code=DEVICE) == answer
    assert go("account.me", owner)["github_login"] is None


@pytest.mark.parametrize("change", [{"id": True}, {"id": -1}, {"login": "a b"}, {"login": None}, {"proof": "x"}, {"status": "yes"}])
def test_an_odd_answer_links_nothing(owner, site, change):  # noqa: F811
    site[1]["/github/finish"] = (200, {**LINKED, **change}, None)
    refused("github.finish", owner, 502, device_code=DEVICE)
    assert go("account.me", owner)["github_login"] is None


def test_an_agent_the_command_line_and_an_unknown_window_cannot_link(owner, site):  # noqa: F811
    from dataclasses import replace

    from app.auth import local

    for cid, more in (("github.start", {}), ("github.finish", {"device_code": DEVICE}), ("github.unlink", {})):
        refused(cid, replace(owner, confirmed=False), 403, **more)
        refused(cid, replace(owner, via="cli"), 403, **more)
        refused(cid, local.agent("Claude Code", confirmed=True), 403, **more)
    assert site[0] == []


def send(who, sid, github):
    return go("submissions.send", who, session=sid, name="Mona", confirm=True, **({"github": github} if github else {}))


@pytest.mark.parametrize("github, goes", [("octo-cat", True), ("@Octo-Cat", True), ("someone", False), (None, False)])
def test_the_proof_goes_beside_the_file_and_only_with_the_linked_name(owner, linked, session, github, goes):  # noqa: F811
    calls, answers = linked
    go("sessions.record", owner, session=session, row="formlit.r001", observed="works")
    go("sessions.finish", owner, session=session)
    answers["/submissions"] = (201, {"status": "pending", "url": ""}, None)
    send(owner, session, github)
    [(_, path, content, more)] = calls
    assert path == "/submissions" and PROOF.encode() not in content
    assert more == ({"x-formbench-github": PROOF} if goes else None)


def test_a_reviewer_sees_what_the_site_checked():
    from app.submissions.github_link import said_by_site

    assert said_by_site({"id": 1, "login": "Octo-Cat"}, "octo-cat")
    for value, github in ((None, "octo-cat"), ({"id": 1, "login": "other"}, "octo-cat"), ({"id": 1, "login": "octo-cat"}, None), ("octo-cat", "octo-cat"), ({"id": 1}, "None")):
        assert not said_by_site(value, github)

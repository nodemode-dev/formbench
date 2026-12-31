import base64
import json
import shutil
import struct
import subprocess
from datetime import timedelta

import pytest

from test_submission_file import png

PRODUCT = "formlit"
VERSION = "9.9.9"
OWNER_ACTS = ("submissions.export", "submissions.send", "reviews.queue", "reviews.decide")


@pytest.fixture
def owner(client):
    from app.auth import local
    from app.engine.commands import Identity

    return Identity(account_id=local.owner_id(), via="window", confirmed=True)


def go(cid, ident, **params):
    from app.engine.commands import dispatch

    return dispatch(cid, params, ident)


def refused(cid, ident, status, words="", **params):
    from app.engine.commands import CommandError

    with pytest.raises(CommandError) as err:
        go(cid, ident, **params)
    assert err.value.status == status and words in str(err.value), str(err.value)


@pytest.fixture
def picture(client, owner):
    from app.core import db
    from app.models.core import Attachment
    from app.reports import uploads

    made = []

    def store(data):
        rel = uploads.relative_path(uploads.digest(data), ".png")
        uploads.store(data, rel)
        with db.session() as s:
            item = Attachment(account_id=owner.account_id, name="shot.png", mime="image/png", size=len(data), sha256=uploads.digest(data), path=rel)
            s.add(item)
            s.flush()
            made.append(item.id)
            return item.id

    yield store
    with db.session() as s:
        for key in made:
            s.delete(s.get(Attachment, key))


@pytest.fixture
def session(owner):
    from app.core import db
    from app.models.testing import RowVerification, TestSession

    made = go("sessions.start", owner, product=PRODUCT, release=VERSION, environment={"os": "Ubuntu 24.04"},
              rows=["formlit.r001", "formlit.r002", "formlit.r003"])["session"]["id"]
    yield made
    with db.session() as s:
        for item in s.query(RowVerification).filter(RowVerification.release == VERSION):
            s.delete(item)
        s.delete(s.get(TestSession, made))


@pytest.fixture
def finished(owner, session):
    go("sessions.record", owner, session=session, row="formlit.r001", observed="works", note="Secret note", guided=True, command_seen=True)
    go("sessions.record", owner, session=session, row="formlit.r002", observed="broken")
    go("sessions.record", owner, session=session, row="formlit.r003", observed="skip")
    go("sessions.finish", owner, session=session)
    return session


@pytest.fixture
def site(monkeypatch):
    from app.submissions import site as real

    calls, answers = [], {}

    def call(method, path, content=None, params=None, more=None):
        calls.append((method, path, content))
        return answers.get(path, (404, None, None))

    monkeypatch.setattr(real, "call", call)
    return calls, answers


def test_a_preview_sends_nothing_and_says_what_goes(owner, finished, site):
    calls, _ = site
    out = go("submissions.preview", owner, session=finished)
    assert out["ready"] and calls == [] and out["system"]["os"] == "Linux"
    assert [r["row"] for r in out["document"]["results"]] == ["formlit.r001", "formlit.r002", "formlit.r003"]
    assert out["document"]["results"][0]["guided"] is True and out["document"]["results"][0]["command_seen"] is True
    less = go("submissions.preview", owner, session=finished, leave_out={"rows": ["formlit.r002"], "notes": ["formlit.r001"]})
    assert "Secret note" not in json.dumps(less["document"]) and [r["row"] for r in less["document"]["results"]] == ["formlit.r001", "formlit.r003"]
    assert go("submissions.preview", owner, session=finished, leave_out={"rows": ["formlit.r001", "formlit.r002"]})["problem"]["code"] == "nothing_tested"


def test_an_open_session_cannot_be_submitted(owner, session):
    refused("submissions.preview", owner, 409, "Finish this session", session=session)


def test_a_picture_goes_unless_it_is_left_out_and_one_with_hidden_details_does_not(owner, session, picture):
    clean, noisy = picture(png()), picture(png()[:33] + struct.pack(">I", 4) + b"tEXt" + b"a\0bc" + b"\0\0\0\0" + png()[33:])
    go("sessions.record", owner, session=session, row="formlit.r001", observed="works", attachments=[clean])
    go("sessions.record", owner, session=session, row="formlit.r002", observed="works", attachments=[noisy])
    go("sessions.finish", owner, session=session)
    out = go("submissions.preview", owner, session=session)
    assert not out["ready"] and out["problem"]["code"] == "picture" and out["rows"][1]["picture"]["trouble"] == "details"
    swapped = go("submissions.preview", owner, session=session, copies={"formlit.r002": clean})
    assert swapped["ready"] and len(swapped["document"]["shots"]) == 2 and swapped["rows"][1]["picture"]["copy"] is True
    left = go("submissions.preview", owner, session=session, leave_out={"pictures": ["formlit.r002"]})
    assert left["ready"] and [r["shot"] for r in left["document"]["results"]] == ["r001.png", None]


def test_sending_needs_the_owners_own_act(owner, finished, site):
    calls, answers = site
    answers["/submissions"] = (201, {"id": "x", "status": "pending", "url": "https://evil.example/x"}, None)
    refused("submissions.send", owner, 422, "Nothing was sent", session=finished, name="Sam", confirm=False)
    assert calls == []
    out = go("submissions.send", owner, session=finished, name="Sam", confirm=True)
    assert out["status"] == "pending" and out["url"] == "https://formai.tools/benchmarks/formlit/" and out["already"] is False
    assert go("submissions.send", owner, session=finished, name="Sam", confirm=True)["already"] is True and len(calls) == 1


@pytest.mark.parametrize(("answer", "status", "words"), [
    ((404, {"detail": "Not Found"}, None), 503, "Save the file"),
    ((429, None, "90"), 429, "in 2 minutes"),
    ((422, {"error": "No such row."}, None), 422, "No such row."),
    ((401, None, None), 403, "refused it"),
    ((500, None, None), 502, "a problem just now"),
    ((200, ["x"], None), 502, "cannot read"),
])
def test_a_site_that_does_not_take_it_is_said_plainly_and_nothing_is_marked_sent(owner, finished, site, answer, status, words):
    site[1]["/submissions"] = answer
    refused("submissions.send", owner, status, words, session=finished, name="Sam", confirm=True)
    assert go("submissions.preview", owner, session=finished)["sent"] is None


def test_everyone_starts_as_a_tester_who_can_send_but_not_review_or_administer(owner, finished, site):
    from app.auth import local
    from app.core import db

    assert go("account.me", owner)["role"] == "tester" == local.role()
    site[1]["/submissions"] = (201, {"status": "pending"}, None)
    assert go("submissions.export", owner, session=finished, name="Sam")["id"]
    assert go("submissions.send", owner, session=finished, name="Sam", confirm=True)["status"] == "pending"
    for cid, params in (("reviews.queue", {}), ("reviews.decide", {"submission": "x", "decision": "verified"}), ("settings.set", {"key": "site.announcement", "value": "x"}),
                        ("accounts.list", {}), ("roles.set", {"handle": "owner", "role": "admin"}), ("parity.export", {}), ("flags.list", {}),
                        ("verification.set", {"row": "formlit.r001", "observed": "works", "release": VERSION})):
        refused(cid, owner, 403, "role", **params)
    with db.session() as s:
        local.owner(s).role = "admin"
    local.ensure_owner()
    assert local.role() == "tester"


def test_only_a_key_the_site_knows_makes_a_reviewer(owner, site, monkeypatch, tmp_path):
    from app.auth import local
    from app.submissions import signing

    key = tmp_path / "id"
    key.write_text("x")
    marks = {"now": "SHA256:one"}
    monkeypatch.setattr(signing, "fingerprint", lambda path: marks["now"])
    monkeypatch.setattr(signing, "sign", lambda path, text: "signature")
    refused("reviews.setup", owner, 422, "Reviewers are", login="somebody", key=str(key))
    refused("reviews.setup", owner, 409, "no file", login="nodemode-ai", key="/no/such/key")
    refused("reviews.setup", owner, 422, "both", login="nodemode-ai", key="")
    site[1]["/review/queue"] = (403, {"error": "That key is not a reviewer's."}, None)
    refused("reviews.setup", owner, 403, "not a reviewer", login="nodemode-ai", key=str(key))
    assert local.role() == "tester" and go("reviews.who", owner)["login"] == ""
    site[1]["/review/queue"] = (200, {"items": []}, None)
    try:
        done = go("reviews.setup", owner, login="nodemode-ai", key=str(key))
        assert done["role"] == "admin" and done["proved"] is True and "review_proof" not in go("settings.get", owner)
        local.ensure_owner()
        assert local.role() == "admin"
        marks["now"] = "SHA256:another"
        local.ensure_owner()
        assert local.role() == "tester" and go("reviews.who", owner)["proved"] is False
    finally:
        assert go("reviews.setup", owner, login="", key="")["role"] == "tester"


@pytest.mark.parametrize("cid", OWNER_ACTS)
def test_sending_and_reviewing_are_the_local_owners(client, owner, reviewing, monkeypatch, cid):
    from app import mcp_stdio
    from app.core import agent_keys, config
    from app.engine.commands import REGISTRY, Identity

    params = {"submissions.export": {"session": 1, "name": "x"}, "submissions.send": {"session": 1, "name": "x", "confirm": True},
              "reviews.decide": {"submission": "x", "decision": "verified"}}.get(cid, {})
    assert cid in agent_keys.OWNER_ONLY and REGISTRY[cid].role == "admin" and REGISTRY[cid].scope == "admin"
    agent, _role, _signed_in = mcp_stdio._identity()
    refused(cid, agent, 403, **params)
    with pytest.raises(Exception) as err:
        mcp_stdio.gate(cid, params, agent)
    assert getattr(err.value, "status", 0) == 403
    refused(cid, Identity(account_id=owner.account_id, via="api", scopes=frozenset({"admin", "read"})), 403, "Only the owner", **params)
    refused(cid, Identity(account_id=owner.account_id, via="mcp"), 403, "Only the FormBench window or the command line", **params)
    monkeypatch.setattr(config, "LOCAL", False)
    refused(cid, owner, 403, "owner's own computer", **params)


def test_only_the_window_says_a_row_was_guided(owner, session):
    from app.engine.commands import Identity

    refused("sessions.record", Identity(account_id=owner.account_id, via="mcp"), 403, "Only the FormBench window", session=session, row="formlit.r001",
            observed="works", command_seen=True)


def test_the_signed_texts_are_exact_and_cannot_stand_in_for_each_other():
    from app.submissions import signing

    queue = signing.queue_payload("nodemode-ai", "2026-12-24T16:00:00+00:00")
    assert queue == '{"action":"queue","reviewer":"nodemode-ai","at":"2026-12-24T16:00:00+00:00"}'
    review = signing.review_payload("id", "0" * 64, "rejected", "caf\u00e9\nx", "gbarnai", "2026-12-24T16:00:00+00:00")
    assert review == ('{"submission":"id","sha256":"' + "0" * 64 + '","decision":"rejected","reason":"caf\\u00e9\\nx","reviewer":"gbarnai",'
                      '"at":"2026-12-24T16:00:00+00:00"}')
    assert review.isascii() and "\n" not in review and "action" not in json.loads(review)


@pytest.mark.skipif(shutil.which("ssh-keygen") is None, reason="ssh-keygen is not installed")
def test_a_signature_is_ssh_keygens_and_a_key_with_a_passphrase_is_explained(tmp_path):
    from app.submissions import signing

    for name, phrase in (("open", ""), ("locked", "throwaway")):
        subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", phrase, "-C", "test", "-f", str(tmp_path / name)], check=True)
    text = signing.queue_payload("nodemode-ai", "2026-12-24T16:00:00+00:00")
    body = signing.signed(str(tmp_path / "open"), text)
    assert body["payload"] == text
    raw = base64.b64decode("".join(body["signature"].splitlines()[1:-1]))
    assert raw.startswith(b"SSHSIG") and b"formbench-review" in raw
    (tmp_path / "allowed").write_text("nodemode-ai " + " ".join((tmp_path / "open.pub").read_text().split()[:2]) + "\n")
    (tmp_path / "sig").write_text(body["signature"])
    done = subprocess.run(["ssh-keygen", "-Y", "verify", "-f", str(tmp_path / "allowed"), "-I", "nodemode-ai", "-n", signing.NAMESPACE, "-s",
                           str(tmp_path / "sig")], input=text.encode(), capture_output=True, check=False)
    assert done.returncode == 0, done.stderr
    with pytest.raises(signing.SignError) as err:
        signing.sign(str(tmp_path / "locked"), text)
    assert "passphrase" in str(err.value) and "ssh-add" in str(err.value)


def second_tester(result_of, observed):
    from app.core import db
    from app.models.account import Account
    from app.models.testing import Result, TestSession

    with db.session() as s:
        who = s.query(Account).filter(Account.handle == "second").one_or_none() or Account(handle="second", display_name="Second", role="tester")
        s.add(who)
        s.flush()
        run = TestSession(account_id=who.id, product_id=PRODUCT, release=VERSION, status="finished", scope=[result_of])
        s.add(run)
        s.flush()
        s.add(Result(session_id=run.id, row_id=result_of, product_id=PRODUCT, release=VERSION, account_id=who.id, observed=observed))
        return run.id


def test_two_testers_who_agree_are_information_and_only_a_review_verifies(owner, reviewing, session, site):
    from app.core import db
    from app.engine import cmd_submissions
    from app.models.submission import SentSubmission
    from app.models.testing import TestSession

    other = second_tester("formlit.r001", "works")
    try:
        found = go("sessions.record", owner, session=session, row="formlit.r001", observed="works")["verification"]
        assert found["testers"] == 2 and found["verified"] is False and found["verified_at"] is None and found["via"] == "consensus"
        done = go("sessions.finish", owner, session=session)
        assert done["agreed_rows"] == ["formlit.r001"] and done["verified_rows"] == []
        assert go("account.get", owner, handle="second")["stats"]["verified_results"] == 0
        community = go("verification.status", owner, product=PRODUCT, release=VERSION)["community"]
        assert community["agreed_rows"] == 1 and community["verified_rows"] == 0

        settled = go("verification.set", owner, row="formlit.r002", observed="works", release=VERSION)
        assert settled["via"] == "maintainer" and settled["verified"] is False

        site[1]["/submissions"] = (201, {"status": "pending"}, None)
        sent = go("submissions.send", owner, session=session, name="Sam", confirm=True)
        view = {"id": sent["id"], "product": PRODUCT, "version": VERSION, "status": "verified", "results": [{"row": "formlit.r001", "observed": "works"}],
                "review": {"by": "nodemode-ai", "at": "2026-12-25T01:00:00-05:00", "reason": "for the reviewers only"}}
        site[1]["/submissions"] = (200, {"items": [view, {**view, "review": {"by": "somebody"}, "id": "00000000-0000-4000-8000-000000000009"}]}, None)
        shown = go("submissions.list", owner, product=PRODUCT)["items"]
        assert [item["review"] for item in shown] == [{"by": "nodemode-ai", "at": "2026-12-25T01:00:00-05:00"}, None]
        mark = go("results.for_row", owner, row="formlit.r001", release=VERSION)["verification"]
        assert mark["verified"] is True and mark["via"] == "review"
        assert go("submissions.preview", owner, session=session)["sent"]["status"] == "verified"
        refused("verification.set", owner, 409, "take the review back", row="formlit.r001", observed="broken", release=VERSION)

        with db.session() as s:
            s.get(SentSubmission, session).sent_at -= cmd_submissions.SETTLED + timedelta(seconds=1)
        site[1]["/submissions"] = (200, {"items": []}, None)
        go("submissions.list", owner, product=PRODUCT)
        mark = go("results.for_row", owner, row="formlit.r001", release=VERSION)["verification"]
        assert mark["verified"] is False and mark["testers"] == 2
        assert go("submissions.preview", owner, session=session)["sent"]["status"] == "gone"
    finally:
        with db.session() as s:
            s.delete(s.get(TestSession, other))


def test_every_part_of_the_public_list_and_of_the_queue_is_read(owner, monkeypatch):
    from app.submissions import signing
    from app.submissions import site as real

    ids = [f"00000000-0000-4000-8000-00000000000{n}" for n in range(3)]
    signed, asked = [], []

    def call(method, path, content=None, params=None, more=None):
        if path == "/review/queue":
            after = json.loads(json.loads(content)["payload"]).get("after")
        else:
            after = (params or {}).get("after")
            asked.append(after)
        at = ids.index(after) + 1 if after else 0
        view = {"id": ids[at], "product": PRODUCT, "version": VERSION, "status": "pending", "submission": None,
                "results": [{"row": "formlit.r001", "observed": "works", "note": "Not for the public yet"}]}
        return 200, {"items": [view], "waiting": 3, **({"next": ids[at]} if at < 2 else {})}, None

    monkeypatch.setattr(real, "call", call)
    monkeypatch.setattr(signing, "fingerprint", lambda key: "SHA256:test")
    monkeypatch.setattr(signing, "sign", lambda key, text: signed.append(text) or "signature")
    listed = go("submissions.list", owner, product=PRODUCT)["items"]
    assert [item["id"] for item in listed] == ids and asked == [None, ids[0], ids[1]]
    assert all(item["results"][0]["note"] == "" and item["review"] is None for item in listed)
    go("reviews.setup", owner, login="nodemode-ai", key=__file__)
    signed.clear()
    try:
        first = go("reviews.queue", owner)
        assert first["waiting"] == 3 and first["next"] == ids[0]
        last = go("reviews.queue", owner, after=go("reviews.queue", owner, after=first["next"])["next"])
        assert [item["id"] for item in last["items"]] == [ids[2]] and last["next"] is None
        times = [json.loads(text)["at"] for text in signed]
        assert len(set(times)) == 3 and all("." in at for at in times)
    finally:
        go("reviews.setup", owner, login="", key="")


def test_a_review_signs_what_the_reviewer_was_shown(owner, reviewing, finished, site, monkeypatch):
    from app.submissions import draft, signing, submission_file

    signed = []
    monkeypatch.setattr(signing, "fingerprint", lambda key: "SHA256:test")
    monkeypatch.setattr(signing, "sign", lambda key, text: signed.append(text) or "signature")
    monkeypatch.setattr(draft, "VERSION", "0.14.0")
    refused("reviews.queue", owner, 409, "Choose who reviews")
    refused("settings.set", owner, 422, "Preferences, Account", key="review_login", value="nodemode-ai")
    site[1]["/review/queue"] = (200, {"items": []}, None)
    go("reviews.setup", owner, login="nodemode-ai", key=__file__)
    signed.clear()
    try:
        go("submissions.export", owner, session=finished, name="Sam")
        site[1]["/submissions"] = (201, {"status": "pending"}, None)
        go("submissions.send", owner, session=finished, name="Sam", confirm=True)
        doc = submission_file.read(site[0][-1][2])
        sha = submission_file.digest(doc)
        refused("reviews.decide", owner, 409, "Open the review queue first", submission=doc["id"], decision="verified")
        site[1]["/review/queue"] = (200, {"items": [{"id": doc["id"], "sha256": sha, "submission": doc}]}, None)
        item = go("reviews.queue", owner)["items"][0]
        assert item["sha256"] == sha and item["problem"] == "" and item["results"][0]["note"] == "Secret note"
        graded = {r["id"]: r["grades"][PRODUCT]["grade"] for r in go("comparisons.get", owner, product=PRODUCT)["rows"]}
        assert [(r["row"], r["official"], r["differs"]) for r in item["results"]] == [
            ("formlit.r001", graded["formlit.r001"], False), ("formlit.r002", graded["formlit.r002"], True), ("formlit.r003", graded["formlit.r003"], False)]
        refused("reviews.decide", owner, 422, "Say why", submission=doc["id"], decision="rejected")
        site[1]["/review"] = (200, {"status": "verified"}, None)
        go("reviews.decide", owner, submission=doc["id"], decision="verified")
        said = json.loads(signed[-1])
        assert (said["submission"], said["sha256"], said["decision"], said["reviewer"]) == (doc["id"], sha, "verified", "nodemode-ai")

        changed = {**doc, "product": "formvis"}
        site[1]["/review/queue"] = (200, {"items": [{"id": doc["id"], "sha256": sha, "submission": changed}]}, None)
        assert "does not pass" in go("reviews.queue", owner)["items"][0]["problem"]
        refused("reviews.decide", owner, 409, "does not pass", submission=doc["id"], decision="verified")
    finally:
        go("reviews.setup", owner, login="", key="")

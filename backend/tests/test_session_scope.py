import json

import pytest

from conftest import REPO
from test_submissions import PRODUCT, go, refused

VERSION = "9.8.7"


@pytest.fixture
def owner(client):
    from app.auth import local
    from app.engine.commands import Identity

    return Identity(account_id=local.owner_id(), via="window")


@pytest.fixture
def clean(client):
    from app.core import db
    from app.models.testing import RowVerification, TestSession

    yield
    with db.session() as s:
        for table in (RowVerification, TestSession):
            for item in s.query(table).filter(table.release == VERSION):
                s.delete(item)


@pytest.fixture(scope="module")
def shipped():
    path = sorted((REPO / "data" / "release").glob("formai-parity-*.json"))[-1]
    return json.loads(path.read_text(encoding="utf-8"))["comparisons"]


def in_force(row):
    return not row.get("retired_in") and (row["section"] == "beyond" or (row["section"] == "parity" and row.get("scored") is not False))


def ids(rows):
    return [r["id"] for r in rows]


def start(owner, **params):
    return go("sessions.start", owner, product=PRODUCT, release=VERSION, **params)


def test_the_rule_for_a_row_in_force():
    from app.parity.release import in_force as rule

    row = {"section": "parity", "scored": True, "retired_in": None}
    assert rule(row) and rule({"section": "beyond", "scored": False}) and rule({"section": "parity"})
    assert not rule({**row, "scored": False}) and not rule({"section": "reference", "scored": True})
    assert not rule({**row, "retired_in": "2026.12.24"}) and not rule({"section": "beyond", "retired_in": "2026.12.24"})


def test_every_app_offers_exactly_the_rows_in_force(client, shipped):
    from app.core import db
    from app.models.parity import Product
    from app.testing import scope, scores

    total = 0
    with db.session() as s:
        for comparison in shipped:
            pid = comparison["product"]
            found, info = scope.resolve(s.get(Product, pid), scores.comparison_of(s, pid), scope.rows_of(s, pid))
            assert found == ids(r for r in comparison["rows"] if in_force(r)), pid
            assert info == {"kind": "all"}
            total += len(found)
    loose = sum(1 for c in shipped for r in c["rows"] if r.get("scored", True))
    assert total == sum(1 for c in shipped for r in c["rows"] if in_force(r)) and total != loose


def test_a_scope_by_grade_or_category_holds_those_rows_and_says_so(owner, clean, shipped):
    comparison = next(c for c in shipped if c["product"] == PRODUCT)
    force = [r for r in comparison["rows"] if in_force(r)]
    every = start(owner)
    assert ids(every["rows"]) == ids(force) and every["session"]["scope"] == {"kind": "all", "rows": len(force), "of": len(force)}
    want = [r for r in force if r["grades"][PRODUCT]["grade"] in ("none", "partial")]
    some = start(owner, grades=["missing", "partial"])
    assert ids(some["rows"]) == ids(want)
    assert some["session"]["scope"] == {"kind": "grades", "grades": ["partial", "none"], "rows": len(want), "of": len(force)}
    category = force[0]["category"]
    one = start(owner, categories=[category])
    assert ids(one["rows"]) == ids(r for r in force if r["category"] == category)
    assert one["session"]["scope"]["categories"] == [category]
    refused("sessions.start", owner, 422, "full, partial and none", product=PRODUCT, release=VERSION, grades=["great"])
    refused("sessions.start", owner, 422, "no category", product=PRODUCT, release=VERSION, categories=["nope"])
    retired = next(c for c in shipped if any(r.get("retired_in") for r in c["rows"]))
    gone = next(r["id"] for r in retired["rows"] if r.get("retired_in"))
    refused("sessions.start", owner, 422, "retired", product=retired["product"], release=VERSION, rows=[gone])


def test_another_scope_or_an_agent_opens_a_session_beside_the_open_one(owner, clean):
    every = start(owner)
    missing = start(owner, grades=["none"])
    agent = start(owner, mode="agent")
    assert len({s["session"]["id"] for s in (every, missing, agent)}) == 3
    assert [s["resumed"] for s in (every, missing, agent)] == [False] * 3
    for again, first in ((start(owner), every), (start(owner, grades=["none"]), missing), (start(owner, mode="agent"), agent)):
        assert again["resumed"] is True and again["session"]["id"] == first["session"]["id"]


def test_a_row_outside_the_scope_is_taken_in_and_never_refused(owner, clean):
    missing = start(owner, grades=["none"])
    held = set(ids(missing["rows"]))
    other = next(r["id"] for r in start(owner)["rows"] if r["id"] not in held)
    sid = missing["session"]["id"]
    out = go("sessions.record", owner, session=sid, row=other, observed="works")
    assert out["session"]["rows_total"] == len(held) + 1 and out["session"]["scope"]["kind"] == "chosen"
    wide = start(owner, grades=["full"], into=sid)
    assert wide["session"]["id"] == sid and next(r for r in wide["rows"] if r["id"] == other)["result"]["observed"] == "works"
    assert start(owner, into=sid)["session"]["scope"]["kind"] == "all"
    refused("sessions.record", owner, 422, "another app", session=sid, row="formvis.r001", observed="works")


def test_an_open_session_from_before_loses_retired_rows_and_gains_beyond(owner, clean, shipped):
    from app.core import db
    from app.models.testing import TestSession
    from app.testing import scope

    comparison = next(c for c in shipped if any(r.get("retired_in") for r in c["rows"]) and any(r["section"] == "beyond" and r.get("scored") is False for r in c["rows"]))
    old = ids(r for r in comparison["rows"] if r.get("scored", True))
    with db.session() as s:
        item = TestSession(account_id=owner.account_id, product_id=comparison["product"], release=VERSION, status="open", scope=old, rows_total=len(old))
        s.add(item)
        s.flush()
        sid = item.id
    with db.session() as s:
        assert scope.renew_open(s) >= 1
    with db.session() as s:
        assert scope.renew_open(s) == 0
    got = go("sessions.get", owner, session=sid)
    assert ids(got["rows"]) == ids(r for r in comparison["rows"] if in_force(r)) and got["session"]["scope"]["kind"] == "all"


def test_an_old_finished_session_never_claims_everything_and_counts_what_it_sends(owner, clean, shipped):
    from app.core import db
    from app.core.db import now
    from app.models.testing import Result, TestSession

    comparison = next(c for c in shipped if any(r["section"] == "reference" and not r.get("retired_in") for r in c["rows"]) and any(r["section"] == "beyond" for r in c["rows"]))
    force = [r for r in comparison["rows"] if in_force(r)]
    parity = [r for r in force if r["section"] == "parity"]
    reference = next(r for r in comparison["rows"] if r["section"] == "reference" and not r.get("retired_in"))
    held = ids([*parity, reference])
    with db.session() as s:
        item = TestSession(account_id=owner.account_id, product_id=comparison["product"], release=VERSION, status="finished", scope=held, rows_total=len(held),
                           environment={"os": "Linux"}, finished_at=now())
        s.add(item)
        s.flush()
        sid = item.id
        for row in held:
            s.add(Result(session_id=sid, account_id=owner.account_id, row_id=row, product_id=comparison["product"], release=VERSION, observed="works"))
    preview = go("submissions.preview", owner, session=sid)
    assert preview["scope"] == {"kind": "chosen", "rows": len(held), "of": len(force) + 1}
    assert len(preview["document"]["results"]) == preview["document"]["scope"]["rows"] == len(held)


def test_a_suggestion_is_kept_before_an_outcome_and_on_every_outcome(owner, clean):
    first, second, third, fourth = ids(start(owner)["rows"])[:4]
    sid = start(owner)["session"]["id"]
    idea = {"kind": "setting", "text": "A field for the grid size."}
    out = go("sessions.jot", owner, session=sid, row=first, suggestion=idea)
    assert out == {"row": first, "note": "", "suggestion": idea, "observed": None}
    assert go("sessions.get", owner, session=sid)["rows"][0]["draft"] == {"suggestion": idea}
    got = go("sessions.record", owner, session=sid, row=first, observed="works", note="Seen")["result"]
    assert got["suggestion"] == idea and go("sessions.get", owner, session=sid)["rows"][0]["draft"] is None
    assert go("sessions.record", owner, session=sid, row=first, observed="broken")["result"]["suggestion"] == idea
    assert go("sessions.jot", owner, session=sid, row=first, note="")["note"] == ""
    wrong = {"kind": "grade", "text": "It is there since 0.60."}
    go("sessions.record", owner, session=sid, row=second, observed="skip", suggestion=wrong)
    go("sessions.record", owner, session=sid, row=third, observed="missing", suggestion=idea)
    assert go("sessions.record", owner, session=sid, row=third, observed="missing", suggestion={"kind": "improve", "text": " "})["result"]["suggestion"] is None
    go("sessions.jot", owner, session=sid, row=fourth, note="Could not open it", suggestion={"text": "Say where it is"})
    for bad in ({"kind": "praise", "text": "x"}, {"text": "x" * 1001}, {"text": 5}, {"txt": "x"}):
        refused("sessions.record", owner, 422, session=sid, row=third, observed="works", suggestion=bad)
    done = go("sessions.finish", owner, session=sid)
    assert done["kept_as_skip"] == 1
    assert [(s["row"], s["kind"], s["observed"]) for s in done["suggestions"]] == [(first, "setting", "broken"), (second, "grade", "skip"), (fourth, "improve", "skip")]
    preview = go("submissions.preview", owner, session=sid)
    assert preview["ready"] and preview["scope"]["kind"] == "all" and preview["document"]["scope"] == preview["scope"]
    assert {r["row"]: r.get("suggestion") for r in preview["document"]["results"]} == {
        first: idea, second: wrong, third: None, fourth: {"kind": "improve", "text": "Say where it is"}}
    less = go("submissions.preview", owner, session=sid, leave_out={"suggestions": [first]})
    assert "suggestion" not in less["document"]["results"][0] and "suggestion" in less["document"]["results"][1]


def test_notes_saved_at_the_same_moment_are_all_kept(owner, clean):
    from concurrent.futures import ThreadPoolExecutor

    begun = start(owner)
    sid, rows = begun["session"]["id"], ids(begun["rows"])[:12]
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(lambda row: go("sessions.jot", owner, session=sid, row=row, note=f"about {row}"), rows))
        list(pool.map(lambda row: go("sessions.record", owner, session=sid, row=row, observed="works"), rows[:6]))
    got = {r["id"]: r for r in go("sessions.get", owner, session=sid)["rows"]}
    assert {row: (got[row]["result"] or got[row]["draft"])["note"] for row in rows} == {row: f"about {row}" for row in rows}


def test_the_leaderboards_list_only_rows_in_force(owner, clean, shipped):
    known = {r["id"]: r for c in shipped for r in c["rows"]}
    listed = go("leaderboards.rows", owner, kind="gaps", limit=50)
    assert listed and all(in_force(known[item["row"]]) for item in listed)


def test_a_public_list_shows_a_suggestion_only_once_verified(client):
    from app.engine.cmd_submissions import public_dto

    item = {"id": "3f0b7a52-6f0e-4c1e-9a5d-2d7c1b9e4a10", "product": PRODUCT, "status": "pending", "scope": {"kind": "grades", "grades": ["none"], "rows": 3, "of": 9},
            "results": [{"row": f"{PRODUCT}.r001", "observed": "works", "note": "n", "suggestion": {"kind": "improve", "text": "Bigger"}}]}
    assert public_dto(item)["results"][0]["suggestion"] is None and public_dto(item)["scope"]["grades"] == ["none"]
    assert public_dto({**item, "status": "verified"})["results"][0]["suggestion"] == {"kind": "improve", "text": "Bigger"}
    assert public_dto({**item, "scope": {"kind": "odd"}})["scope"] is None

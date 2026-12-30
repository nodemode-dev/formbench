import json

import pytest
from sqlalchemy import delete

from conftest import REPO

FILES = sorted((REPO / "data" / "parity").glob("*.json"))


def as_owner(command, **params):
    from app.engine.commands import Identity, dispatch

    return dispatch(command, params, Identity(operator=True))


def cell(grade):
    return {"grade": grade, "evidence": "test"}


def row(product, n, grades, scored=True):
    return {"id": f"{product}.r{n:03d}", "position": n, "cat": 0, "feature": f"feature {n}", "baseline_note": "", "sources": [],
            "confidence": "", "scored": scored, "beyond": False, "dist": False, "added_in": None,
            "grades": {lane: cell(g) for lane, g in grades.items()}, "extra": {}}


def make_product(db, product, name, lanes, rows):
    from app.models.parity import Comparison, Product, Row

    db.add(Product(id=product, name=name, ranker_group="active", sort=9000, status="available"))
    db.flush()
    comp =Comparison(product_id=product, title=name, lanes=lanes, categories=[{"name": "All", "short": "All"}], baseline_name="Baseline")
    db.add(comp)
    db.flush()
    for r in rows:
        db.add(Row(comparison_id=comp.id, product_id=product, **r))


@pytest.fixture
def two_comparisons(client):
    from app.core.db import new_session
    from app.models.parity import Comparison, Product, Row

    db = new_session()
    lanes_one = [{"key": "m", "kind": "form", "name": "Zed One"}, {"key": "a", "kind": "rival", "name": "Rival A"}, {"key": "b", "kind": "rival", "name": "Rival B"}]
    make_product(db, "zzone", "Zed One", lanes_one, [
        row("zzone", 1, {"m": "full", "a": "full", "b": "none"}),
        row("zzone", 2, {"m": "full", "a": "partial", "b": "partial"}),
        row("zzone", 3, {"m": "partial", "a": "partial", "b": "full"}),
        row("zzone", 4, {"m": "none", "a": "full", "b": "none"}),
        row("zzone", 5, {"m": "full", "a": "full", "b": "full"}, scored=False),
    ])
    lanes_two = [{"key": "m", "kind": "form", "name": "Zed Two"}, {"key": "r", "kind": "rival", "name": "Rival R"}]
    make_product(db, "zztwo", "Zed Two", lanes_two, [
        row("zztwo", 1, {"m": "full", "r": "full"}),
        row("zztwo", 2, {"m": "full", "r": "partial"}),
    ])
    db.commit()
    db.close()
    yield
    db = new_session()
    db.execute(delete(Row).where(Row.product_id.in_(["zzone", "zztwo"])))
    db.execute(delete(Comparison).where(Comparison.product_id.in_(["zzone", "zztwo"])))
    db.execute(delete(Product).where(Product.id.in_(["zzone", "zztwo"])))
    db.commit()
    db.close()


def test_lane_score_counts_scored_rows_only():
    from app.parity.importer import lane_score

    rows = [
        {"scored": True, "grades": {"m": cell("full")}},
        {"scored": True, "grades": {"m": cell("full")}},
        {"scored": True, "grades": {"m": cell("partial")}},
        {"scored": True, "grades": {"m": cell("none")}},
        {"scored": False, "grades": {"m": cell("full")}},
        {"scored": True, "grades": {}},
    ]
    assert lane_score(rows, "m") == {"pts": 2.5, "n": 4, "full": 2, "partial": 1, "none": 1, "pct": 62.5}
    assert lane_score([], "m") == {"pts": 0.0, "n": 0, "full": 0, "partial": 0, "none": 0, "pct": 0.0}


def test_an_unrecorded_cell_counts_as_none():
    from app.parity.importer import lane_score

    rows = [{"scored": True, "grades": {"m": cell("full")}}, {"scored": True, "grades": {"m": cell("unknown")}}]
    assert lane_score(rows, "m")["pct"] == 50.0
    assert lane_score(rows, "m")["none"] == 1


def test_a_comparisons_scores_and_strongest_rival_match_hand_computed_values(two_comparisons):
    one = as_owner("products.get", product="zzone")
    assert one["official"] == {"pts": 2.5, "n": 4, "full": 2, "partial": 1, "none": 1, "pct": 62.5}
    assert one["best_rival"] == {"name": "Rival A", "pct": 75.0, "pts": 3.0, "n": 4}
    scores = as_owner("comparisons.get", product="zzone")["scores"]
    assert scores["a"]["parity"]["pct"] == 75.0
    assert scores["b"]["parity"] == {"pts": 1.5, "n": 4, "full": 1, "partial": 1, "none": 2, "untested": 0, "pct": 37.5, "pct_read": 37.5,
                                     "starred": 0, "total": 4, "coverage": 100.0}
    two = as_owner("products.get", product="zztwo")
    assert two["official"]["pct"] == 100.0
    assert two["best_rival"] == {"name": "Rival R", "pct": 75.0, "pts": 1.5, "n": 2}


def test_the_overview_adds_both_comparisons_and_places_them_ahead_and_behind(client):
    before = as_owner("overview.get")
    from app.core.db import new_session
    from app.models.parity import Comparison, Product, Row

    db = new_session()
    try:
        lanes_one = [{"key": "m", "kind": "form", "name": "Zed One"}, {"key": "a", "kind": "rival", "name": "Rival A"}]
        make_product(db, "zzone", "Zed One", lanes_one, [
            row("zzone", 1, {"m": "full", "a": "full"}),
            row("zzone", 2, {"m": "none", "a": "partial"}),
        ])
        make_product(db, "zztwo", "Zed Two", [{"key": "m", "kind": "form", "name": "Zed Two"}, {"key": "r", "kind": "rival", "name": "Rival R"}], [
            row("zztwo", 1, {"m": "full", "r": "partial"}),
            row("zztwo", 2, {"m": "full", "r": "none"}),
        ])
        db.commit()
        after = as_owner("overview.get")
        assert after["built"] == before["built"] + 2
        assert after["rows"] == before["rows"] + 4
        assert after["pts"] == before["pts"] + 3.0
        assert "zztwo" in after["ahead"]
        assert "zzone" not in after["ahead"]
        assert {"product": "zzone", "rival": "Rival A"} in after["behind"]
    finally:
        db.execute(delete(Row).where(Row.product_id.in_(["zzone", "zztwo"])))
        db.execute(delete(Comparison).where(Comparison.product_id.in_(["zzone", "zztwo"])))
        db.execute(delete(Product).where(Product.id.in_(["zzone", "zztwo"])))
        db.commit()
        db.close()


def independent(comp, lane):
    pts = n = 0
    for r in comp["rows"]:
        if r["section"] != "parity" or r.get("retired_in") or not r["scored"] or lane not in r["grades"]:
            continue
        if r["grades"][lane]["grade"] not in ("full", "partial", "none"):
            continue
        n += 1
        pts += {"full": 1.0, "partial": 0.5}.get(r["grades"][lane]["grade"], 0.0) * (0.5 if r["grades"][lane].get("starred") else 1.0)
    return round(pts / n * 100, 1) if n else None


def ranked(comp, lane):
    rows = [r for r in comp["rows"] if r["section"] == "parity" and r["scored"] and not r.get("retired_in")]
    graded = sum((r["grades"].get(lane) or {}).get("grade") in ("full", "partial", "none") for r in rows)
    return bool(graded) and round(graded / len(rows) * 100, 1) >= 90


RELEASE = json.loads(next((REPO / "data" / "release").glob("formai-parity-*.json")).read_text(encoding="utf-8"))


@pytest.mark.parametrize("comp", RELEASE["comparisons"], ids=lambda c: c["product"])
def test_shipped_scores_equal_a_recount_of_the_data_file(client, comp):
    served = as_owner("comparisons.get", product=comp["product"])
    for lane in comp["lanes"]:
        assert served["scores"][lane]["parity"]["pct"] == independent(comp, lane) == comp["scores"][lane]["parity"]["pct"], lane
    known = {p["id"]: p["name"] for p in RELEASE["products"]}
    assert {k: served["lane_names"][k] for k in comp.get("also_replaces") or []} == {k: known[k] for k in comp.get("also_replaces") or []}
    rivals = [lane for lane in comp["rivals"] if ranked(comp, lane) and ranked(comp, comp["product"])]
    got = as_owner("products.get", product=comp["product"])["best_rival"]
    if not rivals:
        assert got is None
        return
    best = max(independent(comp, lane) for lane in rivals)
    assert got["pct"] == best
    assert got["name"] in [served["lane_names"][lane] for lane in rivals if independent(comp, lane) == best]


@pytest.mark.parametrize("comp", RELEASE["comparisons"], ids=lambda c: c["product"])
def test_the_replaced_product_is_a_lane_in_full_only_where_the_rule_says_so(client, comp):
    lane = as_owner("comparisons.get", product=comp["product"])["baseline_lane"]
    base = comp["baseline"]
    if base is None:
        assert lane is None
        return
    assert lane["product"] == base
    assert lane["derived"] is (base not in comp["lanes"])
    if lane["derived"]:
        rows = [r for r in comp["rows"] if r["section"] == "parity" and r["scored"] and not r.get("retired_in")]
        assert (lane["parity"]["pct"], lane["parity"]["n"], lane["beyond"]["rows"]) == (100.0, len(rows), 0)
    else:
        assert lane["parity"]["pct"] == independent(comp, base)


def graded(section, **grades):
    return {"section": section, "scored": True, "grades": {lane: {"grade": g.rstrip("*"), "starred": g.endswith("*")} for lane, g in grades.items()}}


def test_a_grade_with_an_asterisk_counts_half_and_the_score_says_what_it_would_be():
    from app.parity.release import lane_score, stars

    rows = [graded("parity", m="full"), graded("parity", m="full*"), graded("parity", m="partial*"), graded("parity", m="none*")]
    assert lane_score(rows, "m") == {"pts": 1.75, "n": 4, "full": 2, "partial": 1, "none": 1, "untested": 0, "pct": 43.8, "pct_read": 62.5,
                                     "starred": 3, "total": 4, "coverage": 100.0}
    assert stars(rows, "m") == {"full": 1, "partial": 1, "none": 1}


def test_a_lane_graded_on_too_few_rows_has_no_rank_and_no_one_is_measured_against_it():
    from app.parity.release import best_ranked, scores

    rows = [graded("parity", m="partial", a="full", b="partial" if n else "none") for n in range(5)]
    rows += [graded("parity", m="partial", b="partial") for _ in range(5)]
    got = scores("m", ["m", "a", "b"], ["a", "b"], rows)
    assert (got["a"]["parity"]["pct"], got["a"]["parity"]["coverage"]) == (100.0, 50.0)
    assert (got["a"]["rank"], got["a"]["of"], got["a"]["unranked"]) == (None, 2, "coverage")
    assert [(got[k]["rank"], got[k]["unranked"]) for k in "mb"] == [(1, None), (2, None)]
    assert best_ranked("m", ["a", "b"], got) == "b"
    assert best_ranked("a", ["m", "b"], got) is None


def test_beyond_has_a_grade_and_a_rank_of_its_own():
    from app.parity.release import scores

    rows = [graded("parity", m="full", a="full"), graded("beyond", m="full*", a="full"), graded("beyond", m="none", a="partial")]
    got = scores("m", ["m", "a"], ["a"], rows)
    assert got["m"]["parity"]["pct"] == got["a"]["parity"]["pct"] == 100.0
    assert (got["m"]["beyond"]["pct"], got["m"]["beyond"]["rows"], got["m"]["beyond"]["rank"]) == (25.0, 1, 2)
    assert (got["a"]["beyond"]["pct"], got["a"]["beyond"]["rows"], got["a"]["beyond"]["rank"]) == (75.0, 2, 1)
    alone = scores("m", ["m"], [], rows[:1])["m"]["beyond"]
    assert (alone["pct"], alone["rank"], alone["unranked"]) == (None, None, "no rows")


@pytest.mark.parametrize("grade, count, measure, starred", [("full", 1, False, True), ("full", 3, False, False), ("partial", None, False, True),
                                                            ("full", 1, True, False), ("untested", 1, False, None)])
def test_an_edited_grade_has_an_asterisk_until_three_sources_are_known(grade, count, measure, starred):
    from app.parity.release import marks

    cell = {"grade": grade, "evidence": "seen", "support": "run"} | ({} if count is None else {"source_count": count})
    out = marks(cell, measure)
    assert "support" not in out
    assert out.get("starred") is starred


def test_an_older_release_is_checked_only_on_what_it_says():
    from app.parity.release import mismatches, scores

    got = scores("m", ["m", "a"], ["a"], [graded("parity", m="full"), graded("parity", m="partial", a="full")])
    old = {"parity": {"pts": 1.5, "n": 2, "pct": 75.0}, "reference": {"pts": 0.0}, "beyond": {"rows": 0}, "rank": 2, "of": 2}
    assert mismatches(old, got["m"]) == []
    assert mismatches({**old, "unranked": None}, got["m"]) == ["rank", "of"]
    assert mismatches({**old, "parity": {"pts": 1.0}}, got["m"]) == ["parity"]


@pytest.mark.parametrize("graded, current, expected", [
    ("0.62.0", "0.64.1", True), ("0.23.0", "v0.23.0", False), ("2.0", "2.1.0", True), ("1.10.0", "1.9.3", False),
    ("web app, no version number published", "1.0.0", None), ("16.1", None, None)])
def test_a_grade_is_behind_only_when_both_versions_are_numbers(graded, current, expected):
    from app.parity.versions import behind

    assert behind(graded, current) is expected


def test_the_product_list_never_names_an_older_version_than_the_graded_one(client):
    from app.parity.versions import behind

    listed = {p["id"]: p for p in as_owner("products.list")}
    for comp in RELEASE["comparisons"]:
        graded = comp["tested"][comp["product"]]["version"]
        assert behind(listed[comp["product"]]["release"]["version"], graded) is False, comp["product"]


def test_a_first_grade_is_not_counted_as_a_change():
    from app.parity.analytics import series

    history = [{"date": "2026-12-18", "from": a, "to": b} for a, b in
               (("untested", "full"), ("untested", "untested"), ("none", "partial"), ("full", "untested"))]
    out = series([{"rows": [{"history": history}]}], [])
    assert out["first_grades"] == [{"date": "2026-12-18", "count": 1}]
    assert out["grade_changes"] == [{"date": "2026-12-18", "count": 2, "up": 1, "down": 1}]

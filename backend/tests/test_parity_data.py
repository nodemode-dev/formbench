import json

import pytest

from conftest import REPO

DATA = REPO / "data"
FILES = sorted((DATA / "parity").glob("*.json"))
GRADES = {"full", "partial", "none"}
UNRECORDED = {("formsurface", "c"), ("formsurface", "u")}


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def ids(path):
    return path.stem


def test_every_comparison_belongs_to_a_registry_product():
    registry = load(DATA / "registry.json")
    assert registry["format"] == "formbench-registry"
    products = [p["id"] for p in registry["products"]]
    assert len(products) == len(set(products))
    assert {p.stem for p in FILES} <= set(products)
    assert len(FILES) == 23


@pytest.mark.parametrize("path", FILES, ids=ids)
def test_lanes_are_named_and_one_is_the_form_app(path):
    comp = load(path)
    lanes = comp["lanes"]
    keys = [lane["key"] for lane in lanes]
    names = [lane["name"] for lane in lanes]
    assert comp["product"] == path.stem
    assert len(keys) == len(set(keys))
    assert all(name.strip() for name in names)
    assert len(names) == len(set(names))
    assert {lane["kind"] for lane in lanes} <= {"form", "rival"}
    assert [lane["kind"] for lane in lanes].count("form") == 1
    assert any(lane["kind"] == "rival" for lane in lanes)
    assert comp["baseline"]["name"].strip()


@pytest.mark.parametrize("path", FILES, ids=ids)
def test_every_row_grades_only_known_lanes_with_a_known_grade(path):
    comp = load(path)
    keys = {lane["key"] for lane in comp["lanes"]}
    row_ids = [r["id"] for r in comp["rows"]]
    assert comp["rows"]
    assert len(row_ids) == len(set(row_ids))
    assert [r["position"] for r in comp["rows"]] == list(range(1, len(row_ids) + 1))
    for row in comp["rows"]:
        assert row["id"].startswith(comp["product"] + ".r")
        assert 0 <= row["cat"] < len(comp["categories"]), row["id"]
        assert row["feature"].strip(), row["id"]
        assert set(row["grades"]) <= keys, row["id"]
        for lane, cell in row["grades"].items():
            grade = cell["grade"]
            if (comp["product"], lane) in UNRECORDED and grade == "unknown":
                continue
            assert grade in GRADES, f"{row['id']} {lane} {grade}"


def test_only_two_formsurface_lanes_carry_unrecorded_cells():
    found = set()
    for path in FILES:
        comp = load(path)
        for row in comp["rows"]:
            for lane, cell in row["grades"].items():
                if cell["grade"] not in GRADES:
                    found.add((comp["product"], lane, cell["grade"]))
    assert found == {("formsurface", lane, "unknown") for _, lane in UNRECORDED}


def test_import_matches_the_trackers_own_totals(client):
    from app.engine.commands import Identity, dispatch

    result = dispatch("parity.verify_import", {}, Identity(operator=True))
    release = load(next((DATA / "release").glob("formai-parity-*.json")))
    assert result["comparisons"] == len(release["comparisons"])
    assert result["mismatches"] == 0, [(p["product"], lane["lane"]) for p in result["products"] for lane in p["lanes"] if lane["mismatch"]]


def test_an_unchanged_database_exports_the_shipped_tracker_byte_for_byte(client, tmp_path):
    from app.engine.commands import Identity, dispatch

    result = dispatch("parity.export_tracker", {"out": str(tmp_path / "tracker.html")}, Identity(operator=True))
    assert result["same_as_template"] is True
    assert result["changed_cells"] == 0

import base64
import copy
import hashlib
import json
import struct
import zlib

import pytest

from app.submissions import submission_file as f
from conftest import REPO


def png(width=4, height=3):
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

    rows = b"".join(b"\0" + b"\x20\x60\xa0" * width for _ in range(height))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


def made(**change):
    given = dict(
        sid="3f0b7a52-6f0e-4c1e-9a5d-2d7c1b9e4a10", product="formlit", version="0.64.1", parity_release="2026.12.25", formbench_version="0.14.0",
        system={"os": "macOS", "os_version": "15.2", "arch": "arm64"}, started_at="2026-12-24T15:02:11+00:00", finished_at="2026-12-24T15:41:50Z",
        mode="manual", agent=None, name="Sam", github="sam-one",
        results=[{"row": "formlit.r001", "observed": "works", "guided": True, "command_seen": True, "note": "Two\nlines"},
                 {"row": "formlit.r002", "observed": "skip"}],
        pictures={"formlit.r001": png()})
    given.update(change)
    return f.build(**given)


def test_a_built_file_has_the_contract_shape_and_reads_back():
    doc = made()
    assert tuple(doc) == f.KEYS and tuple(doc["results"][0]) == f.RESULT_KEYS and tuple(doc["shots"][0]) == f.SHOT_KEYS
    assert doc["results"][0]["shot"] == "r001.png" and doc["results"][1] == {
        "row": "formlit.r002", "observed": "skip", "guided": False, "command_seen": False, "note": "", "shot": None}
    assert f.read(f.dump(doc)) == doc
    assert f.file_name(doc) == "formlit-0.64.1-3f0b7a52.formbench.json"


def test_the_digest_survives_another_layout_of_the_same_file():
    doc = made()
    again = json.loads(json.dumps(dict(reversed(doc.items())), indent=2))
    assert f.digest(again) == f.digest(doc)
    again["results"][0]["note"] = "Other"
    assert f.digest(again) != f.digest(doc)


def test_the_builder_cleans_text_the_checker_would_refuse():
    doc = made(name="  Sam \u202e  One\x07 ", results=[{"row": "formlit.r001", "observed": "works", "note": "a\r\nb\x00" + "x" * 2000}], pictures={})
    assert doc["tester"]["name"] == "Sam One"
    assert doc["results"][0]["note"].startswith("a\nbx") and len(doc["results"][0]["note"]) == f.MAX_NOTE


def test_the_schema_file_agrees_with_the_builder():
    jsonschema = pytest.importorskip("jsonschema")
    schema = json.loads((REPO / "data" / "schema" / "submission.schema.json").read_text(encoding="utf-8"))
    jsonschema.Draft202012Validator.check_schema(schema)
    checker = jsonschema.Draft202012Validator(schema)
    checker.validate(made())
    checker.validate(made(mode="agent", agent={"client": "Claude Code", "model": ""}))
    assert tuple(schema["required"]) == f.KEYS
    assert tuple(schema["properties"]["results"]["items"]["required"]) == f.RESULT_KEYS
    for change in ({"verified": True}, {"mode": "agent"}, {"id": "x"}):
        assert not checker.is_valid({**made(), **change})
    items = schema["properties"]["results"]["items"]["properties"]
    assert set(schema["properties"]) - set(f.KEYS) == set(f.MORE_KEYS) and set(items) - set(f.RESULT_KEYS) == set(f.MORE_RESULT_KEYS)
    assert tuple(items["suggestion"]["properties"]["kind"]["enum"]) == f.SUGGESTIONS and tuple(schema["properties"]["scope"]["properties"]["kind"]["enum"]) == f.SCOPES
    for scope in SCOPES:
        checker.validate(made(scope=scope, results=SUGGESTED, pictures={}))
    for scope in ({"kind": "all", "grades": ["full"], "rows": 1, "of": 2}, {"kind": "grades", "rows": 1, "of": 2}, {"kind": "all", "rows": 0, "of": 2}):
        assert not checker.is_valid({**made(), "scope": scope})


SCOPES = ({"kind": "all", "rows": 78, "of": 78}, {"kind": "grades", "grades": ["none", "partial"], "rows": 20, "of": 78},
          {"kind": "categories", "categories": ["raw-develop"], "rows": 9, "of": 78}, {"kind": "chosen", "rows": 3, "of": 78})
SUGGESTED = [{"row": "formlit.r001", "observed": "works", "suggestion": {"kind": "setting", "text": "A field for\r\nthe grid size\x07 "}},
             {"row": "formlit.r002", "observed": "skip", "suggestion": {"kind": "check", "text": "Step 2 names a menu that moved."}},
             {"row": "formlit.r003", "observed": "broken", "suggestion": {"kind": "improve", "text": "   "}}]


@pytest.mark.parametrize("scope", SCOPES)
def test_a_suggestion_and_a_scope_are_optional_and_go_on_any_outcome(scope):
    old = made()
    assert "scope" not in old and "suggestion" not in old["results"][0]
    doc = made(scope=scope, results=SUGGESTED, pictures={})
    assert doc["scope"] == scope and f.read(f.dump(doc)) == doc
    assert [r.get("suggestion") for r in doc["results"]] == [
        {"kind": "setting", "text": "A field for\nthe grid size"}, {"kind": "check", "text": "Step 2 names a menu that moved."}, None]


def _set(path, value):
    def change(doc):
        for part in path[:-1]:
            doc = doc[part]
        doc[path[-1]] = value
    return change


def _bytes(raw):
    def change(doc):
        doc["shots"][0].update(data=base64.b64encode(raw).decode(), sha256=hashlib.sha256(raw).hexdigest())
    return change


@pytest.mark.parametrize(("change", "code"), [
    (_set(["format"], "other"), "format"),
    (_set(["format_version"], True), "format"),
    (_set(["verified"], True), "keys"),
    (_set(["results", 0, "grade"], "full"), "keys"),
    (lambda d: d.pop("system"), "keys"),
    (_set(["id"], "3F0B7A52-6F0E-4C1E-9A5D-2D7C1B9E4A10"), "id"),
    (_set(["product"], "../etc"), "product"),
    (_set(["version"], "1.0/../x"), "version"),
    (_set(["system", "os"], "BeOS"), "system"),
    (_set(["started_at"], "2026-12-24T15:02:11"), "time"),
    (_set(["started_at"], "2026-13-24T15:02:11Z"), "time"),
    (_set(["finished_at"], "2026-12-24T15:00:00Z"), "time"),
    (_set(["agent"], {"client": "x", "model": "y"}), "agent"),
    (_set(["tester", "name"], ""), "text"),
    (_set(["tester", "name"], "x" * 41), "text"),
    (_set(["tester", "name"], "Sam\u202egnp"), "text"),
    (_set(["tester", "github"], "a/b"), "github"),
    (_set(["results"], []), "results"),
    (_set(["results", 0, "row"], "formvis.r001"), "row"),
    (_set(["results", 1, "row"], "formlit.r001"), "row"),
    (_set(["results", 0, "observed"], "full"), "observed"),
    (_set(["results", 0, "observed"], ["works"]), "observed"),
    (_set(["results", 0, "observed"], "skip"), "nothing_tested"),
    (_set(["results", 0, "guided"], 1), "result"),
    (_set(["results", 0, "note"], "x" * 1001), "text"),
    (_set(["results", 0, "note"], "a\ud800"), "text"),
    (_set(["results", 0, "suggestion"], None), "suggestion"),
    (_set(["results", 0, "suggestion"], {"kind": "improve"}), "suggestion"),
    (_set(["results", 0, "suggestion"], {"kind": "praise", "text": "x"}), "suggestion"),
    (_set(["results", 0, "suggestion"], {"kind": ["grade"], "text": "x"}), "suggestion"),
    (_set(["results", 0, "suggestion"], {"kind": "grade", "text": " \n"}), "suggestion"),
    (_set(["results", 0, "suggestion"], {"kind": "grade", "text": "x" * 1001}), "suggestion"),
    (_set(["results", 0, "suggestion"], {"kind": "grade", "text": "a\u202eb"}), "suggestion"),
    (_set(["scope"], None), "scope"),
    (_set(["scope"], {"kind": "some", "rows": 1, "of": 2}), "scope"),
    (_set(["scope"], {"kind": "all", "rows": 3, "of": 2}), "scope"),
    (_set(["scope"], {"kind": "all", "rows": 1, "of": 78}), "scope"),
    (_set(["scope"], {"kind": "all", "rows": True, "of": 2}), "scope"),
    (_set(["scope"], {"kind": "all", "rows": 0, "of": 2}), "scope"),
    (_set(["scope"], {"kind": "all", "grades": ["full"], "rows": 1, "of": 2}), "scope"),
    (_set(["scope"], {"kind": "grades", "rows": 1, "of": 2}), "scope"),
    (_set(["scope"], {"kind": "grades", "grades": [], "rows": 1, "of": 2}), "scope"),
    (_set(["scope"], {"kind": "grades", "grades": ["untested"], "rows": 1, "of": 2}), "scope"),
    (_set(["scope"], {"kind": "grades", "grades": ["none", "none"], "rows": 1, "of": 2}), "scope"),
    (_set(["scope"], {"kind": "categories", "categories": ["../x"], "rows": 1, "of": 2}), "scope"),
    (_set(["results", 0, "shot"], None), "pictures"),
    (_set(["results", 1, "shot"], "r001.png"), "pictures"),
    (_set(["shots"], []), "pictures"),
    (_set(["shots", 0, "type"], "image/jpeg"), "picture_type"),
    (_set(["shots", 0, "sha256"], "0" * 64), "picture_sha"),
    (_set(["shots", 0, "data"], "not base64!"), "picture"),
    (_bytes(b"<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>"), "picture_type"),
    (_bytes(png()[:-12]), "picture_type"),
    (_bytes(png()[:-12] + b"\0" * f.MAX_SHOT_BYTES + png()[-12:]), "picture_size"),
])
def test_the_checker_refuses(change, code):
    doc = copy.deepcopy(made())
    change(doc)
    with pytest.raises(f.Refused) as err:
        f.check(doc)
    assert err.value.code == code and str(err.value).endswith((".", "00."))


@pytest.mark.parametrize(("raw", "code"), [
    (b"PK\x03\x04", "json"), (b"[]", "keys"), (b'{"a": NaN}', "json"), (b'{"format": 1, "format": 2}', "json"), (b"[" * 200_000, "json"),
    (b" " * (f.MAX_BYTES + 1), "too_big"),
])
def test_reading_refuses_what_is_not_a_submission(raw, code):
    with pytest.raises(f.Refused) as err:
        f.read(raw)
    assert err.value.code == code


def test_rows_outside_the_parity_data_are_refused():
    f.check_rows(made(), {"formlit.r001", "formlit.r002"})
    with pytest.raises(f.Refused) as err:
        f.check_rows(made(), {"formlit.r001"})
    assert err.value.code == "unknown_row" and "formlit.r002" in str(err.value)

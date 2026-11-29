import importlib
import sys

import pytest

from conftest import REPO


@pytest.fixture(scope="module")
def notices():
    sys.path.insert(0, str(REPO / "setup"))
    try:
        yield importlib.import_module("notices")
    finally:
        sys.path.remove(str(REPO / "setup"))


def test_engine_serves_the_bundled_third_party_notices(client):
    res = client.get("/api/notices")
    assert res.status_code == 200 and res.headers["content-type"].startswith("text/plain")
    for line in ("runtime: python ", "runtime: pyinstaller-bootloader ", "python: fastapi 0.143.0",
                 "npm: markdown-it 15.0.3", "font: inter ", "crate: tauri "):
        assert line in res.text


def test_missing_notices_are_reported_not_invented(client, tmp_path, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "notices_path", lambda: tmp_path / "none.txt")
    assert client.get("/api/notices").status_code == 404


def test_the_notices_cover_everything_that_ships(notices):
    assert notices.check() == []


def test_the_check_names_a_component_without_a_notice(notices, tmp_path, monkeypatch):
    sections = [s for s in notices.parse((REPO / "THIRD-PARTY-NOTICES.txt").read_text(encoding="utf-8"))
                if (s.kind, s.name) not in {("npm", "markdown-it"), ("python", "fastapi")}]
    trimmed = tmp_path / "THIRD-PARTY-NOTICES.txt"
    trimmed.write_text(notices.render(sections), encoding="utf-8")
    monkeypatch.setattr(notices, "OUT", str(trimmed))
    problems = notices.check()
    assert "npm markdown-it 15.0.3 ships but has no notice" in problems
    assert "python fastapi 0.143.0 is pinned but the notices list None" in problems


def test_rendered_notices_parse_back_to_the_same_sections(notices):
    text = (REPO / "THIRD-PARTY-NOTICES.txt").read_text(encoding="utf-8")
    assert notices.render(notices.parse(text)) == text

import os

import pytest


def test_the_desktop_app_saves_parity_data_in_its_data_folder():
    from app.core import config

    assert config.ENV == "desktop"
    assert config.EXPORT_DATA_DIR == config.DATA_DIR / "data"
    assert config.EXPORT_DATA_DIR != config.REPO_DATA_DIR


def test_saving_parity_data_leaves_the_shipped_files_alone(monkeypatch, tmp_path):
    from app.core import config
    from app.parity import importer

    monkeypatch.setattr(config, "EXPORT_DATA_DIR", tmp_path / "saved")
    shipped = importer.registry_path().read_bytes()
    registry, comparisons = importer.read_files("formvis")
    written = importer.write_json(registry, comparisons)
    assert written == [str(tmp_path / "saved" / "registry.json"), str(tmp_path / "saved" / "parity" / "formvis.json")]
    assert importer.registry_path().read_bytes() == shipped
    assert (tmp_path / "saved" / "registry.json").read_text(encoding="utf-8") == importer.dumps(registry)


def test_a_failed_save_keeps_the_previous_file_whole(monkeypatch, tmp_path):
    from app.parity import importer

    target = tmp_path / "registry.json"
    target.write_text("previous\n", encoding="utf-8")

    def refuse(*_args):
        raise OSError("disk full")

    monkeypatch.setattr(os, "replace", refuse)
    with pytest.raises(OSError):
        importer.write_text_atomic(target, "next\n")
    assert target.read_text(encoding="utf-8") == "previous\n"
    assert [p.name for p in tmp_path.iterdir()] == ["registry.json"]

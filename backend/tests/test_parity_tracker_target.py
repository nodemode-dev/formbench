import pytest

pytestmark = pytest.mark.usefixtures("reviewing")


def _agent():
    from app.auth import local
    from app.engine.commands import Identity

    return Identity(account_id=local.owner_id(), via="mcp", client="stdio")


def _export(params, identity):
    from app.engine.commands import dispatch

    return dispatch("parity.export_tracker", params, identity)


def test_an_agent_writes_the_tracker_only_into_the_exports_folder(client, tmp_path):
    from app.engine.commands import CommandError

    target = tmp_path / "notes.html"
    with pytest.raises(CommandError) as err:
        _export({"out": str(target)}, _agent())
    assert err.value.status == 403
    assert not target.exists()


def test_an_agent_can_still_export_with_the_default_name(client):
    from pathlib import Path

    result = _export({}, _agent())
    assert Path(result["path"]).is_file()


def test_exporting_the_tracker_does_not_replace_an_existing_file(client, tmp_path):
    from app.engine.commands import CommandError, Identity

    target = tmp_path / "tracker.html"
    target.write_text("keep me\n", encoding="utf-8")
    with pytest.raises(CommandError) as err:
        _export({"out": str(target)}, Identity(operator=True))
    assert err.value.status == 409
    assert target.read_text(encoding="utf-8") == "keep me\n"
    _export({"out": str(target), "overwrite": True}, Identity(operator=True))
    assert target.read_text(encoding="utf-8") != "keep me\n"


def test_the_tracker_is_written_only_as_html(client, tmp_path):
    from app.engine.commands import CommandError, Identity

    with pytest.raises(CommandError) as err:
        _export({"out": str(tmp_path / "profile.txt")}, Identity(operator=True))
    assert err.value.status == 422


def test_the_tracker_is_written_to_the_checked_file_and_not_through_a_link(client, tmp_path):
    from app.core import config
    from app.engine.commands import CommandError

    outside = tmp_path / "outside.html"
    outside.write_text("keep me\n", encoding="utf-8")
    exports = config.DATA_DIR / "exports"
    exports.mkdir(parents=True, exist_ok=True)
    link = exports / "linked-tracker.html"
    link.unlink(missing_ok=True)
    link.symlink_to(outside)
    try:
        with pytest.raises(CommandError) as err:
            _export({"out": str(link)}, _agent())
        assert err.value.status == 403
        with pytest.raises(CommandError):
            _export({"out": str(link), "overwrite": True}, _agent())
        assert outside.read_text(encoding="utf-8") == "keep me\n"
    finally:
        link.unlink()


def test_a_tracker_written_exclusively_never_replaces_a_file_made_after_the_check(tmp_path):
    from app.parity import export

    target = tmp_path / "tracker.html"
    target.write_text("keep me\n", encoding="utf-8")
    with pytest.raises(FileExistsError):
        export.write(export.Result(html="new"), target)
    assert target.read_text(encoding="utf-8") == "keep me\n"


def test_a_replaced_tracker_is_swapped_in_whole(tmp_path):
    from app.parity import export

    target = tmp_path / "tracker.html"
    target.write_text("old\n", encoding="utf-8")
    export.write(export.Result(html="new"), target, overwrite=True)
    assert target.read_text(encoding="utf-8") == "new"
    assert [p.name for p in tmp_path.iterdir()] == ["tracker.html"]


def test_an_agent_reads_a_template_only_from_the_shipped_data_or_exports(client, tmp_path):
    from app.engine.commands import CommandError

    template = tmp_path / "template.html"
    template.write_text("<html></html>\n", encoding="utf-8")
    with pytest.raises(CommandError) as err:
        _export({"file": str(template)}, _agent())
    assert err.value.status == 403


def test_tracker_paths_with_control_characters_are_refused(client):
    from app.engine.commands import CommandError

    with pytest.raises(CommandError) as err:
        _export({"out": "tracker\n.html"}, _agent())
    assert err.value.status == 422


def test_a_link_to_a_missing_file_outside_exports_is_not_followed(client, tmp_path):
    from app.core import config
    from app.engine.commands import CommandError

    elsewhere = tmp_path / "elsewhere.html"
    exports = config.DATA_DIR / "exports"
    exports.mkdir(parents=True, exist_ok=True)
    link = exports / "dangling-tracker.html"
    link.unlink(missing_ok=True)
    link.symlink_to(elsewhere)
    try:
        with pytest.raises(CommandError) as err:
            _export({"out": str(link)}, _agent())
        assert err.value.status == 403
        assert not elsewhere.exists()
    finally:
        link.unlink()


def test_a_link_is_not_followed_or_replaced_without_overwrite(client, tmp_path):
    from app.engine.commands import CommandError, Identity

    missing = tmp_path / "missing.html"
    kept = tmp_path / "kept.html"
    kept.write_text("keep me\n", encoding="utf-8")
    for destination in (missing, kept):
        link = tmp_path / f"link-to-{destination.name}"
        link.symlink_to(destination)
        with pytest.raises(CommandError) as err:
            _export({"out": str(link)}, Identity(operator=True))
        assert err.value.status == 409
        assert link.is_symlink()
    assert not missing.exists()
    assert kept.read_text(encoding="utf-8") == "keep me\n"


def test_the_export_reports_the_resolved_path_it_wrote(client, tmp_path):
    from pathlib import Path

    from app.engine.commands import Identity

    real = tmp_path / "real"
    real.mkdir()
    (tmp_path / "alias").symlink_to(real, target_is_directory=True)
    result = _export({"out": str(tmp_path / "alias" / "tracker.html")}, Identity(operator=True))
    assert Path(result["path"]) == (real / "tracker.html").resolve()
    assert (real / "tracker.html").is_file()

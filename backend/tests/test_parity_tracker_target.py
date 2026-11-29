import pytest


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

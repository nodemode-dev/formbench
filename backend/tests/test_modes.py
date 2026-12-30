import httpx
import pytest

CLIENT = {"x-formbench-client": "tests"}
PUBLIC_ORIGIN = "https://formai.tools"
EVIL = "https://evil.example"


def desktop_client(engine):
    return httpx.Client(base_url=engine["base"], timeout=20)


def test_config_answers_in_desktop_mode(client):
    response = client.get("/api/config")
    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "FormBench"
    assert body["env"] == "desktop"
    assert body["local"] is True
    assert set(body["sign_in"]) == {"github", "password", "passkeys", "dev"}
    assert body["settings"]["verify.min_independent"] == 2
    assert "roles.verified_threshold" in body["settings"]
    assert "tickets.auto_open" not in body["settings"]


def test_local_mode_signs_the_owner_in_on_the_window_page(engine):
    with desktop_client(engine) as c:
        page = c.get("/")
        assert page.status_code == 200
        assert "fr_session" in c.cookies
        me = c.post("/api/commands/account.me", json={}, headers=CLIENT)
        assert me.status_code == 200
        assert me.json()["result"]["handle"] == "owner"
        assert me.json()["result"]["role"] == "tester" and me.json()["result"]["owner"] is True


def test_local_mode_without_the_cookie_is_anonymous(engine):
    with desktop_client(engine) as c:
        refused = c.post("/api/commands/products.list", json={}, headers=CLIENT)
        assert refused.status_code == 401


def test_local_mode_refuses_a_cookie_request_without_the_client_header(engine):
    with desktop_client(engine) as c:
        c.get("/")
        assert c.post("/api/commands/products.list", json={}).status_code == 403
        assert c.post("/api/commands/products.list", json={}, headers=CLIENT).status_code == 200


def test_local_mode_refuses_a_foreign_host_and_origin(engine):
    with desktop_client(engine) as c:
        assert c.get("/api/health", headers={"host": "evil.example"}).status_code == 403
        assert c.get("/api/health", headers={"origin": EVIL}).status_code == 403
        assert c.get("/api/health", headers={"origin": PUBLIC_ORIGIN}).status_code == 403


def test_production_does_not_sign_anyone_in(production_engine):
    with httpx.Client(base_url=production_engine["base"], timeout=20) as c:
        page = c.get("/")
        assert page.status_code == 200
        assert "fr_session" not in c.cookies
        assert c.post("/api/commands/products.list", json={}, headers=CLIENT).status_code == 401


def test_production_reports_itself(production_engine):
    with httpx.Client(base_url=production_engine["base"], timeout=20) as c:
        body = c.get("/api/config").json()
        assert body["env"] == "production"
        assert body["local"] is False
        assert "skipped_modules" not in body


@pytest.mark.parametrize("path", ["/api/public/anything", "/embed/anything"])
def test_production_public_paths_answer_the_public_origin(production_engine, path):
    with httpx.Client(base_url=production_engine["base"], timeout=20) as c:
        response = c.get(path, headers={"origin": PUBLIC_ORIGIN})
        assert response.headers["access-control-allow-origin"] == PUBLIC_ORIGIN
        assert response.headers["access-control-allow-methods"] == "GET, OPTIONS"
        preflight = c.options(path, headers={"origin": PUBLIC_ORIGIN})
        assert preflight.status_code == 204
        assert preflight.headers["access-control-allow-origin"] == PUBLIC_ORIGIN


@pytest.mark.parametrize("path", ["/api/public/anything", "/embed/anything"])
def test_production_public_paths_do_not_answer_other_origins(production_engine, path):
    with httpx.Client(base_url=production_engine["base"], timeout=20) as c:
        assert "access-control-allow-origin" not in c.get(path, headers={"origin": EVIL}).headers
        assert "access-control-allow-origin" not in c.get(path).headers


@pytest.mark.parametrize("path", ["/api/health", "/api/config", "/api/commands"])
def test_production_other_paths_are_never_open_to_another_site(production_engine, path):
    with httpx.Client(base_url=production_engine["base"], timeout=20) as c:
        for origin in (PUBLIC_ORIGIN, EVIL):
            assert "access-control-allow-origin" not in c.get(path, headers={"origin": origin}).headers
            assert "access-control-allow-origin" not in c.options(path, headers={"origin": origin}).headers


def test_production_answers_its_real_host_not_only_loopback(production_engine):
    with httpx.Client(base_url=production_engine["base"], timeout=20) as c:
        assert c.get("/api/health", headers={"host": "ranker.example.test"}).status_code == 200


def test_local_pages_name_the_owner_for_the_first_paint_and_production_pages_do_not(engine, production_engine):
    with desktop_client(engine) as c:
        assert '<meta name="fr-owner" content="tester">' in c.get("/").text
    with httpx.Client(base_url=production_engine["base"], timeout=20) as c:
        assert "fr-owner" not in c.get("/").text

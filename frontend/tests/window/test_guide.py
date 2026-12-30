import http.server
import os
import socket
import sys
import tempfile
import threading
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[3] / "backend"

PARENT = """<!doctype html><title>Parent</title><style>html,body{margin:0;height:100%}iframe{width:100%;height:100%;border:0}</style><iframe></iframe>
<script>
const frame = document.querySelector('iframe'), nonce = 'ab'.repeat(16), waits = new Map();
let seq = 0, origin = '';
window.events = [];
addEventListener('message', (e) => { if (e.data?.formbench !== 1) return; if (e.data.id) { waits.get(e.data.id)?.(e.data); waits.delete(e.data.id); } else window.events.push(e.data); });
window.call = (method, params = {}) => new Promise((done) => { const id = 'c' + (++seq); const stop = setTimeout(() => done(null), 9000); waits.set(id, (m) => { clearTimeout(stop); done(m); }); frame.contentWindow.postMessage({ formbench: 1, id, method, params, nonce }, origin); });
window.openApp = async (address) => {
  origin = new URL(address).origin;
  frame.contentWindow.name = 'formbench=' + nonce;
  const loaded = new Promise((done) => { frame.onload = done; });
  frame.src = address + (address.includes('#') ? '&' : '#') + 'formbench=' + nonce;
  await loaded;
  return Boolean((await window.call('guide.hello'))?.result);
};
window.step = (step, n = 2) => window.call('guide.step', { step: { say: 'Do it.', ...step }, n, of: 3, title: 'Check', wait: 1500 }).then((m) => m?.result ?? m?.error);
</script>"""

APP = """<!doctype html><html><head><title>App</title><style>
body{margin:0;font:14px sans-serif;height:100vh;overflow:hidden}[hidden]{display:none!important}
.menubar{display:flex}.pop{position:fixed;top:40px;left:300px;background:#fff;border:1px solid}.group{display:inline-block;margin:40px 20px}.sel-bar{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);width:1500px;display:flex;justify-content:space-between}
.desk i{position:absolute;background:#ccc}
.ask{position:fixed;inset:0;z-index:9;background:#ccc;display:grid;place-items:center}
</style></head><body>
<script>window.found = /^#claim=([a-z]+)$/.exec(location.hash)?.[1] ?? ''; window.hashAtStart = location.hash; window.picks = 'showOpenFilePicker' in window; window.ran = [];</script>
<div class="menubar"><button aria-haspopup="menu">File</button><button aria-haspopup="menu" hidden>Database</button><button id="more" aria-haspopup="menu" aria-expanded="false" aria-label="More menus">...</button></div>
<div class="pop" role="menu" id="menus" hidden><button role="menuitem" id="db" aria-haspopup="menu">Database</button></div>
<div class="pop" role="menu" id="sub" style="left:460px" hidden><button role="menuitem" id="open">Open Database</button></div>
<div class="group" role="toolbar" aria-label="Lists"><button id="lists" aria-haspopup="true" aria-expanded="false">Lists</button><div id="body" hidden><button data-cmd="list.bullets">Bullets</button></div></div>
<div class="toolbar"><button id="tools" aria-haspopup="menu" aria-expanded="false">More tools</button></div>
<div class="sel-bar" hidden><button id="first">First</button><button id="clear">Clear</button></div>
<form id="entry" style="position:absolute;left:60px;top:260px;display:grid;gap:4px;width:420px" hidden><input id="code"><input><input><input><input><input><button type="button">Save</button></form>
<div id="rule" role="dialog" aria-label="Rule" style="position:fixed;left:200px;top:100px;width:780px;height:640px;background:#eee" hidden><button style="position:absolute;right:20px;bottom:20px;width:200px;height:120px">Save</button><button style="position:absolute;right:20px;top:20px;width:200px;height:120px">Add</button></div>
<section class="ap-home" style="position:absolute;inset:0;z-index:5;background:#ddd" hidden><h1>Good morning</h1><button id="new" style="position:absolute;right:20px;bottom:20px;width:300px;height:200px">New</button><button style="position:absolute;left:20px;bottom:20px;width:300px;height:200px">Open</button><div role="dialog" hidden>Not shown</div></section>
<div id="left" role="dialog" aria-label="Left open" style="position:fixed;left:340px;top:160px;width:500px;height:420px;z-index:6;background:#eee" hidden><button>Use</button></div>
<div style="position:absolute;left:700px;top:60px"><button id="unfiled" class="is-active" aria-current="page">Unfiled</button><button id="build" disabled>Build</button></div>
<div style="position:absolute;left:920px;top:560px;width:240px;height:200px;overflow:auto"><div style="height:185px"></div><div id="sizes" style="height:120px">Sizes</div><div style="height:300px"></div></div>
<button id="image" style="position:absolute;left:700px;top:120px">Image</button>
<div id="tours"><div id="tour" role="dialog" aria-label="Tip" style="position:fixed;left:690px;top:110px;width:240px;height:90px;z-index:7;background:#eee" hidden><p>Pick what to make</p><button>Skip</button></div></div>
<div id="whole"class="home" style="position:absolute;inset:0;z-index:4;background:#fff" hidden><button aria-haspopup="dialog" onclick="$('left').hidden = false">Preferences</button><div hidden><button id="deep">Deep</button></div></div>
<div class="desk" style="position:absolute;inset:0;background:#fff" hidden><canvas id="view" style="position:absolute;inset:0;width:100%;height:100%"></canvas><i style="left:0;top:0;width:25%;height:100%"></i><i style="right:0;top:0;width:25%;height:100%"></i><i style="left:0;bottom:0;width:100%;height:25%"></i><i id="page" style="left:5%;top:5%;width:90%;height:90%" hidden></i></div>
<div id="shell" style="position:absolute;left:0;top:300px;width:100%;height:300px;overflow:hidden" hidden><div style="position:relative;width:1800px;height:900px"><button id="right" style="position:absolute;left:1600px;top:20px">Right</button><button id="low" style="position:absolute;left:20px;top:700px">Low</button></div></div>
<div class="ask" hidden><div><p>Easy or Advanced?</p><button id="easy">Easy</button><button>Advanced</button></div></div>
<script>
const $ = (id) => document.getElementById(id);
const flip = (button, pop) => { pop.hidden = !pop.hidden; button.setAttribute('aria-expanded', String(!pop.hidden)); };
$('more').addEventListener('pointerdown', () => flip($('more'), $('menus')));
$('db').addEventListener('pointerenter', () => { $('sub').hidden = false; });
$('open').addEventListener('click', () => window.ran.push('open'));
$('lists').addEventListener('click', () => flip($('lists'), $('body')));
$('tools').addEventListener('click', () => { const on = $('tools').getAttribute('aria-expanded') === 'true'; $('tools').setAttribute('aria-expanded', String(!on)); if (on) $('made').remove(); else document.body.insertAdjacentHTML('beforeend', '<div class="pop" role="menu" id="made"><button data-cmd="tool.rare">Rare</button></div>'); });
$('easy').addEventListener('click', () => { document.querySelector('.ask').hidden = true; });
$('image').addEventListener('click', () => { $('tour').hidden = false; });
$('unfiled').addEventListener('click', () => window.ran.push('unfiled'));
addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('left').hidden = true;$('menus').hidden = $('sub').hidden = true; $('more').setAttribute('aria-expanded', 'false'); } });
if (location.pathname === '/wide') document.querySelector('.sel-bar').hidden = false;
$('new').addEventListener('click', () => { document.querySelector('.ap-home').hidden = true; });
if (location.pathname === '/home') document.querySelector('.ap-home').hidden = false;
if (location.pathname === '/whole') $('whole').hidden = false;
if (location.pathname === '/desk')document.querySelector('.desk').hidden = false;
if (location.pathname === '/shell') $('shell').hidden = false;
if (location.pathname === '/rule')$('rule').hidden = false;
if (location.pathname === '/entry') $('entry').hidden = false;
if (location.pathname === '/asks') document.querySelector('.ask').hidden = false;
</script></body></html>"""


class Pages(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith("/enter"):
            self.send_response(303)
            self.send_header("Location", "/#/home")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        body = (PARENT if self.server.parent else APP).encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_args):
        return


def serve(parent):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Pages)
    server.parent = parent
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


@pytest.fixture(scope="module")
def stage():
    from playwright.sync_api import sync_playwright

    parent, app = serve(True), serve(False)
    os.environ["FB_PORT"] = str(parent.server_address[1])
    os.environ["FB_DATA_DIR"] = tempfile.mkdtemp(prefix="formbench-guide-")
    sys.path.insert(0, str(BACKEND))
    from app.stage import frame_proxy

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        first = s.getsockname()[1]
    relay = frame_proxy.ensure(app.server_address[1], range(first, first + 1))
    assert relay
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1180, "height": 820})

        def enter(path):
            page.goto("http://127.0.0.1:%d/" % parent.server_address[1])
            assert page.evaluate("(a) => openApp(a)", "http://127.0.0.1:%d%s" % (relay, path)), "the guide answered"
            return page, next(f for f in page.frames if f != page.main_frame)

        yield enter
        browser.close()
    frame_proxy.close_all()
    parent.shutdown()
    app.shutdown()
    for name in ("FB_PORT", "FB_DATA_DIR"):
        os.environ.pop(name)
    sys.path.remove(str(BACKEND))


def test_the_app_reads_its_address_as_its_shell_writes_it(stage):
    _, app = stage("/#claim=abcdef")
    assert app.evaluate("[window.found, window.hashAtStart, window.name]") == ["abcdef", "#claim=abcdef", ""]
    assert app.evaluate("[window.picks, 'showSaveFilePicker' in window]") == [False, False], "a frame may not use them"


def test_a_redirect_to_a_fragment_keeps_the_guide(stage):
    _, app = stage("/enter?key=k")
    assert app.evaluate("window.hashAtStart") == "#/home"


def test_a_folded_menu_is_opened_from_the_app_s_more_menu(stage):
    page, app = stage("/")
    got = page.evaluate("step({ do: 'open', find: { menu: ['Database', 'Open Database'] } })")
    assert got["shown"] and app.evaluate("window.ran") == ["open"]


def test_a_control_in_a_folded_group_or_a_more_button_is_reached(stage):
    page, app = stage("/")
    assert page.evaluate("step({ do: 'look', find: { cmd: 'list.bullets' } })")["shown"]
    assert page.evaluate("step({ do: 'look', find: { cmd: 'tool.rare' } })")["shown"]
    gone = page.evaluate("step({ do: 'look', find: { cmd: 'not.there' } })")
    assert gone["kind"] == "missing" and app.locator("#made").count() == 0


def test_a_button_of_the_whole_window_is_not_taken_for_a_folded_group(stage):
    page, app = stage("/whole")
    assert page.evaluate("step({ do: 'look', find: { css: '#deep' } })")["kind"] == "start"
    assert app.evaluate("$('left').hidden") is True
    app.locator("#whole").click(position={"x": 600, "y": 400})
    assert page.evaluate("step({ do: 'look', find: { css: '#deep' } })")["kind"] == "home", "another load may bring it"
    assert page.evaluate("step({ do: 'look', find: { css: '#lists' } })")["kind"] == "start"


def test_a_tour_bubble_of_the_app_is_neither_ringed_nor_a_reason_to_start_over(stage):
    page, app = stage("/")
    app.locator("#unfiled").click()
    got = page.evaluate("step({ do: 'open', find: { css: '#image' } }, 1)")
    assert got["shown"] and got["opened"] == ""
    assert page.evaluate("step({ do: 'look', find: { css: '#image' } })")["kind"] == "covered"
    app.evaluate("() => { window.notes = []; const n = document.querySelector('formbench-guide').shadowRoot.querySelector('.note'); new MutationObserver(() => window.notes.push(n.textContent)).observe(n, { childList: true, characterData: true, subtree: true }); }")
    page.wait_for_timeout(2500)
    assert app.evaluate("window.notes") == []


def test_a_question_at_the_start_is_named_and_the_guide_goes_on_when_it_is_answered(stage):
    page, app = stage("/asks")
    got = page.evaluate("step({ do: 'open', find: { menu: ['Database', 'Open Database'] } }, 1)")
    assert got["kind"] == "asked" and "asks something first" in got["reason"]
    assert app.evaluate("document.querySelector('.ask').hidden") is False
    app.locator("#easy").click()
    page.wait_for_function("events.some((e) => e.event === 'guide.found')", timeout=8000)
    assert app.evaluate("window.ran") == ["open"]


def test_a_canvas_between_panels_is_free_and_under_a_page_it_is_covered(stage):
    page, app = stage("/desk")
    assert page.evaluate("step({ do: 'look', find: { css: '#view' } })")["shown"]
    app.evaluate("$('page').hidden = false")
    assert page.evaluate("step({ do: 'look', find: { css: '#view' } })")["shown"] is False


def test_a_start_page_is_no_question_and_its_buttons_stay_free(stage):
    page, app = stage("/home")
    got = page.evaluate("step({ do: 'look', find: { css: '#tools' } })")
    assert got["kind"] == "start" and "start page" in got["reason"] and "asks" not in got["reason"]
    app.evaluate("$('left').hidden = false")
    page.wait_for_timeout(600)
    assert app.evaluate("""() => {
      const a = document.querySelector('formbench-guide').shadowRoot.querySelector('.card').getBoundingClientRect(), b = $('left').getBoundingClientRect();
      return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    }""") is False, "the card leaves a window the page opened"
    app.evaluate("$('left').hidden = true")
    app.locator("#new").click(timeout=3000)
    page.wait_for_function("events.some((e) => e.event === 'guide.found')", timeout=8000)


@pytest.mark.parametrize("leaves", ["$('left').hidden = true", "$('left').style.top = '600px'"])
def test_a_menu_item_is_tried_again_when_what_covered_it_has_left(stage, leaves):
    page, app = stage("/")
    app.locator("#unfiled").click()
    app.evaluate("$('left').style.cssText += ';left:280px;top:20px'; addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); $('menus').hidden = $('sub').hidden = true; $('more').setAttribute('aria-expanded', 'false'); } }, true); $('left').hidden = false")
    page.evaluate("call('guide.step', { step: { do: 'look', say: 'Look.', find: { css: '#unfiled' } }, n: 1, of: 3, title: 'Check', wait: 800 })")
    got = page.evaluate("step({ do: 'act', find: { menu: ['Database', 'Open Database'] } })")
    assert got["kind"] == "covered"
    page.wait_for_timeout(2500)
    assert app.evaluate("$('sub').hidden") is True, "no menu is opened again while it is covered"
    app.evaluate(leaves)
    page.wait_for_function("events.some((e) => e.event === 'guide.found')", timeout=8000)
    assert app.evaluate("window.ran") == ["unfiled"]


def test_a_menu_that_opens_behind_the_start_page_is_not_the_person_s_turn(stage):
    page, app = stage("/home")
    app.evaluate("document.querySelector('.menubar').style.cssText = 'position:relative;z-index:8'")
    assert page.evaluate("step({ do: 'act', find: { menu: ['Database', 'Open Database'] } })")["kind"] == "start"
    assert app.evaluate("[$('menus').hidden, $('sub').hidden, window.ran.length]") == [True, True, 0]


def test_a_menu_behind_the_start_page_is_opened_for_the_person(stage):
    page, app = stage("/home")
    assert page.evaluate("step({ do: 'open', find: { menu: ['Database', 'Open Database'] } }, 1)")["shown"]
    assert app.evaluate("window.ran") == ["open"]


def test_a_window_the_last_check_left_open_is_closed_and_one_this_check_opened_is_not(stage):
    page, app = stage("/")
    play = "(title) => call('guide.step', { step: { do: 'look', say: 'Look.', find: { css: '#tools' } }, n: 1, of: 3, title, wait: 800 })"
    page.evaluate(play, "First")
    app.locator("#unfiled").click()
    app.evaluate("$('left').hidden = false")
    page.evaluate(play, "First")
    assert app.evaluate("$('left').hidden") is False
    page.evaluate(play, "Second")
    assert app.evaluate("$('left').hidden") is True


def test_the_place_a_person_is_on_is_opened_again_and_a_dead_button_is_named(stage):
    page, app = stage("/")
    assert page.evaluate("step({ do: 'open', find: { css: '#unfiled' } }, 1)")["shown"]
    assert app.evaluate("window.ran") == ["unfiled"]
    got = page.evaluate("step({ do: 'act', find: { css: '#build' } })")
    assert got["kind"] == "disabled" and got["reason"].startswith("Build is switched off")
    app.evaluate("$('build').disabled = false")
    page.wait_for_function("events.some((e) => e.event === 'guide.found')", timeout=5000)


@pytest.mark.parametrize(("path", "ring", "clear"), [("/rule", "#rule", "#rule button"), ("/entry", "#code", "#entry input, #entry button")])
def test_the_card_covers_no_control_the_step_needs(stage, path, ring, clear):
    page, app = stage(path)
    assert page.evaluate("(css) => step({ do: 'act', find: { css }, done: { manual: true } })", ring)["shown"]
    assert app.evaluate("""(css) => {
      const a = document.querySelector('formbench-guide').shadowRoot.querySelector('.card').getBoundingClientRect();
      return [...document.querySelectorAll(css)].filter((n) => { const b = n.getBoundingClientRect(); return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; }).length;
    }""", clear) == 0


def test_a_step_ends_when_the_person_acted_and_the_thing_is_new_and_does_not_warn_meanwhile(stage):
    page, app = stage("/entry")
    ended = "events.filter((e) => e.event === 'guide.done').length"
    assert page.evaluate("step({ do: 'act', find: { css: '#code' }, done: { appears: { css: '#lists' } } })")["shown"]
    page.wait_for_timeout(900)
    assert page.evaluate(ended) == 0
    app.evaluate("$('code').addEventListener('click', () => { $('rule').hidden = false; $('code').remove(); $('lists').hidden = true; })")
    app.locator("#code").click()
    page.wait_for_timeout(1400)
    assert page.evaluate(ended) == 0 and not page.evaluate("events.some((e) => e.event === 'guide.lost')")
    app.evaluate("$('rule').hidden = true; $('lists').hidden = false")
    page.wait_for_function(ended + " === 1", timeout=5000)


def test_a_step_ends_at_once_when_what_it_waits_for_lay_behind_the_start_page(stage):
    page, app = stage("/home")
    assert page.evaluate("step({ do: 'act', find: { css: '#new' }, done: { appears: { css: '#tools' } } })")["shown"]
    app.locator("#new").click()
    page.wait_for_function("events.some((e) => e.event === 'guide.done')", timeout=3000)


def test_a_control_of_which_a_sliver_shows_is_brought_in_whole(stage):
    page, app = stage("/")
    assert page.evaluate("step({ do: 'look', find: { css: '#sizes' } })")["shown"]
    assert app.evaluate("$('sizes').getBoundingClientRect().bottom") <= 761


@pytest.mark.parametrize("after", [0, 1500])
def test_no_ring_stays_on_a_button_behind_the_page_it_opened(stage, after):
    page, app = stage("/")
    ring = "document.querySelector('formbench-guide').shadowRoot.querySelector('.ring').hidden"
    app.evaluate("(ms) => $('unfiled').addEventListener('click', () => setTimeout(() => { document.querySelector('.ap-home').hidden = false; }, ms))", after)
    got = page.evaluate("step({ do: 'open', find: { css: '#unfiled' } }, 1)")
    assert got["shown"] and app.evaluate("window.ran") == ["unfiled"]
    assert app.evaluate(ring) is (after == 0)
    app.wait_for_function("!document.querySelector('.ap-home').hidden && " + ring, timeout=5000)
    app.evaluate("document.querySelector('.ap-home').hidden = true")
    app.wait_for_function("!" + ring, timeout=3000)


def test_the_card_leaves_the_menu_a_step_opened(stage):
    page, app = stage("/")
    assert page.evaluate("step({ do: 'open', find: { css: '#more' } }, 1)")["shown"]
    page.wait_for_timeout(500)
    assert app.evaluate("""() => {
      const a = document.querySelector('formbench-guide').shadowRoot.querySelector('.card').getBoundingClientRect(), b = $('menus').getBoundingClientRect();
      return [b.width > 0, a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom];
    }""") == [True, False]


def test_a_step_that_was_left_behind_presses_nothing(stage):
    page, app = stage("/")
    got = page.evaluate("Promise.all([step({ do: 'open', find: { menu: ['Database', 'Open Database'] } }), step({ do: 'look', find: { css: '#lists' } })])")
    assert not got[0]["shown"] and got[1]["shown"]
    page.wait_for_timeout(900)
    assert app.evaluate("window.ran") == []


def test_an_app_is_not_pushed_sideways_where_the_person_cannot_scroll_it_back(stage):
    page, app = stage("/shell")
    assert page.evaluate("step({ do: 'look', find: { css: '#right' } })")["kind"] == "outside"
    assert app.evaluate("[$('shell').scrollLeft, $('shell').scrollTop]") == [0, 0]
    assert page.evaluate("step({ do: 'look', find: { css: '#low' } })")["shown"], "the last resort"
    assert app.evaluate("$('shell').scrollLeft") == 0


def test_a_control_past_the_edge_says_how_much_wider_the_window_has_to_be(stage):
    page, _ = stage("/wide")
    got = page.evaluate("step({ do: 'look', find: { css: '#clear' } })")
    assert got["kind"] == "outside" and got["need"] > 100
    page.set_viewport_size({"width": 1180 + 2 * got["need"], "height": 820})
    assert page.evaluate("step({ do: 'look', find: { css: '#clear' } })")["shown"]
    page.set_viewport_size({"width": 1180, "height": 820})

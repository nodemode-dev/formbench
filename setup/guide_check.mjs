import { createRequire } from 'node:module';
import { readFileSync, writeSync } from 'node:fs';

const job = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const require = createRequire(job.playwright);
const { chromium } = require('playwright');
const say = (line) => writeSync(1, `${JSON.stringify(line)}\n`);
const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });
const FLAGS = ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb', '--disable-extensions', '--disable-background-networking', '--disable-component-update',
  '--renderer-process-limit=2', '--disable-features=IsolateOrigins,site-per-process,Translate,BackForwardCache', '--disable-site-isolation-trials', '--mute-audio', '--js-flags=--max-old-space-size=768'];

const errors = [];
const note = (text) => { if (errors.length < 20) errors.push(String(text).slice(0, 300)); };
let browser = null;
let page = null;
let hello = null;
let first = true;

function helper() {
  let seq = 0;
  let nonce = '';
  let origin = '';
  const waits = new Map();
  window.events = [];
  const frame = document.querySelector('iframe');
  addEventListener('message', (e) => {
    if (e.source !== frame.contentWindow || e.origin !== origin || e.data?.formbench !== 1) return;
    if (e.data.id) { waits.get(e.data.id)?.(e.data); waits.delete(e.data.id); } else window.events.push(e.data);
  });
  window.call = (method, params = {}, wait = 30000) => new Promise((done) => {
    const id = `c${++seq}`;
    const timer = setTimeout(() => { waits.delete(id); done({ error: { code: 0, message: 'no answer' } }); }, wait);
    waits.set(id, (m) => { clearTimeout(timer); done(m); });
    try { frame.contentWindow.postMessage({ formbench: 1, id, method, params, nonce }, origin); } catch { return; }
  });
  window.openApp = async (address, wait) => {
    frame.onload = null;
    frame.src = 'about:blank';
    await new Promise((done) => setTimeout(done, 80));
    nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    origin = new URL(address).origin;
    window.events = [];
    const loaded = new Promise((done) => { frame.onload = done; setTimeout(done, wait); });
    frame.contentWindow.name = `formbench=${nonce}`;
    frame.src = `${address}${address.includes('#') ? '&' : '#'}formbench=${nonce}`;
    await loaded;
    for (const end = Date.now() + 15000; Date.now() < end;) {
      const m = await window.call('guide.hello', {}, 1000);
      if (m.result) return m.result;
    }
    return null;
  };
}

function quiet([need, wait, settle]) {
  return new Promise((done) => {
    let last = performance.now();
    const start = last;
    const watch = new MutationObserver(() => { last = performance.now(); });
    watch.observe(document.documentElement, { subtree: true, childList: true });
    const timer = setInterval(() => {
      const now = performance.now();
      let ready = true;
      try { ready = !need || Boolean(document.querySelector(need)); } catch { ready = true; }
      if ((ready && document.readyState === 'complete' && now - start > settle && now - last > 400) || now - start > wait) { clearInterval(timer); watch.disconnect(); done(ready); }
    }, 100);
  });
}

async function launch() {
  if (browser) await browser.close().catch(() => undefined);
  browser = await chromium.launch({ executablePath: job.chrome, headless: true, args: FLAGS, timeout: 120000 });
  const context = await browser.newContext({ viewport: { width: job.width, height: job.height }, colorScheme: job.scheme });
  context.setDefaultTimeout(60000);
  page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') note(m.text()); });
  page.on('pageerror', note);
  await page.goto(job.parent, { timeout: 60000 });
  await page.evaluate(helper);
  first = true;
  hello = null;
}

const call = (method, params, wait) => page.evaluate(([m, p, w]) => window.call(m, p, w), [method, params, wait]);
const child = () => page.frames().find((f) => f !== page.mainFrame());

async function enter() {
  const got = await page.evaluate(([a, w]) => window.openApp(a, w), [first ? job.address : job.base, 60000]);
  first = false;
  if (!got) return null;
  await child().evaluate(quiet, [job.ready, 45000, job.settle]);
  const own = await call('bench.hello', {}, 1000);
  return { ...got, own: own.result ?? null };
}

async function pressRing() {
  const hit = await child().evaluate(() => {
    const ring = document.querySelector('formbench-guide')?.shadowRoot?.querySelector('.ring');
    if (!ring || ring.hidden) return null;
    const b = ring.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  if (!hit) return '';
  await page.evaluate(() => { window.events = []; });
  await page.mouse.click(hit.x, hit.y);
  for (let i = 0; i < 20; i++) {
    await pause(150);
    const how = await page.evaluate(() => window.events.find((e) => e.event === 'guide.done')?.data.how ?? '');
    if (how) return how;
  }
  return '';
}

async function run(row) {
  if (!hello || !job.keep) {
    hello = await enter();
    if (!hello) return null;
    say({ hello });
    for (const s of job.before) await call('guide.step', { step: s, n: 1, of: 1, title: 'Before', wait: job.wait });
  }
  const steps = row.guide.steps;
  if (page.viewportSize().width !== job.width) await page.setViewportSize({ width: job.width, height: job.height });
  const out = [];
  let acted = true;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    let own = null;
    if (hello.own && typeof step.find?.target === 'string') {
      own = await call('ui.highlight', { target: step.find.target, label: row.title }, 6000);
      await call('ui.highlight', { clear: true }, 3000);
    }
    const from = Date.now();
    const ask = () => call('guide.step', { step, n: i + 1, of: steps.length, title: row.title, wait: acted ? job.wait : 1500 });
    let got = await ask();
    for (let wide = 0; wide < 3 && got.result?.kind === 'outside' && page.viewportSize().width < 2200; wide++) {
      await page.setViewportSize({ width: Math.min(2200, page.viewportSize().width + got.result.need * 2), height: job.height });
      await pause(400);
      got = await ask();
    }
    const ms = Date.now() - from;
    const r = got.result ?? { shown: false, reason: got.error?.message ?? 'no answer', kind: 'error' };
    const dead = r.kind === 'disabled' && !step.find?.menu;
    if (dead) r.found = `${r.found} (switched off now)`;
    const line = { n: i + 1, do: step.do, state: r.shown || dead ? 'resolved' :r.kind !== 'error' && !acted ? 'waits' : 'lost', found: r.found ?? '', opened: r.opened ?? '', reason: r.shown ? '' : `${r.reason}${r.at ? ` [${r.at}]` : ''}`, ms };
    if (own?.error) line.own = own.error.message;
    if (page.viewportSize().width > job.width) line.found += ` (the window was made ${page.viewportSize().width} wide for it)`;
    if (job.shots) {
      await pause(150);
      await page.screenshot({ path: `${job.shots}/${row.id}-${i + 1}.png`, animations: 'disabled' });
    }
    if (step.do === 'act') {
      acted = false;
      if (job.act && r.shown && !step.done?.manual && !step.done?.command) {
        line.done = await pressRing();
        acted = Boolean(line.done);
        await pause(500);
      }
    }
    out.push(line);
  }
  await call('guide.clear', {}, 3000);
  const lost = out.filter((s) => s.state === 'lost').length;
  const waits = out.filter((s) => s.state === 'waits').length;
  return { row: row.id, verdict: lost ? 'failed' : waits ? 'partly' : 'run', steps: out };
}

let code = 0;
try {
  await launch();
  for (const row of job.rows) {
    let result = null;
    for (let turn = 1; turn <= 3 && !result; turn++) {
      try {
        result = await run(row);
        if (!result) break;
      } catch (err) {
        note(err?.message ?? err);
        say({ again: `The browser stopped during ${row.id} (${String(err?.message ?? err).split('\n')[0]}); starting it again.` });
        await pause(3000 * turn);
        await launch();
      }
    }
    if (!result) { say({ fatal: `${row.id}: the guide script did not start in this app, or the browser kept stopping.`, errors }); code = 1; break; }
    say(result);
  }
} catch (err) {
  say({ fatal: String(err?.message ?? err).split('\n')[0], errors });
  code = 1;
}
say({ end: true, errors });
await browser?.close().catch(() => undefined);
process.exit(code);

import { has, render } from '../../app/registry';
import type { Observed, SuggestionDTO } from '../../engine/types';
import { busy, h, keyed, setAttr, setCoded, setText, show, toggle } from '../../ui/dom';
import { segmented, textArea } from '../../ui/fields';
import { icon } from '../../ui/icons';
import { toast } from '../../ui/overlay';
import type { Jot, JotPatch } from '../testing/jots';
import { suggestField, suggestionBox } from '../testing/suggest';
import type { StageBridge } from './bridge';
import { makeShotPicker } from './shot';
import type { CommandRan, GuideEvent, GuideShown, GuideStep, StageRow } from './types';

const MOVE_ON = 750;
const STEP_WAIT = 12000;
const ELSEWHERE_WAIT = 700;
const WIDEN_WAIT = 400;
const HERE = new Set(['disabled', 'asked', 'outside', 'start']);
const LABELS: Record<Observed, string> = { works: 'Works', partial: 'Partial', broken: 'Broken', missing: 'Missing', skip: 'Skip' };
const OUTCOMES = (Object.keys(LABELS) as Observed[]).filter((value) => value !== 'skip').map((value) => ({ value, label: LABELS[value] }));
const DOES: Record<GuideStep['do'], string> = { open: 'Opens for you', act: 'Your turn', look: 'Look' };

export interface WalkResult {
  row: StageRow;
  observed: Observed;
  shot: File | null;
  guided: boolean;
  commandSeen: boolean;
}

export interface WalkHost {
  name(): string;
  rows(): StageRow[];
  recorded(): Map<string, Observed>;
  category(row: StageRow): string;
  asks(row: StageRow): boolean;
  jot(row: string): Jot;
  jotted(row: string, patch: JotPatch): void;
  suggested(): { feature: string; suggestion: SuggestionDTO }[];
  bridge(): { bridge: StageBridge; own: boolean } | null;
  outside(): boolean;
  place(): string;
  scale(): number;
  widen(by: number): boolean;
  narrow(): void;
  reload(): void;
  chosen(row: string): void;
  record(result: WalkResult): Promise<void>;
  finish(): Promise<number>;
  fresh(): void;
  changed(): void;
}

export interface Walk {
  el: HTMLElement;
  readonly on: boolean;
  start(row?: string): void;
  stop(): void;
  refill(): void;
  connected(): void;
  guide(e: GuideEvent): void;
  ran(ran: CommandRan, trusted: boolean): void;
  paste(data: DataTransfer | null): boolean;
}

interface StepView {
  i: number;
  tag: string;
  text: string;
  state: 'done' | 'now' | 'next';
}

function stepsOf(row: StageRow): GuideStep[] {
  return row.probe?.guide?.steps?.filter((s) => s && s.find && DOES[s.do]) ?? [];
}

function byHand(step: GuideStep): string {
  const place = step.find.menu?.join(', ') ?? (step.find.role ? step.find.name : undefined) ?? step.find.text ?? '';
  return step.do === 'look' || !place ? step.say : `${place}: ${step.say}`;
}

function yourTurn(step: GuideStep): string {
  return step.done?.manual ? 'Do this in the app, then press Next.' : 'Do this in the app. FormBench goes on when it sees you did.';
}

export function makeWalk(host: WalkHost): Walk {
  let on = false;
  let row: StageRow | null = null;
  let steps: GuideStep[] = [];
  let at = 0;
  let turn = 0;
  let timer = 0;
  let pointed = false;
  let acted = false;
  let commandSeen = false;
  let fresh = false;
  let ahead = false;
  let outcome: Observed | '' = '';
  let saving = false;
  let ended = 0;
  let finished = false;

  const place = h('span', { class: 'fb-walk-place', text: '' });
  const jump = h('select', { class: 'input select fb-walk-jump', 'aria-label': 'Go to a check' });
  const leave = h('button', { class: 'icon-btn fb-walk-leave', type: 'button', 'aria-label': 'All checks', title: 'Back to the list of all checks' }, icon('list', 's'));
  const title = h('h3', { class: 'fb-walk-title', text: '' });
  const meta = h('p', { class: 'fb-stage-meta', text: '' });
  const list = h('ol', { class: 'fb-walk-steps' });
  const status = h('p', { class: 'fb-walk-status', role: 'status', text: '' });
  const afresh = h('button', { class: 'btn btn-small fb-walk-afresh', type: 'button', title: 'Loads the app\'s window again and points at this step from its first screen', 'data-off': '' }, icon('refresh', 's'), 'Reload the app');
  const back = h('button', { class: 'btn btn-small', type: 'button' }, icon('chevron-left', 's'), 'Back');
  const again = h('button', { class: 'btn btn-small', type: 'button' }, icon('refresh', 's'), 'Point again');
  const next = h('button', { class: 'btn btn-small', type: 'button' }, 'Next', icon('chevron-right', 's'));
  const ideaBtn = h('button', { class: 'btn btn-small fb-walk-idea-btn', type: 'button', 'aria-expanded': 'false', title: 'How it should work, a setting that should exist, a wrong grade or an unclear check' }, icon('idea', 's'), 'Suggest');
  const idea = suggestField((suggestion) => {
    if (row) host.jotted(row.id, { suggestion });
    toggle(ideaBtn, 'has-note', Boolean(suggestion.text.trim()));
  }, 'this check');
  const ideaBox = h('div', { class: 'fb-walk-idea', hidden: true }, idea.el);
  const openIdea = (on: boolean): void => {
    show(ideaBox, on);
    setAttr(ideaBtn, 'aria-expanded', String(on));
  };
  ideaBtn.addEventListener('click', () => {
    const on = Boolean(ideaBox.hidden);
    openIdea(on);
    if (on) idea.text.focus({ preventScroll: true });
  });
  const about = h('div', { class: 'fb-walk-about' }, h('div', { class: 'fb-walk-line' }, place, meta, ideaBtn), title, ideaBox);
  const work = h('div', { class: 'fb-walk-work' }, list);
  const early = h('button', { class: 'btn btn-small fb-walk-early', type: 'button' }, icon('check', 's'), 'Say what you saw now');
  const steer = h('div', { class: 'fb-walk-steer' }, h('div', { class: 'fb-walk-say' }, status, afresh), h('div', { class: 'fb-walk-nav' }, back, again, next), early);

  const seg = segmented<Observed | ''>(OUTCOMES, '', (v) => { outcome = v; paintSave(); }, 'What you saw');
  const note = textArea({ rows: 2, maxLength: 1000, placeholder: 'What you did and what happened' });
  note.setAttribute('aria-label', 'Note');
  note.addEventListener('input', () => { if (row) host.jotted(row.id, { note: note.value }); });
  const shot = makeShotPicker((message) => toast(message, 'fault'));
  const skip = h('button', { class: 'btn', type: 'button' }, 'Skip check');
  const save = h('button', { class: 'btn btn-primary', type: 'button', disabled: true }, icon('check', 's'), h('span', { text: 'Record and go on' }));
  const toSteps = h('button', { class: 'btn btn-small', type: 'button' }, icon('chevron-left', 's'), 'Back to the steps');
  const lead = h('p', { class: 'fb-walk-lead', text: '' });
  const still = h('button', { class: 'btn btn-small', type: 'button' }, icon('check', 's'), h('span', { text: 'Yes, still missing' }));
  const orSaw = h('div', { class: 'fb-walk-still', hidden: true }, still, h('span', { text: 'or say what you saw' }));
  const answer = h('section', { class: 'fb-walk-answer', 'aria-label': 'What you saw', hidden: true },
    h('div', { class: 'fb-walk-ask' }, h('span', { class: 'eyebrow', text: 'What did you see?' }), toSteps), lead, orSaw, seg.el, h('div', { class: 'fb-walk-notes' }, note, shot.el), h('div',{ class: 'fb-walk-save' }, skip, save));

  const endTitle = h('h3', { class: 'fb-walk-title', text: '' });
  const endText = h('p', { class: 'fb-walk-end-text', text: '' });
  const endFinish = h('button', { class: 'btn btn-primary', type: 'button' }, icon('check', 's'), 'Finish this benchmark');
  const endBack = h('button', { class: 'btn', type: 'button' }, 'Back to the checks');
  const endSlot = h('div', { class: 'fb-walk-submit' });
  const endSaidTitle = h('span', { class: 'eyebrow', text: '' });
  const endSaidList = h('div', { class: 'fb-walk-said-list' });
  const endSaid = h('div', { class: 'fb-walk-said', hidden: true }, endSaidTitle, endSaidList);
  const end = h('section', { class: 'fb-walk-end', hidden: true }, endTitle, endText, endSaid, h('div', { class: 'fb-walk-save' }, endBack, endFinish), endSlot);
  const run = h('div', { class: 'fb-walk-run' }, about, work, steer, answer);
  const wrap = h('button', { class: 'btn btn-small', type: 'button' }, icon('check', 's'), 'Finish');
  const el = h('section', { class: 'fb-walk', 'aria-label': 'Guided benchmark', hidden: true },
    h('header', { class: 'fb-walk-head' }, jump, h('div', { class: 'fb-walk-acts' }, leave, wrap)), run, end);

  const live = (): boolean => on && row !== null && !finished && end.hidden === true;
  const bridge = (): StageBridge | null => host.bridge()?.bridge ?? null;

  function paintSteps(): void {
    const outside = host.outside();
    const views: StepView[] = steps.length
      ? steps.map((s, i) => ({ i, tag: outside && s.do === 'open' ? 'Open' : DOES[s.do], text: outside ? byHand(s) : s.say, state: i < at ? 'done' : i === at ? 'now' : 'next' }))
      : row && host.asks(row) ? [{ i: 0, tag: 'Look', text: `The official grade says ${host.name()} does not have this. Look for it where you would expect it.`, state: 'now' }] : [
        { i: 0, tag: 'Do', text: row?.probe?.steps || 'No steps are written for this check. Try the feature its name says.', state: 'now' },
        { i: 1, tag: 'Look', text: row?.probe?.expect || 'It works as its name says.', state: 'next' },
      ];
    const fillStep = (li: HTMLElement, v: StepView): void => {
      setAttr(li, 'data-state', v.state);
      setAttr(li, 'aria-current', v.state === 'now' && steps.length ? 'step' : null);
      setText(li.children[0], v.i + 1);
      setText(li.children[1].children[0], v.tag);
      setCoded(li.children[1].children[1], v.text);
    };
    keyed(list, views, {
      key: (v) => `${row?.id}|${v.i}`,
      create: (v) => {
        const li = h('li', { class: 'fb-walk-step' }, h('span', { class: 'fb-walk-n', 'aria-hidden': 'true' }), h('span', { class: 'fb-walk-words' }, h('b'), h('span')));
        fillStep(li, v);
        return li;
      },
      update: fillStep,
    });
    const now = steps.length ? list.children[Math.min(at, steps.length - 1)] as HTMLElement | undefined : undefined;
    if (now) {
      const seenAt = work.getBoundingClientRect();
      const box = now.getBoundingClientRect();
      if (at === 0) work.scrollTop = 0;
      else if (box.top < seenAt.top + 8) work.scrollTop += box.top - seenAt.top - 8;
      else if (box.bottom > seenAt.bottom - 8) work.scrollTop += box.bottom - seenAt.bottom + 8;
    }
    back.disabled = at <= 0;
    again.disabled = !bridge();
  }

  function paintFoot(): void {
    const answering = ahead || at >= steps.length;
    show(steer, !answering);
    show(answer, answering);
    show(toSteps, steps.length > 0);
    show(lead, !steps.length);
    show(orSaw, Boolean(row && host.asks(row)));
  }

  function paintSave(): void {
    still.disabled = saving;
    save.disabled = saving || !outcome;
    skip.disabled = saving;
  }

  function paintJump(): void {
    const rec = host.recorded();
    const rows = host.rows();
    const words = (r: StageRow, i: number): string => {
      const got = rec.get(r.id);
      return `${i + 1}. ${r.feature}${got ? ` · ${LABELS[got]}` : ''}`;
    };
    keyed(jump, rows.map((r, i) => ({ r, i })), {
      key: (x) => x.r.id,
      create: (x) => h('option', { value: x.r.id, text: words(x.r, x.i) }),
      update: (o, x) => setText(o, words(x.r, x.i)),
    });
    if (row && jump.value !== row.id) jump.value = row.id;
    jump.disabled = finished;
    wrap.disabled = !end.hidden;
    const index = rows.findIndex((r) => r.id === row?.id);
    const done = rows.filter((r) => rec.has(r.id)).length;
    setText(place, !end.hidden ? `${done} of ${rows.length} recorded` : `Check ${index + 1} of ${rows.length}`);
  }

  function tell(text: string, tone: 'warn' | 'good' | '' = ''): void {
    setText(status, text);
    setAttr(status, 'data-tone', tone || null);
    const stuck = tone === 'warn' && bridge() !== null;
    setAttr(afresh, 'data-off', stuck ? null : '');
    afresh.disabled = !stuck;
  }

  function clearGuide(): void {
    void bridge()?.call('guide.clear').catch(() => undefined);
  }

  async function play(isBack = false): Promise<void> {
    window.clearTimeout(timer);
    const mine = ++turn;
    acted = false;
    paintFoot();
    paintSteps();
    if (!row) return;
    if (at >= steps.length) {
      clearGuide();
      tell('');
      if (!steps.length) setText(lead, host.asks(row) ? 'Is it still missing in this version?' : host.outside() ? `Do this in ${host.place()}, then say what you saw.` : 'This check has no guide. Follow the steps above.');
      return;
    }
    const step = steps[at];
    const link = host.bridge();
    if (!link) {
      tell(host.outside() ? `Do this in ${host.place()}, then press Next.` : `Waiting for ${host.name()}'s window. The guide points as soon as it answers.`);
      return;
    }
    tell(step.do === 'open' ? 'Opening it.' : 'Finding it.');
    const elsewhere = at === 0 && !isBack && !fresh;
    const params = { step, n: at + 1, of: steps.length, title: row.feature, back: isBack, enlarge: 1 / host.scale(), ...(elsewhere ? { wait: ELSEWHERE_WAIT } : {}) };
    try {
      if (link.own && step.find.target) {
        await link.bridge.call('ui.highlight', { target: step.find.target, label: row.feature }).catch(() => undefined);
        await link.bridge.call('ui.highlight', { clear: true }).catch(() => undefined);
        if (mine !== turn) return;
      }
      const got = await link.bridge.call<GuideShown>('guide.step', params, STEP_WAIT);
      if (mine !== turn) return;
      if (got.shown) {
        pointed = true;
        tell(step.do === 'act' ? yourTurn(step) : step.do === 'open' ? 'Opened. Press Next to go on.' : 'Ringed in the app. Press Next when you have looked.');
      } else if (got.kind === 'outside' && host.widen((got.need ?? 0) * 2)) {
        tell(`Making ${host.name()}'s window wider to reach it.`);
        timer = window.setTimeout(() => { if (mine === turn) void play(isBack); }, WIDEN_WAIT);
      } else if (elsewhere && !HERE.has(got.kind ?? '')) {
        fresh = true;
        tell(`This check begins on ${host.name()}'s first screen. Opening it again.`);
        host.reload();
      } else tell(got.reason || 'The guide could not find it. You can still do the step by hand.', 'warn');
    } catch {
      if (mine === turn) tell('The app did not answer the guide. Follow the step by hand, or press Point again.', 'warn');
    }
  }

  function go(by: 1 | -1): void {
    if (!live()) return;
    const to = Math.min(Math.max(at + by, 0), steps.length);
    if (to === at) return;
    at = to;
    void play(by < 0);
  }

  function seen(): void {
    if (!live()) return;
    tell('Seen. Moving on.', 'good');
    window.clearTimeout(timer);
    const from = at;
    timer = window.setTimeout(() => {
      if (live() && at === from) go(1);
    }, MOVE_ON);
  }

  function fillJot(): void {
    if (!row) return;
    const jot = host.jot(row.id);
    const said = Boolean(jot.suggestion.text.trim());
    if (note.value !== jot.note) note.value = jot.note;
    idea.set(jot.suggestion);
    openIdea(said);
    toggle(ideaBtn, 'has-note', said);
  }

  function open(id: string): void {
    const found = host.rows().find((r) => r.id === id);
    if (!found) return;
    show(end, false);
    show(run, true);
    host.narrow();
    row = found;
    steps = stepsOf(found);
    at = 0;
    pointed = false;
    commandSeen = false;
    fresh = false;
    ahead = false;
    const before = host.recorded().get(id);
    outcome = before && before !== 'skip' ? before : '';
    seg.set(outcome);
    fillJot();
    shot.clear();
    setText(title, found.feature);
    setAttr(title, 'title', found.feature);
    setText(meta, host.category(found));
    setAttr(meta, 'title', [host.category(found), found.id].filter(Boolean).join(' · '));
    paintSave();
    paintJump();
    host.chosen(id);
    work.scrollTop = 0;
    void play();
  }

  function onward(): void {
    const rows = host.rows();
    const rec = host.recorded();
    const from = rows.findIndex((r) => r.id === row?.id);
    const rest = [...rows.slice(from + 1), ...rows.slice(0, from + 1)];
    const to = rest.find((r) => !rec.has(r.id));
    if (to) open(to.id);
    else close();
  }

  function close(): void {
    turn++;
    window.clearTimeout(timer);
    clearGuide();
    const rows = host.rows();
    const rec = host.recorded();
    const done = rows.filter((r) => rec.has(r.id)).length;
    const tried = rows.filter((r) => rec.has(r.id) && rec.get(r.id) !== 'skip').length;
    show(run, false);
    show(end, true);
    setText(endTitle, done === rows.length ? 'Every check is recorded' : `${done} of ${rows.length} checks recorded`);
    setText(endText, finished ? 'This benchmark is finished and kept on this computer.'
      : tried ? `You tried ${tried} ${tried === 1 ? 'check' : 'checks'} in ${host.name()}. Finish closes this benchmark; you can then look at it and choose to submit it. Nothing is sent by finishing.`
        : 'Record at least one check before you finish.');
    const said = finished ? [] : host.suggested();
    setText(endSaidTitle, `Your ${said.length === 1 ? 'suggestion' : `${said.length} suggestions`}`);
    endSaidList.replaceChildren(...said.map((s) => h('div', null, h('strong', { text: s.feature }), suggestionBox(s.suggestion))));
    show(endSaid, said.length > 0);
    show(endFinish, !finished);
    endFinish.disabled = !tried;
    setText(endBack, finished ? 'Start another' : 'Back to the checks');
    if (finished && ended && has('submitBenchmark') && endSlot.dataset.session !== String(ended)) {
      endSlot.dataset.session = String(ended);
      endSlot.replaceChildren(render('submitBenchmark', ended));
    }
    show(endSlot, finished && has('submitBenchmark'));
    paintJump();
  }

  async function put(observed: Observed): Promise<void> {
    if (!row || saving) return;
    saving = true;
    paintSave();
    const result: WalkResult = { row, observed, shot: observed === 'skip' ? null : shot.file(), guided: pointed, commandSeen };
    try {
      await host.record(result);
      saving = false;
      host.changed();
      if (on) onward();
    } catch (err) {
      saving = false;
      toast((err as Error).message, 'fault');
    }
    paintSave();
  }

  save.addEventListener('click', () => { if (outcome) void busy(save, () => put(outcome as Observed)).finally(paintSave); });
  still.addEventListener('click', () => { void busy(still, () => put('missing')).finally(paintSave); });
  skip.addEventListener('click', () => { void busy(skip, () => put('skip')).finally(paintSave); });
  next.addEventListener('click', () => go(1));
  back.addEventListener('click', () => go(-1));
  again.addEventListener('click', () => { void play(); });
  early.addEventListener('click', () => {
    ahead = true;
    paintFoot();
    paintSteps();
    seg.el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  });
  toSteps.addEventListener('click', () => {
    ahead = false;
    if (at >= steps.length) at = steps.length - 1;
    void play(true);
  });
  afresh.addEventListener('click', () => {
    at = 0;
    paintSteps();
    tell(`Loading ${host.name()} again.`);
    host.reload();
  });
  jump.addEventListener('change', () => open(jump.value));
  leave.addEventListener('click', () => { stop(); host.changed(); });
  wrap.addEventListener('click', close);
  endBack.addEventListener('click', () => {
    if (finished) { finished = false; ended = 0; host.fresh(); host.changed(); }
    const rec = host.recorded();
    const rows = host.rows();
    open((rows.find((r) => !rec.has(r.id)) ?? rows[0])?.id ?? '');
  });
  endFinish.addEventListener('click', () => {
    void busy(endFinish, async () => {
      try {
        ended = await host.finish();
        finished = true;
        close();
        host.changed();
      } catch (err) {
        toast((err as Error).message, 'fault');
      }
    });
  });

  function stop(): void {
    if (!on) return;
    if (finished) {
      finished = false;
      ended = 0;
      host.fresh();
    }
    on = false;
    turn++;
    window.clearTimeout(timer);
    clearGuide();
    host.narrow();
    show(el, false);
  }

  return {
    el,
    get on() {
      return on;
    },
    start(id) {
      const rows = host.rows();
      if (!rows.length) return;
      on = true;
      finished = false;
      ended = 0;
      show(el, true);
      if (host.bridge()?.own) void bridge()?.call('ui.highlight', { clear: true }).catch(() => undefined);
      const rec = host.recorded();
      open(id ?? (rows.find((r) => !rec.has(r.id)) ?? rows[0]).id);
    },
    stop,
    refill() {
      if (!live() || !row) return;
      if (!host.rows().some((r) => r.id === row?.id)) return;
      fillJot();
      paintJump();
    },
    connected() {
      if (!live() || (steps.length && at >= steps.length)) return;
      fresh = true;
      at = 0;
      void play();
    },
    guide(e) {
      if (!live() || e.n !== at + 1) return;
      if (e.name === 'guide.next') go(1);
      else if (e.name === 'guide.back') go(-1);
      else if (e.name === 'guide.done') seen();
      else if (e.name === 'guide.acted') acted = true;
      else if (e.name === 'guide.found') { pointed = true; tell(steps[at]?.do === 'act' ? yourTurn(steps[at]) : steps[at]?.do === 'open' ? 'Opened. Press Next to go on.' : 'Ringed in the app. Press Next when you have looked.'); }
      else if (e.name === 'guide.lost') tell(e.reason, 'warn');
      else if (e.name === 'guide.close') tell('The card in the app is closed. Press Point again to bring it back.');
    },
    ran(ran, trusted) {
      if (!live() || !ran.ok || !row) return;
      if (!trusted && !acted) return;
      const step = steps[at];
      if ((row.probe?.commands ?? []).includes(ran.command) || step?.done?.command === ran.command) commandSeen = true;
      if (step?.do !== 'act' || step.done?.command !== ran.command) return;
      void bridge()?.call('guide.seen').catch(() => undefined);
      seen();
    },
    paste(data) {
      if (!live() || !shot.take(data)) return false;
      ahead = true;
      paintFoot();
      return true;
    },
  };
}

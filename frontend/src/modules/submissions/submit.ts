import { onAndroid, saveSheet } from '../../app/android';
import { provide } from '../../app/registry';
import { cmd, EngineError } from '../../engine/client';
import { me, onMe } from '../../engine/session';
import { observedPill } from '../../ui/badges';
import { busy, h, keyed, setAttr, setText, show, toggle } from '../../ui/dom';
import { checkbox, field, textInput } from '../../ui/fields';
import { dateTime, num, plural } from '../../ui/format';
import { icon } from '../../ui/icons';
import { scopeText } from '../testing/scope';
import { suggestionBox } from '../testing/suggest';
import { said, seenTags, setThumb, shownSystem, size, smallerCopy, systemText, thumb, webLink } from './parts';
import type { ExportDTO, PreviewDTO, PreviewRow, SentDTO } from './types';

const NAME_KEY = 'formbench-submit-name';
const GITHUB_KEY = 'formbench-submit-github';
const PICTURE_ROOM = 5.6 * 1048576;

type Part = 'rows' | 'notes' | 'suggestions' | 'pictures';

interface RowNode {
  el: HTMLElement;
  boxes: Record<Part, HTMLInputElement>;
  ideaWrap: HTMLElement;
  note: HTMLElement;
  noteWrap: HTMLElement;
  noteHint: HTMLElement;
  picWrap: HTMLElement;
  pic: HTMLButtonElement;
  picHint: HTMLElement;
}

function remembered(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function remember(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    return;
  }
}

const same = (typed: string, login: string): boolean => typed.trim().replace(/^@/, '').toLowerCase() === login.toLowerCase();

function fact(label: string): { el: HTMLElement; value: HTMLElement } {
  const value = h('dd', { text: '\u00a0' });
  return { el: h('div', { class: 'sb-fact' }, h('dt', { text: label }), value), value };
}

const TROUBLE: Record<string, string> = {
  type: 'This picture is not PNG, JPEG or WebP, so a copy is needed.',
  size: 'This picture is too large, so a smaller copy is needed.',
  details: 'This picture holds hidden details, such as a camera or a place, so a clean copy is needed.',
  gone: 'This picture is no longer on this computer. Leave it out.',
};

function submitBenchmark(sessionId: number): HTMLElement {
  const leave: Record<Part, Set<string>> = { rows: new Set(), notes: new Set(), suggestions: new Set(), pictures: new Set() };
  const copies: Record<string, number> = {};
  const failed = new Set<string>();
  const nodes = new Map<string, RowNode>();
  let preview: PreviewDTO | null = null;
  let seq = 0;
  let timer = 0;
  let working = false;

  const params = (): Record<string, unknown> => ({
    session: sessionId, copies, leave_out: { rows: [...leave.rows], notes: [...leave.notes], suggestions: [...leave.suggestions], pictures: [...leave.pictures] },
  });

  const title = h('h2', { class: 'section-title', text: 'Submit this benchmark' });
  const lede = h('p', { class: 'sb-lede', text: 'Send what you saw to formai.tools. Nothing leaves this computer until you press Submit.' });
  const steps = h('ol', { class: 'sb-steps' },
    h('li', null, h('strong', { text: 'Straight away: ' }), 'the page shows the app, your system, which checks you set out to test and each outcome, from "A tester", marked as awaiting review.'),
    h('li', null, h('strong', { text: 'Until it is verified: ' }), 'your name, notes, suggestions, pictures and GitHub name stay hidden.'),
    h('li', null, h('strong', { text: 'After the review: ' }), 'nodemode-ai or gbarnai verifies it, and it gets the Verified badge with your name, notes, suggestions and pictures, or turns it down, and it leaves the page.'));
  const facts = { app: fact('App'), scope: fact('Checks'), system: fact('System'), tested: fact('Tested'), data: fact('Parity data'), size: fact('File size') };
  const count = h('span', { class: 'sb-count', role: 'status', text: '\u00a0' });
  const noNotes = h('button', { class: 'link-btn', type: 'button', text: 'Leave out all notes' });
  const noIdeas = h('button', { class: 'link-btn', type: 'button', text: 'Leave out all suggestions' });
  const noPictures = h('button', { class: 'link-btn', type: 'button', text: 'Leave out all pictures' });
  const list = h('div', { class: 'sb-rows', role: 'list', 'aria-label': 'What will be sent', tabindex: '0' });
  const name = textInput({ value: remembered(NAME_KEY), maxLength: 40, required: true, placeholder: 'The name to show with the badge' });
  const github = textInput({ value: me()?.github_login ?? remembered(GITHUB_KEY), maxLength: 39, placeholder: 'Optional' });
  const githubHint = h('span', { text: '\u00a0' });
  const githubLink = h('a', { class: 'link-btn', href: '/settings?tab=github', text: 'Link GitHub to have it checked' });
  const send = h('button', { class: 'btn btn-primary', type: 'button', disabled: true }, icon('upload', 's'), h('span', { text: 'Submit to formai.tools' })) as HTMLButtonElement;
  const save = h('button', { class: 'btn', type: 'button', disabled: true }, icon('file', 's'), h('span', { text: 'Save the file' })) as HTMLButtonElement;
  const status = h('p', { class: 'sb-status', role: 'status' });
  const statusLink = h('p', { class: 'sb-status-link' });
  const form = h('div', { class: 'sb-body' },
    steps,
    h('dl', { class: 'sb-facts' }, facts.app.el, facts.scope.el, facts.system.el, facts.tested.el, facts.data.el, facts.size.el),
    h('div', { class: 'sb-list-head' }, count, h('span', { class: 'sb-all' }, noNotes, noIdeas, noPictures)),
    list,
    h('div', { class: 'sb-who' }, field('Your name', name, 'Shown only once it is verified.'),
      h('div', { class: 'sb-github' }, field('GitHub name', github), h('p', { class: 'field-hint' }, githubHint, ' ', githubLink))),
    h('div', { class: 'actions' }, send, save),
    status, statusLink);

  const sentPill = h('span', { class: 'pill', text: '\u00a0' });
  const sentText = h('p', { class: 'sb-lede' });
  const sentLink = webLink('', 'Open it on formai.tools');
  const check = h('button', { class: 'btn btn-small', type: 'button' }, icon('refresh', 's'), h('span', { text: 'Check the review' })) as HTMLButtonElement;
  const sentStatus = h('p', { class: 'sb-status', role: 'status' });
  const sent = h('div', { class: 'sb-body', hidden: true }, h('div', { class: 'actions' }, sentPill), sentText, h('div', { class: 'actions' }, sentLink, check), sentStatus);
  const root = h('section', { class: 'sb card', 'aria-label': 'Submit this benchmark' }, h('div', { class: 'sb-head' }, title, lede), form, sent);

  const tell = (node: HTMLElement, text: string, tone: '' | 'ok' | 'fault' = ''): void => {
    setText(node, text);
    setAttr(node, 'data-tone', tone || null);
  };

  const note = (href: string, before: string, label: string): void => {
    statusLink.replaceChildren(...(href ? [before, webLink(href, label)] : []));
  };

  const showSent = (s: SentDTO, fresh = false): void => {
    show(form, false);
    show(lede, false);
    show(sent, true);
    setText(title, 'This benchmark was submitted');
    setAttr(sentPill, 'data-status', s.status === 'verified' ? 'verified' : null);
    setText(sentPill, s.status === 'verified' ? 'Verified' : s.status === 'pending' ? 'Awaiting review' : 'Not on the page');
    const when = dateTime(s.sent_at);
    setText(sentText, s.status === 'verified' ? `You sent it on ${when}. A reviewer verified it, so it has the Verified badge, and your name, notes, suggestions and pictures are shown.`
      : s.status === 'pending' ? `${fresh ? 'Sent.' : `You sent it on ${when}.`} It is on the page as awaiting review, from "A tester". Your name, notes, suggestions, pictures and GitHub name stay hidden until nodemode-ai or gbarnai has verified it.`
        : `You sent it on ${when}, and it is no longer on the page: a reviewer turned it down, or it was removed. Your results are still on this computer.`);
    setAttr(sentLink, 'href', s.url);
    show(sentLink, s.status === 'pending' || s.status === 'verified');
  };

  const setLeave = (part: Part, row: string, out: boolean): void => {
    if (out) leave[part].add(row);
    else leave[part].delete(row);
  };

  const makeRow = (r: PreviewRow): HTMLElement => {
    const rowBox = checkbox(`Send the result for ${r.feature}`, true);
    const noteBox = checkbox('Send this note', true);
    const ideaBox = checkbox('Send this suggestion', true);
    const picBox = checkbox('Send this picture', true);
    rowBox.el.classList.add('sb-only-box');
    const noteText = h('p', { class: 'sb-note' });
    const noteHint = h('span', { class: 'sb-hint' });
    const noteWrap = h('div', { class: 'sb-part' }, noteText, h('div', { class: 'sb-part-foot' }, noteBox.el, noteHint));
    const ideaWrap = h('div', { class: 'sb-part', hidden: !r.suggestion }, r.suggestion ? suggestionBox(r.suggestion) : null, h('div', { class: 'sb-part-foot' }, ideaBox.el));
    const pic = thumb(r.feature);
    const picHint = h('span', { class: 'sb-hint' });
    const picWrap = h('div', { class: 'sb-part sb-pic' }, pic, h('div', { class: 'sb-part-foot' }, picBox.el, picHint));
    const el = h('div', { class: 'sb-row', role: 'listitem' }, rowBox.el,
      h('div', { class: 'sb-row-main' },
        h('div', { class: 'sb-row-top' }, h('span', { class: 'sb-feature', text: r.feature }), observedPill(r.observed)),
        h('div', { class: 'sb-row-meta' }, h('code', { text: r.row }), seenTags(r.guided, r.command_seen), h('span', { class: 'sb-stays', text: r.known ? 'Stays on this computer' : 'Not in the parity release, so it stays here' })),
        noteWrap, ideaWrap, picWrap));
    const boxes: Record<Part, HTMLInputElement> = { rows: rowBox.input, notes: noteBox.input, suggestions: ideaBox.input, pictures: picBox.input };
    for (const part of ['rows', 'notes', 'suggestions', 'pictures'] as Part[]) {
      boxes[part].addEventListener('change', () => {
        setLeave(part, r.row, !boxes[part].checked);
        patchRow(r.row);
        ask();
      });
    }
    nodes.set(r.row, { el, boxes, ideaWrap, note: noteText, noteWrap, noteHint, picWrap, pic, picHint });
    return el;
  };

  const patchRow = (id: string): void => {
    const r = preview?.rows.find((x) => x.row === id);
    const n = nodes.get(id);
    if (!r || !n || !preview) return;
    const going = r.known && !leave.rows.has(id);
    n.boxes.rows.checked = going;
    n.boxes.rows.disabled = !r.known;
    n.boxes.notes.checked = !leave.notes.has(id);
    n.boxes.suggestions.checked = !leave.suggestions.has(id);
    n.boxes.pictures.checked = !leave.pictures.has(id);
    n.boxes.notes.disabled = !going;
    n.boxes.suggestions.disabled = !going;
    n.boxes.pictures.disabled = !going;
    toggle(n.el, 'is-out', !going);
    toggle(n.noteWrap, 'is-out', going && leave.notes.has(id));
    toggle(n.ideaWrap, 'is-out', going && leave.suggestions.has(id));
    toggle(n.picWrap, 'is-out', going && leave.pictures.has(id));
    show(n.noteWrap, Boolean(r.note));
    setText(n.note, r.note);
    setText(n.noteHint, r.note_length > preview.limits.note ? `Only the first ${num(preview.limits.note)} of ${num(r.note_length)} characters fit.` : '');
    show(n.picWrap, Boolean(r.picture));
    if (r.picture) {
      if (r.picture.trouble !== 'gone') setThumb(n.pic, r.picture.url);
      const more = r.picture.more ? ` ${plural(r.picture.more, 'more picture')} on this row stays here.`.replace('pictures on this row stays', 'pictures on this row stay') : '';
      setText(n.picHint, `${failed.has(id) ? 'No copy could be made, so leave this picture out.' : r.picture.trouble ? TROUBLE[r.picture.trouble] : `${size(r.picture.size)}${r.picture.copy ? ', a smaller copy without hidden details' : ''}.`}${more}`);
    }
  };

  const paint = (p: PreviewDTO): void => {
    preview = p;
    if (p.sent) {
      showSent(p.sent);
      return;
    }
    setText(facts.app.value, `${p.name} ${p.version}`);
    setText(facts.scope.value, p.scope ? `${scopeText(p.scope)}, ${num(p.scope.rows)} of ${num(p.scope.of)}` : 'Not known');
    const onPage = systemText(shownSystem(p.system));
    setText(facts.system.value, onPage === systemText(p.system) ? onPage : `${systemText(p.system)}. The page shows ${onPage}.`);
    setText(facts.tested.value, `${dateTime(p.finished_at)}${p.mode === 'agent' ? `, by ${[p.agent.client, p.agent.model].filter(Boolean).join(' ') || 'an agent'}` : ''}`);
    setText(facts.data.value, p.parity_release);
    setText(facts.size.value, p.bytes ? size(p.bytes) : 'Not ready');
    keyed(list, p.rows, { key: (r) => r.row, create: makeRow });
    for (const r of p.rows) patchRow(r.row);
    const going = p.rows.filter((r) => r.sent);
    const notes = going.filter((r) => r.note_sent).length;
    const pictures = going.filter((r) => r.picture?.sent).length;
    const ideas = going.filter((r) => r.suggestion_sent).length;
    setText(count, `${num(going.length)} of ${plural(p.rows.length, 'result')} will be sent, with ${plural(notes, 'note')}, ${plural(ideas, 'suggestion')} and ${plural(pictures, 'picture')}`);
    show(noNotes, p.rows.some((r) => r.note));
    show(noIdeas, p.rows.some((r) => r.suggestion));
    show(noPictures, p.rows.some((r) => r.picture));
    if (!working) {
      send.disabled = !p.ready;
      save.disabled = !p.ready;
      tell(status, p.problem ? p.problem.message : '', p.problem ? 'fault' : '');
    }
  };

  const load = async (): Promise<void> => {
    const mine = ++seq;
    try {
      const p = await cmd<PreviewDTO>('submissions.preview', params());
      if (mine === seq) paint(p);
    } catch (err) {
      if (mine !== seq) return;
      send.disabled = true;
      save.disabled = true;
      tell(status, said(err), 'fault');
    }
  };

  const ask = (): void => {
    window.clearTimeout(timer);
    send.disabled = true;
    save.disabled = true;
    timer = window.setTimeout(() => void load(), 120);
  };

  const makeCopies = async (): Promise<void> => {
    if (!preview || preview.sent) return;
    const pictures = preview.rows.filter((r) => r.sent && r.picture && r.picture.trouble !== 'gone');
    const target = Math.min(preview.limits.picture_bytes, Math.floor(PICTURE_ROOM / Math.max(1, Math.min(pictures.length, preview.limits.pictures))));
    const todo = pictures.filter((r) => r.picture && (r.picture.trouble || r.picture.size > target));
    if (!todo.length) return;
    working = true;
    send.disabled = true;
    save.disabled = true;
    tell(status, `Making smaller copies of ${plural(todo.length, 'picture')}. The originals are not changed.`);
    for (const r of todo) {
      if (!r.picture) continue;
      try {
        copies[r.row] = await smallerCopy(r.picture.url, target);
      } catch {
        failed.add(r.row);
        leave.pictures.add(r.row);
      }
    }
    working = false;
    await load();
  };

  let linkedAs = me()?.github_login ?? '';
  const paintGithub = (): void => {
    const now = me()?.github_login ?? '';
    if (now !== linkedAs && (!github.value.trim() || same(github.value, linkedAs) || now)) github.value = now;
    linkedAs = now;
    const checked = Boolean(now) && same(github.value, now);
    setText(githubHint, checked ? 'Linked. Marked as checked when you press Submit. Leave it empty to send without it.' : 'Shown beside your name once it is verified, marked as not checked.');
    show(githubLink, !now);
  };
  github.addEventListener('input', paintGithub);
  onMe(paintGithub);
  paintGithub();

  const who = (): { name: string; github?: string } | null => {
    const typed = name.value.trim();
    if (!typed) {
      tell(status, 'Type your name first. The page shows it once the benchmark is verified.', 'fault');
      name.focus();
      return null;
    }
    remember(NAME_KEY, typed);
    remember(GITHUB_KEY, github.value.trim());
    return { name: typed, github: github.value.trim() || undefined };
  };

  const act = async (button: HTMLButtonElement, doing: string, work: (w: { name: string; github?: string }) => Promise<void>): Promise<void> => {
    const w = who();
    if (!w) return;
    working = true;
    const other = button === send ? save : send;
    other.disabled = true;
    note('', '', '');
    tell(status, doing);
    try {
      await busy(button, () => work(w));
    } catch (err) {
      tell(status, said(err), 'fault');
      const refused = err instanceof EngineError && (err.status === 422 || err.status === 403);
      if (button === send && preview && !refused) note(preview.drop_page, said(err).includes('Save the file') ? 'The page is ' : 'You can also press Save the file and drop it on ', preview.drop_page.replace(/^https?:\/\//, ''));
    } finally {
      working = false;
      other.disabled = !preview?.ready;
    }
  };

  send.addEventListener('click', () => void act(send, `Sending to ${preview?.site ?? 'formai.tools'}.`, async (w) => {
    const out = await cmd<SentDTO>('submissions.send', { ...params(), ...w, confirm: true });
    showSent(out, !out.already);
    root.scrollIntoView({ block: 'nearest' });
  }));
  save.addEventListener('click', () => void act(save, 'Saving the file.', async (w) => {
    const out = await cmd<ExportDTO>('submissions.export', { ...params(), ...w });
    if (onAndroid()) {
      const kept = await saveSheet(out.path, out.file, 'application/json');
      tell(status, kept ? `Saved ${kept} (${size(out.bytes)})` : 'The file was not saved.', kept ? 'ok' : '');
      if (!kept) return;
    } else {
      tell(status, `Saved ${out.file} (${size(out.bytes)}) in ${out.folder}`, 'ok');
    }
    note(out.drop_page, 'To send it, drop it on ', out.drop_page.replace(/^https?:\/\//, ''));
  }));
  const all = (part: Part): void => {
    for (const r of preview?.rows ?? []) {
      if (part === 'notes' ? r.note : part === 'suggestions' ? r.suggestion : r.picture) leave[part].add(r.row);
      patchRow(r.row);
    }
    ask();
  };
  noNotes.addEventListener('click', () => all('notes'));
  noIdeas.addEventListener('click', () => all('suggestions'));
  noPictures.addEventListener('click', () => all('pictures'));
  check.addEventListener('click', () => {
    void busy(check, async () => {
      tell(sentStatus, '');
      try {
        await cmd('submissions.list', { product: preview?.product });
        const p = await cmd<PreviewDTO>('submissions.preview', { session: sessionId });
        if (p.sent) showSent(p.sent);
        tell(sentStatus, p.sent?.status === 'pending' ? 'Still waiting for a reviewer.' : '');
      } catch (err) {
        tell(sentStatus, said(err), 'fault');
      }
    });
  });

  void load().then(() => {
    root.dataset.ready = '';
    root.dispatchEvent(new CustomEvent('fb:ready'));
    return makeCopies();
  });
  return root;
}

provide('submitBenchmark', submitBenchmark);

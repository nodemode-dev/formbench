import { contribute } from '../../app/registry';
import { cmd } from '../../engine/client';
import type { ProposalChangeDTO, ProposeResultDTO } from '../../engine/types';
import { gradePill, observedLabel, observedPill } from '../../ui/badges';
import { busy, h, keyed, setAttr, setText, show } from '../../ui/dom';
import { checkbox, field, select, textArea, textInput } from '../../ui/fields';
import { dateTime, joinAnd, num, plural } from '../../ui/format';
import { icon } from '../../ui/icons';
import { confirmDialog, openDialog, toast } from '../../ui/overlay';
import { scopeText } from '../testing/scope';
import { suggestionBox } from '../testing/suggest';
import { said, seenTags, setThumb, systemText, thumb, webLink } from './parts';
import type { GradedResult, QueueDTO, QueueItem, VerifiedItem } from './types';

const GRADES = [{ value: 'full', label: 'Full' }, { value: 'partial', label: 'Partial' }, { value: 'none', label: 'Missing' }];

type Decision = 'verified' | 'rejected' | 'pending';

interface Bench {
  id: string;
  product: string;
  name: string;
  version: string;
  gradedVersion: string;
  system: string;
  tester: string;
  url: string;
  scope: string;
  results: GradedResult[];
}

function benchOf(item: QueueItem | VerifiedItem): Bench | null {
  const s = 'submission' in item ? item.submission : item;
  if (!s) return null;
  return {
    id: item.id, product: s.product, name: item.name ?? s.product, version: s.version, gradedVersion: item.graded_version ?? '', system: systemText(s.system),
    tester: s.tester.name, url: 'url' in item ? item.url : item.page ?? '', results: item.results ?? [],
    scope: s.scope ? `${scopeText(s.scope)} (${num(s.scope.rows)} of ${num(s.scope.of)} checks)` : '',
  };
}

function counts(results: GradedResult[]): string {
  const by = new Map<string, number>();
  for (const r of results) by.set(r.observed, (by.get(r.observed) ?? 0) + 1);
  return [...by].map(([o, n]) => `${num(n)} ${observedLabel(o as GradedResult['observed']).toLowerCase()}`).join(', ');
}

function differing(results: GradedResult[]): GradedResult[] {
  return results.filter((r) => r.differs);
}

function doubt(r: GradedResult): string {
  return r.suggestion?.kind === 'grade' ? r.suggestion.text : '';
}

function proposable(results: GradedResult[]): GradedResult[] {
  return results.filter((r) => r.differs || (doubt(r) && r.feature && r.lane));
}

function versionNote(b: Bench): string {
  if (!b.gradedVersion || b.gradedVersion === b.version) return '';
  return `The grades are for ${b.name} ${b.gradedVersion}; this benchmark ran ${b.version}.`;
}

function plainDashes(text: string): string {
  return text.replace(/\s*[\u2013\u2014]\s*/g, ', ').replace(/\s+/g, ' ').trim();
}

function openProposal(b: Bench): void {
  const rows = proposable(b.results);
  const source = `bench-${b.id.slice(0, 8)}`;
  const parts = rows.map((r) => {
    const take = checkbox(r.feature, r.differs);
    const grade = select(GRADES, r.differs ? r.implied : GRADES.find((g) => g.value !== r.official)?.value);
    const evidence = textArea({ rows: 3, maxLength: 2000, value: plainDashes(`A tester ran ${b.name} ${b.version} on ${b.system} and saw: ${observedLabel(r.observed).toLowerCase()}. ${r.note ?? ''} ${doubt(r)}`) });
    const short = textArea({ rows: 2, maxLength: 1000, value: plainDashes(r.gap?.reason || evidence.value) });
    const shortField = field('Why it falls short', short, 'The row\u2019s gap in the comparison. formai-parity asks for one where a rival is Full.');
    const fit = (): void => show(shortField, grade.value !== 'full');
    grade.addEventListener('change', fit);
    fit();
    return { r, take, grade, evidence, short, el: h('div', { class: 'sb-prop' }, take.el, h('p', { class: 'sb-hint' }, 'Now ', gradePill(r.official, r.starred), ' The tester saw ', observedPill(r.observed)), field('New grade', grade), field('Evidence', evidence), shortField) };
  });
  type Part = (typeof parts)[number];
  const gapChange = (p: Part): ProposalChangeDTO[] => {
    if (p.grade.value === 'full') return p.r.gap ? [{ op: 'gap', row: p.r.row, to: null }] : [];
    const reason = plainDashes(p.short.value);
    if (reason === p.r.gap?.reason) return [];
    return [{ op: 'gap', row: p.r.row, to: { plan: '', target_version: '', tracking: '', ...p.r.gap, reason } }];
  };
  const summary = textInput({ maxLength: 200, value: `${plural(rows.length, 'grade')} a verified benchmark of ${b.name} ${b.version} disagrees with` });
  const out = h('p', { class: 'sb-status', role: 'status' });
  const done = h('pre', { class: 'sb-next', hidden: true });
  openDialog({
    title: `Open a proposal for ${b.name}`,
    wide: true,
    body: h('div', { class: 'form' },
      h('p', { class: 'dialog-text', text: 'A benchmark never changes a grade by itself. This writes a proposal into your formai-parity checkout on its own branch, with the benchmark as its source. Nothing is pushed.' }),
      field('Summary', summary), ...parts.map((p) => p.el), out, done),
    actions: [
      { label: 'Close' },
      {
        label: 'Write the proposal',
        primary: true,
        onClick: async () => {
          const chosen = parts.filter((p) => p.take.input.checked);
          if (!chosen.length) {
            setAttr(out, 'data-tone', 'fault');
            setText(out, 'Choose at least one row.');
            return true;
          }
          const bare = chosen.find((p) => !p.evidence.value.trim() || (p.grade.value !== 'full' && !p.short.value.trim()));
          if (bare) {
            setAttr(out, 'data-tone', 'fault');
            setText(out, `${bare.r.feature} needs its evidence, and a reason where it falls short.`);
            return true;
          }
          const changes: ProposalChangeDTO[] = [
            { op: 'source', to: { id: source, kind: 'review', publisher: 'formai.tools', title: `Benchmark of ${b.name} ${b.version} on ${b.system}`, url: b.url, date_read: new Date().toISOString().slice(0, 10) } },
            ...chosen.map((p): ProposalChangeDTO => ({ op: 'grade', row: p.r.row, lane: p.r.lane, to: p.grade.value, evidence: plainDashes(p.evidence.value), sources: [source] })),
            ...chosen.flatMap(gapChange),
          ];
          try {
            const made = await cmd<ProposeResultDTO>('parity.propose', { comparison: b.product, summary: plainDashes(summary.value), changes });
            setAttr(out, 'data-tone', 'ok');
            setText(out, `Written on the branch ${made.branch}. To open the pull request, run:`);
            setText(done, made.next);
            show(done, true);
          } catch (err) {
            setAttr(out, 'data-tone', 'fault');
            setText(out, said(err));
          }
          return true;
        },
      },
    ],
  });
}

function resultRow(r: GradedResult, full: boolean): HTMLElement {
  const pic = r.picture ? thumb(r.feature || r.row) : null;
  if (pic && r.picture) setThumb(pic, r.picture);
  return h('div', { class: 'sb-rrow', role: 'row', 'data-differs': r.differs },
    h('div', { class: 'sb-rmain', role: 'cell' }, h('span', { class: 'sb-feature', text: r.feature || 'This row is not in the parity data loaded here' }),
      h('span', { class: 'sb-row-meta' }, h('code', { text: r.row }), full ? seenTags(Boolean(r.guided), Boolean(r.command_seen)) : null)),
    h('div', { class: 'sb-rcell', role: 'cell' }, h('span', { class: 'sb-rlabel', text: 'Tester saw' }), observedPill(r.observed)),
    h('div', { class: 'sb-rcell', role: 'cell' }, h('span', { class: 'sb-rlabel', text: 'Official grade' }), r.official ? gradePill(r.official, r.starred) : h('span', { class: 'sb-hint', text: 'None on file' })),
    h('div', { class: 'sb-rcell', role: 'cell' }, r.differs ? h('span', { class: 'sb-differs' }, icon('alert', 's'), 'Differs') : null),
    r.note || pic || r.suggestion ? h('div', { class: 'sb-rmore', role: 'cell' }, pic, r.note ? h('p', { class: 'sb-note', text: r.note }) : null, r.suggestion ? suggestionBox(r.suggestion) : null) : null);
}

function resultTable(results: GradedResult[], full: boolean): HTMLElement {
  const sorted = [...results].sort((a, b) => Number(b.differs) - Number(a.differs));
  return h('div', { class: 'sb-rtable', role: 'table', 'aria-label': 'What the tester saw beside the official grade' }, sorted.map((r) => resultRow(r, full)));
}

function reviewPanel(): HTMLElement {
  const who = select([{ value: '', label: 'Choose' }, { value: 'nodemode-ai', label: 'nodemode-ai' }, { value: 'gbarnai', label: 'gbarnai' }]);
  const key = textInput({ placeholder: '~/.ssh/id_ed25519', maxLength: 400 });
  const keep = h('button', { class: 'btn btn-primary btn-small', type: 'button', text: 'Save' }) as HTMLButtonElement;
  const setupStatus = h('p', { class: 'sb-status', role: 'status' });
  const setup = h('div', { class: 'sb-setup card', hidden: true },
    h('h3', { class: 'sb-sub', text: 'Who reviews on this computer' }),
    h('p', { class: 'sb-hint', text: 'Every decision is signed with your own SSH key. FormBench hands the key\u2019s path to ssh-keygen and never reads or copies the key. A key with a passphrase has to be in your SSH agent first (ssh-add).' }),
    h('div', { class: 'sb-who' }, field('Reviewer', who), field('SSH key file', key)),
    h('div', { class: 'actions' }, keep), setupStatus);
  const asWho = h('span', { class: 'sb-as' });
  const change = h('button', { class: 'link-btn', type: 'button', text: 'Change' });
  const openQueue = h('button', { class: 'btn btn-primary btn-small', type: 'button' }, icon('refresh', 's'), h('span', { text: 'Load the queue' })) as HTMLButtonElement;
  const bar = h('div', { class: 'sb-bar', hidden: true }, h('span', null, asWho, ' ', change), openQueue);
  const status = h('p', { class: 'sb-status', role: 'status' });
  const waitingTitle = h('h3', { class: 'sb-sub', text: 'Waiting for review' });
  const waitingEmpty = h('p', { class: 'empty', text: 'Load the queue to see what is waiting. It signs a request to formai.tools with your key.' });
  const waiting = h('div', { class: 'sb-items' });
  const more = h('button', { class: 'btn btn-small', type: 'button', hidden: true, text: 'Load more' }) as HTMLButtonElement;
  const verifiedTitle = h('h3', { class: 'sb-sub', text: 'Verified' });
  const verifiedEmpty = h('p', { class: 'empty', text: 'Nothing is verified yet.' });
  const verified = h('div', { class: 'sb-items' });
  const lists = h('div', { class: 'section', hidden: true }, waitingTitle, waitingEmpty, waiting, h('div', { class: 'actions' }, more), h('div', { class: 'section', hidden: true }, verifiedTitle, verifiedEmpty, verified));
  const verifiedPart = lists.lastElementChild as HTMLElement;

  let left = 0;
  const countWaiting = (n: number): void => {
    left = Math.max(0, n);
    setText(waitingTitle, `Waiting for review (${num(left)})`);
  };
  const decidedOne = (by: number): void => {
    countWaiting(left + by);
    setText(verifiedTitle, 'Verified');
    setText(verifiedEmpty, 'Load the queue again to see what you just decided.');
  };

  const tell = (node: HTMLElement, text: string, tone: '' | 'ok' | 'fault' = ''): void => {
    setText(node, text);
    setAttr(node, 'data-tone', tone || null);
  };

  const configured = (login: string, path: string): void => {
    const ready = Boolean(login && path);
    show(setup, !ready);
    show(bar, ready);
    show(lists, ready);
    setText(asWho, `Reviewing as ${login}, signing with ${path}`);
    who.value = login;
    key.value = path;
  };

  const decide = async (b: { id: string }, decision: Decision, reason: string, button: HTMLButtonElement, line: HTMLElement): Promise<boolean> => {
    tell(line, 'Signing with your key.');
    try {
      await busy(button, () => cmd('reviews.decide', { submission: b.id, decision, reason: reason || undefined }));
      return true;
    } catch (err) {
      tell(line, said(err), 'fault');
      return false;
    }
  };

  const card = (head: HTMLElement, fill: (box: HTMLElement) => void): HTMLElement => {
    const box = h('div', { class: 'sb-item-body' });
    const el = h('details', { class: 'sb-item card' }, h('summary', { class: 'sb-item-head' }, icon('chevron-right', 's', 'sb-item-turn'), head), box);
    let filled = false;
    el.addEventListener('toggle', () => {
      if (!el.open || filled) return;
      filled = true;
      fill(box);
    });
    return el;
  };

  const heading = (b: Bench, extra: string): HTMLElement => {
    const n = differing(b.results).length;
    const ideas = b.results.filter((r) => r.suggestion).length;
    return h('span', { class: 'sb-item-title' }, h('strong', { text: `${b.name} ${b.version}` }), h('span', { class: 'sb-hint', text: [b.tester, b.system, b.scope, extra].filter(Boolean).join(', ') }),
      h('span', { class: 'sb-hint', text: `${plural(b.results.length, 'result')}: ${counts(b.results)}${ideas ? `. ${plural(ideas, 'suggestion')}` : ''}${n ? `. ${num(n)} ${n === 1 ? 'differs' : 'differ'} from the official grade` : ''}` }));
  };

  const proposeButton = (b: Bench): HTMLButtonElement | null => {
    const n = proposable(b.results).length;
    if (!n) return null;
    const button = h('button', { class: 'btn btn-small', type: 'button', text: `Open a proposal for ${plural(n, 'row')}` }) as HTMLButtonElement;
    button.addEventListener('click', () => openProposal(b));
    return button;
  };

  const makeWaiting = (item: QueueItem): HTMLElement => {
    const b = benchOf(item);
    const s = item.submission;
    const head = b ? heading(b, `sent ${dateTime(item.received_at)}`)
      : h('span', { class: 'sb-item-title' }, h('strong', { text: 'A file that cannot be read' }), h('span', { class: 'sb-hint', text: item.id }));
    const el = card(head, (box) => {
      const line = h('p', { class: 'sb-status', role: 'status' });
      const reason = textInput({ maxLength: 500, placeholder: 'Needed to reject' });
      const verify = h('button', { class: 'btn btn-primary', type: 'button', disabled: Boolean(item.problem) }, icon('verified', 's'), h('span', { text: 'Verify' })) as HTMLButtonElement;
      const reject = h('button', { class: 'btn btn-danger', type: 'button', text: 'Reject' }) as HTMLButtonElement;
      const back = h('button', { class: 'btn', type: 'button', text: 'Take it back' }) as HTMLButtonElement;
      const propose = b ? proposeButton(b) : null;
      const foot = h('div', { class: 'sb-decide' }, field('Reason', reason), h('div', { class: 'actions' }, verify, reject));
      const pill = h('span', { class: 'pill' });
      const after = h('div', { class: 'actions', hidden: true }, pill, back, propose);
      const decided = (as: 'verified' | 'rejected'): void => {
        setText(pill, as === 'verified' ? 'Verified by you' : 'Rejected by you');
        setAttr(pill, 'data-status', as === 'verified' ? as : null);
        if (propose) show(propose, as === 'verified');
        show(foot, false);
        show(after, true);
        decidedOne(-1);
      };
      verify.addEventListener('click', async () => {
        if (!(await decide(item, 'verified', reason.value.trim(), verify, line))) return;
        tell(line, 'Verified. The badge, the notes, the suggestions and the pictures show on the page within a minute.', 'ok');
        decided('verified');
      });
      reject.addEventListener('click', async () => {
        if (!reason.value.trim()) {
          tell(line, 'Say why it is rejected first.', 'fault');
          reason.focus();
          return;
        }
        if (!(await confirmDialog('Reject this benchmark?', 'It leaves the page. The reason is kept with the review.', 'Reject', true))) return;
        if (!(await decide(item, 'rejected', reason.value.trim(), reject, line))) return;
        tell(line, 'Rejected. It leaves the page within a minute.', 'ok');
        decided('rejected');
      });
      back.addEventListener('click', async () => {
        if (!(await decide(item, 'pending', '', back, line))) return;
        tell(line, 'Taken back. It is awaiting review again.', 'ok');
        show(after, false);
        show(foot, true);
        decidedOne(1);
      });
      if (b && s) {
        box.append(
          h('dl', { class: 'sb-facts' }, ...([
            ['Tester', `${s.tester.name}${s.tester.github ? `, says GitHub is ${s.tester.github} (not checked)` : ''}`],
            ['Ran', `${dateTime(s.started_at)} to ${dateTime(s.finished_at)}${s.agent ? `, by ${[s.agent.client, s.agent.model].filter(Boolean).join(' ')}` : ''}`],
            ['Made with', `FormBench ${s.formbench_version}, parity data ${s.parity_release}`], ['SHA-256', item.sha256],
          ] as [string, string][]).map(([k, v]) => h('div', { class: 'sb-fact' }, h('dt', { text: k }), h('dd', { text: v })))),
          h('p', { class: 'sb-hint', text: versionNote(b), hidden: !versionNote(b) }), resultTable(b.results, true));
      }
      if (item.problem) box.append(h('p', { class: 'sb-status', 'data-tone': 'fault', text: item.problem }));
      if (propose) foot.append(h('p', { class: 'sb-hint', text: 'Once it is verified you can open a proposal for the rows that differ, or whose grade the tester doubts.' }));
      box.append(foot, after, line);
    });
    return el;
  };

  const makeVerified = (item: VerifiedItem): HTMLElement => {
    const b = benchOf(item) as Bench;
    return card(heading(b, `finished ${dateTime(item.finished_at)}`), (box) => {
      const line = h('p', { class: 'sb-status', role: 'status' });
      const back = h('button', { class: 'btn btn-small', type: 'button', text: 'Take the verification back' }) as HTMLButtonElement;
      back.addEventListener('click', async () => {
        if (!(await confirmDialog('Take the verification back?', 'The badge goes, the name, notes, suggestions and pictures are hidden again, and it waits for review.', 'Take it back', true))) return;
        if (!(await decide(item, 'pending', '', back, line))) return;
        tell(line, 'Taken back. Load the queue again to see it among the waiting ones.', 'ok');
        back.disabled = true;
      });
      box.append(h('p', { class: 'sb-hint', text: versionNote(b), hidden: !versionNote(b) }), resultTable(b.results, false),
        h('div', { class: 'actions' }, back, proposeButton(b), webLink(b.url, 'Open it on the page')), line);
    });
  };

  let loaded: QueueItem[] = [];
  let next: string | null = null;
  const paintWaiting = (q: QueueDTO): void => {
    next = q.next;
    countWaiting(Math.max(q.waiting, loaded.length));
    setText(waitingEmpty, 'Nothing is waiting for review.');
    show(waitingEmpty, !loaded.length);
    keyed(waiting, loaded, { key: (x) => x.id, create: makeWaiting });
    show(more, Boolean(next));
  };
  more.addEventListener('click', () => {
    void busy(more, async () => {
      tell(status, 'Signing with your key and asking for more.');
      try {
        const q = await cmd<QueueDTO>('reviews.queue', { after: next });
        const have = new Set(loaded.map((x) => x.id));
        loaded = [...loaded, ...q.items.filter((x) => !have.has(x.id))];
        paintWaiting(q);
        tell(status, '');
      } catch (err) {
        tell(status, said(err), 'fault');
      }
    });
  });

  const load = async (): Promise<void> => {
    tell(status, 'Signing with your key and asking formai.tools.');
    try {
      const q = await cmd<QueueDTO>('reviews.queue');
      tell(status, q.note, q.note ? 'fault' : '');
      loaded = q.items;
      paintWaiting(q);
      setText(verifiedTitle, `Verified (${num(q.verified.length)})`);
      show(verifiedPart, true);
      setText(verifiedEmpty, 'Nothing is verified yet.');
      show(verifiedEmpty, !q.verified.length);
      keyed(verified, q.verified, { key: (x) => x.id, create: makeVerified });
    } catch (err) {
      tell(status, said(err), 'fault');
    }
  };

  openQueue.addEventListener('click', () => void busy(openQueue, load));
  change.addEventListener('click', () => {
    show(setup, true);
    show(bar, false);
    who.focus();
  });
  keep.addEventListener('click', () => {
    void busy(keep, async () => {
      try {
        const login = await cmd<{ value: string }>('settings.set', { key: 'review_login', value: who.value });
        const path = await cmd<{ value: string }>('settings.set', { key: 'review_key', value: key.value.trim() });
        const missing = [login.value ? '' : 'who reviews', path.value ? '' : 'the key file'].filter(Boolean);
        tell(setupStatus, missing.length ? `Choose ${joinAnd(missing)} too.` : '', missing.length ? 'fault' : '');
        configured(login.value, path.value);
        if (!missing.length) toast('Saved', 'ok');
      } catch (err) {
        tell(setupStatus, said(err), 'fault');
      }
    });
  });

  void cmd<Record<string, unknown>>('settings.get').then((s) => configured(String(s.review_login ?? ''), String(s.review_key ?? ''))).catch((err) => tell(status, said(err), 'fault'));

  return h('div', { class: 'section sb-review reserve', style: '--reserve: 24rem' },
    h('p', { class: 'sb-lede', text: 'Benchmarks people sent to formai.tools. Until you verify one, the page shows it from "A tester". Verified, it gets the badge and shows the tester\'s name, notes, suggestions and pictures, so read them first. It never changes a grade.' }),
    setup, bar, status, lists);
}

contribute('mod.panels', { id: 'benchmarks', label: 'Benchmarks', order: 15, icon: 'verified', minRole: 'admin', render: reviewPanel });

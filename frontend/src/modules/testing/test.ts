import { navigate } from '../../app/router';
import { cmd } from '../../engine/client';
import { productVersion, products } from '../../engine/catalog';
import { requireSignIn } from '../../engine/session';
import type { ComparisonDTO, Page, ParityRowDTO, ScopeGrade, SessionDetailDTO, SessionDTO } from '../../engine/types';
import { h, keyed, setText, show } from '../../ui/dom';
import { checkbox, detectOS, field, segmented, textInput } from '../../ui/fields';
import { num, plural } from '../../ui/format';
import { openDialog, toast } from '../../ui/overlay';
import { SCOPE_GRADES, SCOPE_WORD, guided, inForce, sameGrades, scopeText } from './scope';

const COUNT_WAIT = 2500;

type Which = 'all' | 'grades' | 'categories';

export async function openStart(productId: string): Promise<void> {
  if (!requireSignIn('Sign in to start a test session.')) return;
  const list = await products();
  const p = list.find((x) => x.id === productId);
  if (!p) {
    toast('That app was not found.', 'fault');
    return;
  }
  const release = textInput({ value: productVersion(p), placeholder: 'For example 1.4.2', maxLength: 40, required: true });
  const os = textInput({ value: detectOS(), placeholder: 'macOS, Windows, Linux', maxLength: 60 });
  const notes = textInput({ placeholder: 'Hardware or anything unusual', maxLength: 200 });
  let scope = 'all' as Which;
  let rows: ParityRowDTO[] = [];
  let open: SessionDTO[] = [];
  let shown = false;
  const every = h('p', { class: 'ts-scope-text', text: '\u00a0' });
  const byGrade = h('div', { class: 'ts-picks', hidden: true });
  const byCategory = h('div', { class: 'ts-picks ts-picks-two', hidden: true });
  const count = h('p', { class: 'ts-scope-count', role: 'status', text: 'Counting the checks' });
  const goesOn = h('p', { class: 'field-hint ts-scope-goes-on', text: '\u00a0' });
  const gradeOf = (r: ParityRowDTO): string => r.grades[p.id]?.grade ?? 'untested';
  const pick = (label: string, on: boolean): { el: HTMLElement; input: HTMLInputElement; count: HTMLElement } => {
    const cb = checkbox(label, on);
    const n = h('span', { class: 'ts-pick-count', text: '' });
    cb.el.appendChild(n);
    cb.input.addEventListener('change', () => paint());
    return { ...cb, count: n };
  };
  const grades = SCOPE_GRADES.map((value) => ({ value, ...pick(SCOPE_WORD[value], value === 'none') }));
  for (const g of grades) byGrade.appendChild(g.el);
  byGrade.appendChild(h('p', { class: 'field-hint', text: 'By the official grade. Missing asks whether each one is still missing.' }));
  let categories: ({ id: string } & ReturnType<typeof pick>)[] = [];
  const seg = segmented<Which>(
    [
      { value: 'all', label: 'Everything' },
      { value: 'grades', label: 'By grade' },
      { value: 'categories', label: 'By category' },
    ],
    'all',
    (v) => {
      scope = v;
      paint();
    },
    'Which checks',
  );

  const wanted = (): { grades: ScopeGrade[]; categories: string[] } => {
    const g = scope === 'grades' ? grades.filter((x) => x.input.checked).map((x) => x.value) : [];
    const c = scope === 'categories' ? categories.filter((x) => x.input.checked).map((x) => x.id) : [];
    return { grades: g.length === grades.length && !rows.some((r) => gradeOf(r) === 'untested') ? [] : g, categories: c.length === categories.length ? [] : c };
  };
  const nothing = (): boolean => (scope === 'grades' && !grades.some((x) => x.input.checked)) || (scope === 'categories' && !categories.some((x) => x.input.checked));
  const chosen = (): ParityRowDTO[] => {
    const w = wanted();
    return nothing() ? [] : rows.filter((r) => (!w.grades.length || w.grades.some((g) => g === gradeOf(r))) && (!w.categories.length || w.categories.includes(r.category)));
  };
  const alreadyOpen = (): SessionDTO | undefined => {
    const w = wanted();
    const version = release.value.trim().replace(/^[vV](?=\d)/, '');
    return nothing() ? undefined : open.find((s) => s.release === version && (w.categories.length
      ? s.scope?.kind === 'categories' && s.scope.categories?.length === w.categories.length && w.categories.every((c) => s.scope?.categories?.includes(c))
      : sameGrades(s.scope, w.grades)));
  };
  function paint(): void {
    show(every, scope === 'all');
    show(byGrade, scope === 'grades');
    show(byCategory, scope === 'categories');
    if (!rows.length) return;
    const list = chosen();
    const guides = list.filter(guided).length;
    setText(count, nothing() ? `Choose at least one ${scope === 'grades' ? 'grade' : 'category'}` : `${plural(list.length, 'check')}, ${!guides ? 'none' : guides === list.length ? 'all' : num(guides)} with a guide in the app`);
    const on = alreadyOpen();
    setText(goesOn, on ? `You have this one open with ${num(on.rows_done)} of ${num(on.rows_total)} recorded. Start goes on with it.` : open.length ? 'Your other open sessions stay as they are.' : '\u00a0');
  }
  const loaded = Promise.all([
    cmd<ComparisonDTO>('comparisons.get', { product: p.id }),
    cmd<Page<SessionDTO>>('sessions.list', { mine: true, product: p.id, status: 'open', limit: 50 }).then((page) => page.items.filter((s) => s.mode === 'manual'), () => [] as SessionDTO[]),
  ]).then(([c, sessions]) => {
    rows = c.rows.filter(inForce);
    open = sessions;
    const by = (g: string): number => rows.filter((r) => gradeOf(r) === g).length;
    for (const g of grades) setText(g.count, num(by(g.value)));
    setText(every, `Every parity and Beyond check of ${p.name}: ${num(by('full'))} Full, ${num(by('partial'))} Partial and ${num(by('none'))} Missing.`);
    categories = c.categories.map((cat) => ({ id: cat.id, n: rows.filter((r) => r.category === cat.id).length, name: cat.name }))
      .filter((cat) => cat.n > 0)
      .map((cat) => {
        const made = { id: cat.id, ...pick(cat.name, false) };
        setText(made.count, num(cat.n));
        return made;
      });
    byCategory.replaceChildren(...categories.map((cat) => cat.el));
    keyed(openList, open, { key: (s) => String(s.id), create: (s) => openRow(s, c.categories) });
    if (!shown) show(openBox, open.length > 0);
    paint();
  });
  const openRow = (s: SessionDTO, names: { id: string; name: string }[]): HTMLElement => {
    const go = h('button', { class: 'btn btn-small', type: 'button', text: 'Continue' });
    go.addEventListener('click', () => {
      dialog.close();
      navigate(`/test/${s.id}`);
    });
    return h('li', { class: 'ts-open-row' }, h('span', { class: 'ts-open-what' }, h('strong', { text: scopeText(s.scope, names.map((x) => ({ ...x, short: x.name }))) || 'Some checks' }),
      h('span', { class: 'ts-num', text: `Release ${s.release}, ${num(s.rows_done)} of ${num(s.rows_total)} recorded` })), go);
  };
  const openList = h('ul', { class: 'ts-open-list' });
  const openBox = h('div', { class: 'ts-open', hidden: true }, h('span', { class: 'field-label', text: 'Open now' }), openList);
  release.addEventListener('input', () => paint());

  const body = h(
    'div',
    { class: 'form ts-start' },
    h('p', { class: 'dialog-text', text: `You will check ${p.name} against what the official comparison claims. Use the release you actually installed.` }),
    openBox,
    h('div', { class: 'form-row' }, field('Release you installed', release), field('Operating system', os)),
    field('Environment notes', notes),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: 'Which checks' }), seg.el),
    h('div', { class: 'ts-scope-box' }, every, byGrade, byCategory),
    h('div', { class: 'ts-scope-foot' }, count, goesOn),
  );
  void loaded.catch(() => setText(count, 'The checks could not be counted. You can still start with everything.'));
  await Promise.race([loaded.catch(() => undefined), new Promise((done) => { window.setTimeout(done, COUNT_WAIT); })]);
  shown = true;
  const dialog = openDialog({
    title: `Test ${p.name}`,
    body,
    actions: [
      { label: 'Cancel' },
      {
        label: 'Start session',
        primary: true,
        onClick: async (close) => {
          if (!release.value.trim()) {
            toast('Enter the release you installed.', 'fault');
            release.focus();
            return true;
          }
          if (nothing()) {
            toast(`Choose at least one ${scope === 'grades' ? 'grade' : 'category'}.`, 'fault');
            return true;
          }
          const w = wanted();
          try {
            const detail = await cmd<SessionDetailDTO>('sessions.start', {
              product: p.id,
              release: release.value.trim(),
              environment: { os: os.value.trim() || undefined, notes: notes.value.trim() || undefined },
              ...(w.grades.length ? { grades: w.grades } : {}),
              ...(w.categories.length ? { categories: w.categories } : {}),
            });
            close();
            navigate(`/test/${detail.session.id}`);
          } catch (e) {
            toast((e as Error).message, 'fault');
            return true;
          }
          return undefined;
        },
      },
    ],
  });
}

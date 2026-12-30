import type { ComparisonDTO, ParityGrade, ParityRowDTO } from '../../engine/types';
import { barGrid, type BarGridOpts, type GridCol } from '../../ui/charts/bargrid';
import { gradeLegend, laneBars, type LaneBar, type LaneBarsOpts } from '../../ui/charts/lanebars';
import { h, setAttr, setText, show } from '../../ui/dom';
import { joinAnd, num, plural } from '../../ui/format';
import { columnsOf, columnSwitch } from './columns';
import { BY_DEFINITION, counted, gradeAt, inForce, markOf, nameOf, ordinal, replacedName, starAt, versionLine, type Lane, type Mark } from './lanes';
import { aloneWords, anyStars,placeText, scoreWords, starred, unrankedWords } from './stars';
import { GRADE_LABEL, keyedFull, pctText, rowCategory } from './store';

const FIRST = 6;
const STAR_SHORT = 'A grade with an asterisk has fewer than three sources and counts half.';
const kindOf = (l: Lane): 'form' | 'base' | 'other' => (l.role === 'form' ? 'form' : l.role === 'baseline' ? 'base' : 'other');
const TAG: Record<string, string> = { form: 'Form app', baseline: 'Used instead of', rival: 'Open rival', reference: 'For reference', other: 'Graded' };

export function pointsFrom(l: Mark, me: Mark | undefined): string {
  if (!me?.fit || !l.fit || l.pct === null || me.pct === null) return '';
  const d = l.pct - me.pct;
  return Math.abs(d) < 0.05 ? 'level' : `${d > 0 ? '+' : '\u2212'}${Math.abs(d).toFixed(1)}`;
}

export function laneRows(c: ComparisonDTO, lanes: Lane[], pick: (l: Lane) => Mark = (l) => l): LaneBar[] {
  const form = lanes.find((l) => l.key === c.product);
  const me = form && pick(form);
  return lanes.map((l) => {
    const v = versionLine(l);
    const m = pick(l);
    return {
      key: l.key,
      name: l.name,
      tag: TAG[l.role],
      note: l.derived ? '100% by definition' : v.text,
      warn: v.warn,
      kind: kindOf(l),
      derived: l.derived,
      counts: m.tally,
      stars: m.stars,
      value: pctText(m.pct),
      score: [m.n < m.total ? `Graded on ${num(m.n)} of ${num(m.total)} rows` : '', scoreWords(m)].filter(Boolean).join('. '),
      place: placeText(m),
      placeNote: unrankedWords(m) || aloneWords(m),
      thin: Boolean(m.unranked),
      diff: l.role === 'form' ? '' : pointsFrom(m, me),
    };
  });
}

export function laneBarOpts(c: ComparisonDTO, lanes: Lane[], label: string): LaneBarsOpts {
  const rows = laneRows(c, lanes);
  return { rows, label, heads: ['Features', 'Parity', rows.some((r) => r.place) ? 'Rank' : '', rows.some((r) => r.diff) ? `Points from ${nameOf(c, c.product)}` : ''] };
}

export function categoryGrid(c: ComparisonDTO, rows: ParityRowDTO[], lanes: Lane[], onPick?: (id: string) => void): BarGridOpts {
  const cols: GridCol[] = lanes.map((l) => ({ key: l.key, label: l.name, note: l.derived ? 'by definition' : l.fit || l.n === l.total ? TAG[l.role] : `${num(l.n)} of ${num(l.total)} rows graded`, kind: kindOf(l), derived: l.derived, thin: !l.fit || l.role === 'reference' }));
  const list = c.categories.map((cat) => {
    const mine = rows.filter((r) => counted(r) && r.category === cat.id);
    const values: Record<string, number | null> = {};
    const reads: Record<string, number | null> = {};
    const tips: Record<string, string> = {};
    for (const l of lanes) {
      const m = markOf(c, mine, l.key);
      const words = scoreWords(m);
      values[l.key] = m.pct;
      reads[l.key] = m.read;
      tips[l.key] = `${l.name}, ${cat.name}: ${m.tally.full} full, ${m.tally.partial} in part, ${m.tally.none} missing${m.tally.untested ? `, ${m.tally.untested} untested` : ''}.${words ? ` ${words}.` : ''}`;
    }
    return { key: cat.id, label: cat.name, note: plural(mine.length, 'row'), n: mine.length, values, reads, tips };
  }).filter((r) => r.n > 0);
  list.sort((a, b) => (a.values[c.product] ?? 101) - (b.values[c.product] ?? 101));
  const me = lanes.find((l) => l.key === c.product);
  return { label: 'Parity by category for every app, weakest category first', corner: 'Weakest first', cols, rows: list, lead: me?.fit ? c.product : undefined, leadWord: 'ahead', onPick };
}

interface Gap {
  row: ParityRowDTO;
  grade: ParityGrade;
  star: boolean;
  who: string;
  why: string;
}

function rivalsWith(c: ComparisonDTO, r: ParityRowDTO, lanes: Lane[]): string {
  const rivals = lanes.filter((l) => l.role === 'rival');
  const named = (g: ParityGrade) => rivals.filter((l) => gradeAt(c, r, l.key) === g).map((l) => starred(l.name, starAt(c, r, l.key)));
  const full = named('full');
  const part = named('partial');
  if (!full.length && !part.length) return named('untested').length ? 'No open rival is known to have it' : 'No open rival has it';
  return [full.length ? `In ${joinAnd(full)}` : '', part.length ? `${full.length ? 'in' : 'In'} part in ${joinAnd(part)}` : ''].filter(Boolean).join(', ');
}

function gapList(): { el: HTMLElement; set: (items: Gap[], onOpen: (id: string) => void) => void } {
  let open = false;
  let items: Gap[] = [];
  let pick: (id: string) => void = () => undefined;
  const list = h('ul', { class: 'vd-list' });
  const more = h('button', { type: 'button', class: 'vd-more', hidden: true });
  const paint = () => {
    const shown = open ? items : items.slice(0, FIRST);
    keyedFull(list, shown, {
      key: (g) => g.row.id,
      create: (g) => {
        const btn = h('button', { type: 'button', class: 'vd-open' });
        btn.addEventListener('click', () => pick(g.row.id));
        return h('li', { class: 'vd-item' }, h('i', { class: 'fb-gm', 'aria-hidden': 'true' }), h('div', { class: 'vd-main' }, btn, h('p', { class: 'vd-why' }), h('span', { class: 'vd-who' }, h('b', { class: 'vd-gword' }), h('span'))));
      },
      update: (li, g) => {
        setAttr(li.firstElementChild, 'data-grade', g.grade);
        const btn = li.querySelector('.vd-open');
        setText(btn, g.row.feature);
        const why = li.querySelector<HTMLElement>('.vd-why');
        setText(why, g.why);
        show(why, Boolean(g.why));
        const who = li.querySelector('.vd-who');
        setText(who?.firstElementChild, `${starred(GRADE_LABEL[g.grade], g.star)}. `);
        setText(who?.lastElementChild, g.who);
      },
    });
    show(more, items.length > FIRST);
    setText(more, open ? 'Show fewer' : `Show all ${items.length}`);
    setAttr(more, 'aria-expanded', String(open));
  };
  more.addEventListener('click', () => {
    open = !open;
    paint();
  });
  return {
    el: h('div', { class: 'vd-listwrap' }, list, more),
    set(next, onOpen) {
      items = next;
      pick = onOpen;
      paint();
    },
  };
}

function heading(id: string): { el: HTMLElement; title: HTMLElement; sub: HTMLElement } {
  const title = h('h2', { class: 'vs-h', id });
  const sub = h('p', { class: 'vs-sub' });
  return { el: h('header', { class: 'vs-head' }, title, sub), title, sub };
}

export function standingLine(me: Mark, rivals: { name: string; mark: Mark }[]): string {
  if (me.unranked) return me.unranked === 'coverage' ? `${unrankedWords(me)}. A rank needs 90 percent of them.` : '';
  const others = rivals.filter((r) => r.mark.rank);
  if (!me.rank || !others.length) return me.rank ? 'The only one ranked so far.' : '';
  const best = others.reduce((a, b) => ((b.mark.pct ?? 0) > (a.mark.pct ?? 0) ? b : a));
  const gap = (me.pct ?? 0) - (best.mark.pct ?? 0);
  const far = Math.abs(gap) < 0.05 ? `level with ${best.name}` : `${Math.abs(gap).toFixed(1)} points ${gap > 0 ? 'ahead of' : 'behind'} ${best.name}`;
  return `${ordinal(me.rank)} of ${me.of} ranked open apps, ${far}.`;
}

interface GradeCard {
  el: HTMLElement;
  btn: HTMLButtonElement;
  set: (v: { name: string; value: string; place: string; note: string; stars: string; press: string }) => void;
}

function gradeCard(kind: string): GradeCard {
  const name = h('h2', { class: 'vd-gname' });
  const big = h('strong', { class: 'vd-big' });
  const place = h('p', { class: 'vd-place' });
  const note = h('p', { class: 'vd-bignote' });
  const stars = h('p', { class: 'vd-stars' });
  const btn = h('button', { type: 'button', class: 'vd-more' });
  return {
    el: h('section', { class: 'vd-grade', 'data-kind': kind }, name, big, h('div', { class: 'vd-gtext' }, place, note, stars, btn)),
    btn,
    set(v) {
      setText(name, v.name);
      setText(big, v.value);
      show(big, Boolean(v.value));
      for (const [el, text] of [[place, v.place], [note, v.note], [stars, v.stars], [btn, v.press]] as const) {
        setText(el, text);
        show(el, Boolean(text));
      }
    },
  };
}

export interface Verdict {
  el: HTMLElement;
  update: (c: ComparisonDTO, lanes: Lane[], all: boolean) => void;
}

export function createVerdict(c0: ComparisonDTO, lanes0: Lane[], act: { open: (id: string) => void; category: (id: string) => void; beyond: () => void; grade: () => void; columns: () => void }): Verdict {
  const parity = gradeCard('parity');
  const beyond = gradeCard('beyond');
  const barsHost = h('div', { class: 'vd-bars' });
  const rule = h('p', { class: 'vs-quiet' });
  const hero = h('div', { class: 'vd-hero' }, h('div', { class: 'vd-grades' }, parity.el, beyond.el), h('section', { class: 'vd-chart', 'aria-label': 'Parity of every app' }, gradeLegend(), barsHost, rule));

  const fall = heading('vd-fall');
  const fallList = gapList();
  const fallNone = h('p', { class: 'vs-quiet', text: 'Nothing: every graded feature is there in full.' });
  const ahead = heading('vd-ahead');
  const aheadList = gapList();
  const aheadNone = h('p', { class: 'vs-quiet', text: 'Nothing: at least one open rival has each of these features too, or is not graded on it yet.' });
  const pair = h('div', { class: 'vd-pair' },
    h('section', { class: 'vs-block', 'aria-labelledby': 'vd-fall' }, fall.el, fallList.el, fallNone),
    h('section', { class: 'vs-block', 'aria-labelledby': 'vd-ahead' }, ahead.el, aheadList.el, aheadNone));

  const cats = heading('vd-cats');
  const catsHost = h('div', { class: 'vd-cats' });
  const columns = columnSwitch(() => act.columns());
  const catBlock = h('section', { class: 'vs-block', 'aria-labelledby': 'vd-cats' }, cats.el, columns.el, catsHost);
  const el = h('div', { class: 'vd' }, hero, pair, catBlock);

  parity.btn.addEventListener('click', () => act.grade());
  beyond.btn.addEventListener('click', () => act.beyond());
  const bars = laneBars(barsHost, laneBarOpts(c0, lanes0, 'Every app on the same rows'));
  const grid = barGrid(catsHost, categoryGrid(c0, c0.rows, columnsOf(lanes0, false), act.category));

  const update = (c: ComparisonDTO, lanes: Lane[], all: boolean) => {
    const me = lanes.find((l) => l.key === c.product);
    if (!me) return;
    const old = replacedName(c);
    const rivals = lanes.filter((l) => l.role === 'rival');
    const of = me.n < me.total ? `${num(me.n)} of the ${num(me.total)}` : `the ${num(me.total)}`;
    parity.set({
      name: old ? `Parity with ${old}` : 'Parity on the shared features',
      value: pctText(me.pct),
      place: standingLine(me, rivals.map((l) => ({ name: l.name, mark: l }))),
      note: `Counted over ${of} features ${old ? `of ${old}` : 'open apps of this kind share'}. A part counts half.`,
      stars: me.starred ? `${scoreWords(me)}. ${STAR_SHORT}` : '',
      press: [me.tally.none ? `${num(me.tally.none)} missing` : '', me.tally.partial ? `${num(me.tally.partial)} only in part` : ''].filter(Boolean).join(', '),
    });
    const b = me.beyond;
    parity.el.dataset.alone = String(!b.total);
    beyond.set({
      name: old ? `Beyond ${old}` : 'Beyond the shared features',
      value: b.total ? pctText(b.pct) : '',
      place: standingLine(b, rivals.map((l) => ({ name: l.name, mark: l.beyond }))),
      note: b.total
        ? `Counted over ${num(b.total)} ${b.total === 1 ? 'feature' : 'features'} ${old ? `${old} does not have and ${me.name} or an open rival does` : `outside the shared list that ${me.name} or an open rival has`}. Never added to parity.`
        : `No feature ${old ? `that ${old} lacks` : 'outside the shared list'} is recorded yet, so there is no Beyond grade.`,
      stars: scoreWords(b) ? `${scoreWords(b)}.` : '',
      press: b.total ? `See ${b.total === 1 ? 'the feature' : `all ${num(b.total)} features`}` : '',
    });
    bars.update(laneBarOpts(c, lanes, `${me.name}, ${old ? `${old} and ` : ''}its open rivals on the same rows`));
    const derived = lanes.some((l) => l.derived);
    setText(rule, derived ? `${old} is 100% ${BY_DEFINITION}. It is the measure and has no rank.` : old ? `${old} is graded on the same rows as everyone else. It is the measure, so it has no asterisk and no rank.` : 'No single paid product is a fair match, so the rows are the features open apps of this kind share.');

    const rows = inForce(c);
    const gaps: Gap[] = rows.filter((r) => counted(r)).map((row) => ({ row, grade: gradeAt(c, row, c.product), star: starAt(c, row, c.product), who: rivalsWith(c, row, lanes), why: row.gap?.reason || row.grades[c.product]?.evidence || '' }))
      .filter((g) => g.grade === 'none' || g.grade === 'partial')
      .sort((a, b) => (a.grade === b.grade ? 0 : a.grade === 'none' ? -1 : 1));
    setText(fall.title, `Where ${me.name} falls short`);
    setText(fall.sub, gaps.length ? 'Missing features first, then the ones it does only in part.' : '');
    fallList.set(gaps, act.open);
    show(fallNone, !gaps.length);

    const alone: Gap[] = rows.filter((r) => counted(r) && gradeAt(c, r, c.product) === 'full' && rivals.length > 0 && rivals.every((l) => gradeAt(c, r, l.key) === 'none'))
      .map((row) => ({ row, grade: 'full' as ParityGrade, star: starAt(c, row, c.product), who: rowCategory(c, row), why: row.grades[c.product]?.evidence || '' }));
    setText(ahead.title, `What only ${me.name} has here`);
    setText(ahead.sub, alone.length ? `${plural(alone.length, 'feature')} ${old ? `of ${old} ` : ''}that none of the open rivals has.` : '');
    show(ahead.sub, alone.length > 0);
    aheadList.set(alone, act.open);
    show(aheadNone, !alone.length);

    setText(cats.title, 'Parity by category');
    setText(cats.sub, `Every app on the same rows.${me.fit ? ` "Ahead" marks an open rival that does better than ${me.name}.` : ''}${anyStars(c) ? ' The dotted part of a bar is what the grades with an asterisk would add with three sources.' : ''} Press a category to see its rows.`);
    columns.set(lanes, all);
    grid.update(categoryGrid(c, c.rows, columnsOf(lanes, all), act.category));
  };
  update(c0, lanes0, false);
  return { el, update };
}

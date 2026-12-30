import type { ComparisonDTO } from '../../engine/types';
import type { Chart } from '../../ui/charts/core';
import { gradeLegend, laneBars, type LaneBarsOpts } from '../../ui/charts/lanebars';
import { h, setText, show } from '../../ui/dom';
import { columnsOf, columnSwitch } from './columns';
import { byStanding,inForce, nameOf, replacedName, type Lane } from './lanes';
import { createMatrix, type Matrix, type MatrixSort } from './matrix';
import { starNote } from './stars';
import { laneRows } from './verdict';

export interface Beyond {
  el: HTMLElement;
  matrix: Matrix;
  order: () => string[];
  update: (c: ComparisonDTO, lanes: Lane[], all: boolean) => void;
}

export function beyondLanes(lanes: Lane[]): Lane[] {
  const seen = lanes.filter((l) => l.role === 'form' || l.role === 'rival').sort((a, b) => Number(b.role === 'form') - Number(a.role === 'form') || byStanding(a.beyond, b.beyond));
  return [...seen, ...lanes.filter((l) => l.role === 'reference')];
}

export function beyondBars(c: ComparisonDTO, lanes: Lane[]): LaneBarsOpts {
  const rows = laneRows(c, beyondLanes(lanes).filter((l) => l.role !== 'reference'), (l) => l.beyond);
  return { rows, label: `Beyond grade of ${nameOf(c, c.product)} and its open rivals`, heads: ['Extra features', 'Beyond', rows.some((r) => r.place) ? 'Rank' : '', rows.some((r) => r.diff) ? `Points from ${nameOf(c, c.product)}` : ''] };
}

export function createBeyond(c0: ComparisonDTO, lanes0: Lane[], open: (id: string) => void, flip: () => void): Beyond {
  const title = h('h2', { class: 'vs-h', id: 'vs-beyond' });
  const sub = h('p', { class: 'vs-sub' });
  const none = h('p', { class: 'vs-quiet', hidden: true });
  const barsHost = h('div', { class: 'vd-chart' }, gradeLegend());
  const bars: Chart<LaneBarsOpts> = laneBars(barsHost, beyondBars(c0, lanes0));
  let sort: MatrixSort = { key: 'category', dir: 'asc' };
  let ids: string[] = [];
  const matrix = createMatrix({
    label: `Beyond features of ${nameOf(c0, c0.product)} and its rivals, one column per app`,
    flat: true,
    onOpen: open,
    onSort: (key) => {
      sort = sort.key !== key ? { key, dir: 'asc' } : sort.dir === 'asc' ? { key, dir: 'desc' } : { key: 'category', dir: 'asc' };
      arrange();
    },
  });
  const columns = columnSwitch(flip);
  const body = h('div', { class: 'vs-beyondbody' }, barsHost, h('div', { class: 'vs-host' }, columns.el, matrix.el, starNote()));
  const el = h('section', { class: 'vs-block', 'aria-labelledby': 'vs-beyond' }, h('header', { class: 'vs-head' }, title, sub), none, body);
  const arrange = () => {
    ids = matrix.apply({ group: '', sort, section: 'beyond', hit: () => true }).order;
  };
  const update = (c: ComparisonDTO, lanes: Lane[], all: boolean) => {
    const old = replacedName(c);
    const name = nameOf(c, c.product);
    const rows = inForce(c).filter((r) => r.section === 'beyond');
    setText(title, old ? `Beyond ${old}` : 'Beyond the shared features');
    setText(sub, rows.length ? `${old ? `Features ${old} does not have` : 'Features outside the shared list'}, found in ${name} or in one of its open rivals. They have a grade and a rank of their own and are never added to parity.` : '');
    show(sub, rows.length > 0);
    setText(none, `No feature ${old ? `that ${old} lacks` : 'outside the shared list'} is recorded yet, so nobody has a Beyond grade here.`);
    show(none, !rows.length);
    show(body, rows.length > 0);
    bars.update(beyondBars(c, lanes));
    const shown = columnsOf(lanes, all);
    columns.set(lanes, all);
    if (c.lanes.includes(sort.key) && !shown.some((l) => l.key === sort.key)) sort = { key: 'category', dir: 'asc' };
    matrix.setData(c, beyondLanes(shown).map((l) => ({ ...l, ...l.beyond })), rows);
    arrange();
  };
  update(c0, lanes0, false);
  return { el, matrix, order: () => ids, update };
}

import { h, setAttr, setText, show } from '../../ui/dom';
import { plural } from '../../ui/format';
import type { Lane } from './lanes';

const MANY = 8;

function spare(lanes: Lane[]): number {
  return lanes.length > MANY ? lanes.filter((l) => l.role === 'reference').length : 0;
}

export function columnsOf(lanes: Lane[], all: boolean): Lane[] {
  return all || !spare(lanes) ? lanes : lanes.filter((l) => l.role !== 'reference');
}

export interface ColumnSwitch {
  el: HTMLButtonElement;
  set: (lanes: Lane[], all: boolean) => void;
}

export function columnSwitch(press: () => void): ColumnSwitch {
  const el = h('button', { type: 'button', class: 'vd-more vs-columns', hidden: true });
  el.addEventListener('click', press);
  return {
    el,
    set(lanes, all) {
      const n = spare(lanes);
      setText(el, all ? `Hide the ${plural(n, 'app')} for reference` : `Show ${plural(n, 'more app')}, for reference`);
      setAttr(el, 'aria-expanded', String(all));
      show(el, n > 0);
    },
  };
}

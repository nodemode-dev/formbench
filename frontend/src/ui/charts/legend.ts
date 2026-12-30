import { setText } from '../dom';
import { type Chart, htmlPool, seriesColor } from './core';

export interface LegendItem {
  key: string;
  label: string;
  color?: string;
  hollow?: boolean;
}

export interface LegendOpts {
  items: LegendItem[];
  label?: string;
}

export function paintLegend(list: HTMLElement, items: LegendItem[]): void {
  const lis = htmlPool(list, 'li', items.length, (li) => {
    const chip = document.createElement('i');
    chip.setAttribute('aria-hidden', 'true');
    li.append(chip, document.createElement('span'));
  });
  items.forEach((item, i) => {
    const li = lis[i];
    const color = seriesColor(item.key, i, item.color);
    const chip = li.children[0] as HTMLElement;
    if (chip.style.getPropertyValue('--chip') !== color) chip.style.setProperty('--chip', color);
    if (li.dataset.key !== item.key) li.dataset.key = item.key;
    li.toggleAttribute('data-hollow', Boolean(item.hollow));
    setText(li.children[1], item.label);
  });
}

export function legend(host: HTMLElement, opts: LegendOpts): Chart<LegendOpts> {
  const list = document.createElement('ul');
  list.className = 'fb-legend';
  host.appendChild(list);
  const apply = (o: LegendOpts) => {
    if (o.label) list.setAttribute('aria-label', o.label);
    else list.removeAttribute('aria-label');
    paintLegend(list, o.items);
  };
  apply(opts);
  return {
    update: apply,
    destroy: () => list.remove(),
  };
}

export function headLegend(head: HTMLElement, items: LegendItem[] | null): void {
  let list = head.querySelector<HTMLElement>(':scope > .fb-legend');
  if (!items || items.length < 2) {
    list?.remove();
    return;
  }
  if (!list) {
    list = document.createElement('ul');
    list.className = 'fb-legend';
    head.appendChild(list);
  }
  paintLegend(list, items);
}

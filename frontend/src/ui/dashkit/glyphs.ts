import { hasIcon, icon, type IconSize } from '../icons';

const NS = 'http://www.w3.org/2000/svg';

const LOCAL: Record<string, string[]> = {
  calendar: ['M6 5.5h12A1.5 1.5 0 0 1 19.5 7v11a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V7A1.5 1.5 0 0 1 6 5.5z', 'M4.5 10h15', 'M8.5 3.5v4', 'M15.5 3.5v4'],
  caret: ['M7 10l5 5 5-5'],
  check: ['M5.5 12.5l4 4 9-9'],
  'dk-filter': ['M4.5 5.5h15l-5.8 7v5.3l-3.4 1.7v-7z'],
  'dk-search': ['M10.5 4.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12z', 'M15 15l4.5 4.5'],
  'dk-more': ['M6 12h.01', 'M12 12h.01', 'M18 12h.01'],
  'dk-plus': ['M12 5.5v13', 'M5.5 12h13'],
  'dk-bars': ['M6 19.5v-6', 'M10 19.5V9', 'M14 19.5v-9', 'M18 19.5V5.5'],
  dashboard: ['M5 4.5h5.5V11H5z', 'M13.5 4.5H19V8h-5.5z', 'M13.5 11H19v8.5h-5.5z', 'M5 14h5.5v5.5H5z'],
  flows: ['M4.5 6.5h3c4.5 0 4.5 11 9 11h3', 'M4.5 17.5h3c4.5 0 4.5-11 9-11h3', 'M4.5 12h15'],
  history: ['M4.5 12a7.5 7.5 0 1 0 2.2-5.3', 'M4.5 4.5v3.7h3.7', 'M12 8v4.2l2.8 1.8'],
  rivals: ['M8.5 4.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6z', 'M15.5 4.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6z', 'M3.5 19.5c0-3 2.2-5.5 5-5.5s5 2.5 5 5.5', 'M13.6 14.2c.6-.1 1.2-.2 1.9-.2 2.8 0 5 2.5 5 5.5'],
  sources: ['M5.5 5h5a2 2 0 0 1 1.5.7A2 2 0 0 1 13.5 5h5v13.5h-5a1.5 1.5 0 0 0-1.5 1.5 1.5 1.5 0 0 0-1.5-1.5h-5z', 'M12 6v13.5'],
  testing: ['M9.5 4.5h5', 'M10.5 4.5v5L5.8 17.6a1.3 1.3 0 0 0 1.1 1.9h10.2a1.3 1.3 0 0 0 1.1-1.9L13.5 9.5v-5', 'M7.5 14.5h9'],
  board: ['M5 5h14v14H5z', 'M5 10h14', 'M5 14.5h14', 'M10 10v9'],
  table: ['M5 5h14v14H5z', 'M5 9.5h14', 'M5 14h14', 'M10 9.5V19'],
};

export function glyph(name: string, size: IconSize = 's'): SVGSVGElement {
  const paths = LOCAL[name];
  if (!paths) return icon(hasIcon(name) ? name : 'dot', size);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', `ic ic-${size}`);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of paths) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

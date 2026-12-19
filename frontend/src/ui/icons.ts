import family from '../../../design/icons.json';

export interface IconDef {
  viewBox?: string;
  fill?: boolean;
  paths: string[];
}

const circle = (cx: number, cy: number, r: number): string => `M${cx} ${cy - r}a${r} ${r} 0 1 1 0 ${2 * r}a${r} ${r} 0 1 1 0 ${-2 * r}z`;

const OWN: Record<string, IconDef> = {
  overview: { paths: ['M5.5 4h4A1.5 1.5 0 0 1 11 5.5v4A1.5 1.5 0 0 1 9.5 11h-4A1.5 1.5 0 0 1 4 9.5v-4A1.5 1.5 0 0 1 5.5 4z', 'M14.5 4h4A1.5 1.5 0 0 1 20 5.5v1A1.5 1.5 0 0 1 18.5 8h-4A1.5 1.5 0 0 1 13 6.5v-1A1.5 1.5 0 0 1 14.5 4z', 'M14.5 11h4a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-4a1.5 1.5 0 0 1-1.5-1.5v-6a1.5 1.5 0 0 1 1.5-1.5z', 'M5.5 14h4a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 4 18.5v-3A1.5 1.5 0 0 1 5.5 14z'] },
  rankings: { paths: ['M3.5 20h17', 'M5 20v-6h4.5v6', 'M9.5 20V9h5v11', 'M14.5 20v-8H19v8'] },
  compare: { paths: ['M12 4v16', 'M4 7h5', 'M15 7h5', 'M4 12h3', 'M15 12h5', 'M4 17h4', 'M15 17h2'] },
  test: { paths: ['M9 4.5h6a1 1 0 0 1 1 1V7H8V5.5a1 1 0 0 1 1-1z', 'M8 6H6.5A1.5 1.5 0 0 0 5 7.5v11A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-11A1.5 1.5 0 0 0 17.5 6H16', 'M9 13.5l2 2 4-4'] },
  bug: { paths: ['M12 7.5c2.5 0 4 1.8 4 4.5v2.5a4 4 0 0 1-8 0V12c0-2.7 1.5-4.5 4-4.5z', 'M9.5 8.5L8 6.5', 'M14.5 8.5L16 6.5', 'M8 13H4.5', 'M16 13h3.5', 'M8.3 16.5l-2.8 1.8', 'M15.7 16.5l2.8 1.8', 'M12 11v7'] },
  idea: { paths: ['M9.5 17.5h5', 'M10.5 20.5h3', 'M12 3.5a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2v1.1h5v-1.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3.5z'] },
  feature: { paths: ['M12 3.5v4', 'M12 16.5v4', 'M3.5 12h4', 'M16.5 12h4', 'M6 6l2.5 2.5', 'M15.5 15.5L18 18', 'M18 6l-2.5 2.5', 'M8.5 15.5L6 18'] },
  feedback: { paths: ['M5.5 5h13A1.5 1.5 0 0 1 20 6.5v8a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 3.5V16A1.5 1.5 0 0 1 4 14.5v-8A1.5 1.5 0 0 1 5.5 5z'] },
  comment: { paths: ['M6 5.5h12A1.5 1.5 0 0 1 19.5 7v7.5A1.5 1.5 0 0 1 18 16h-6.5l-4 3.5V16H6a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 6 5.5z', 'M8.5 9.5h7', 'M8.5 12.5h4.5'] },
  polls: { paths: ['M4 6.5h11', 'M4 12h16', 'M4 17.5h7'] },
  pulse: { paths: ['M3.5 12h4l2.5-6 4 12 2.5-6h4'] },
  up: { paths: ['M12 19V5.5', 'M6.5 11L12 5.5l5.5 5.5'] },
  down: { paths: ['M12 5v13.5', 'M6.5 13l5.5 5.5 5.5-5.5'] },
  agree: { paths: [circle(12, 12, 8.5), 'M8.5 12.2l2.3 2.3 4.7-4.7'] },
  disagree: { paths: [circle(12, 12, 8.5), 'M9.5 9.5l5 5', 'M14.5 9.5l-5 5'] },
  star: { paths: ['M12 4l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.4l-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z'] },
  'star-fill': { fill: true, paths: ['M12 3.2l2.7 5.4 6 .9-4.35 4.2 1 5.95L12 16.85 6.65 19.65l1-5.95L3.3 9.5l6-.9z'] },
  verified: { paths: ['M12 3.5l7 2.8v5.2c0 4.3-3 7.6-7 9-4-1.4-7-4.7-7-9V6.3z', 'M9 12l2.2 2.2L15.5 10'] },
  ticket: { paths: ['M4.5 6h15A.5.5 0 0 1 20 6.5V9a3 3 0 0 0 0 6v2.5a.5.5 0 0 1-.5.5h-15a.5.5 0 0 1-.5-.5V15a3 3 0 0 0 0-6V6.5a.5.5 0 0 1 .5-.5z', 'M14 7v1.5', 'M14 11.25v1.5', 'M14 15.5V17'] },
  branch: { paths: [circle(7, 5, 2), circle(7, 19, 2), circle(17, 7, 2), 'M7 7v10', 'M17 9c0 4.5-5 4.5-9.2 7.3'] },
  key: { paths: [circle(15, 9, 4), 'M12.2 11.8L4.5 19.5', 'M7 17l2 2', 'M9.2 14.8l1.8 1.8'] },
  passkey: { paths: [circle(9, 8, 3.5), 'M3.5 19.5c.6-3.3 2.8-5 5.5-5s3.1.6 4 1.6', circle(17.5, 13.5, 2.2), 'M17.5 15.7v4.3', 'M17.5 18.5h1.7'] },
  user: { paths: [circle(12, 8, 4), 'M4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5'] },
  bell: { paths: ['M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z', 'M10 20.5h4'] },
  search: { paths: [circle(10.5, 10.5, 6), 'M15 15l5 5'] },
  menu: { paths: ['M4 7h16', 'M4 12h16', 'M4 17h16'] },
  close: { paths: ['M6 6l12 12', 'M18 6L6 18'] },
  plus: { paths: ['M12 5v14', 'M5 12h14'] },
  minus: { paths: ['M5 12h14'] },
  edit: { paths: ['M14.5 5.5l4 4L9 19H5v-4z', 'M12.5 7.5l4 4'] },
  trash: { paths: ['M4.5 7h15', 'M9.5 7V4.5h5V7', 'M6.5 7l1 12.5h9l1-12.5', 'M10 11v5', 'M14 11v5'] },
  eye: { paths: ['M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z', circle(12, 12, 2.5)] },
  'eye-off': { paths: ['M2.5 12s3.5-6.5 9.5-6.5c1.6 0 3 .4 4.2 1M21.5 12s-3.5 6.5-9.5 6.5c-1.6 0-3-.4-4.2-1', 'M4 4l16 16'] },
  lock: { paths: ['M7.5 11V8a4.5 4.5 0 0 1 9 0v3', 'M6.5 11h11a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5v-6A1.5 1.5 0 0 1 6.5 11z'] },
  flag: { paths: ['M5.5 20.5V4.5', 'M5.5 5H17l-2.5 4 2.5 4H5.5'] },
  filter: { paths: ['M4 6h16', 'M7 12h10', 'M10 18h4'] },
  sort: { paths: ['M8 5v14', 'M5 16l3 3 3-3', 'M16 19V5', 'M13 8l3-3 3 3'] },
  'chevron-right': { paths: ['M9.5 6l6 6-6 6'] },
  'chevron-left': { paths: ['M14.5 6l-6 6 6 6'] },
  'chevron-up': { paths: ['M6 14.5l6-6 6 6'] },
  'arrow-left': { paths: ['M19 12H5', 'M11 6l-6 6 6 6'] },
  link: { paths: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'] },
  upload: { paths: ['M12 15.5v-11', 'M7.5 9L12 4.5 16.5 9', 'M4.5 15v3A1.5 1.5 0 0 0 6 19.5h12a1.5 1.5 0 0 0 1.5-1.5v-3'] },
  image: { paths: ['M5.5 5h13A1.5 1.5 0 0 1 20 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5v-11A1.5 1.5 0 0 1 5.5 5z', 'M4.5 16L9 11.5l3.5 3.5 2.5-2.5 4.5 4.5', circle(15.5, 9, 1.5)] },
  file: { paths: ['M7.5 3.5h6L18 8v11a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V5a1.5 1.5 0 0 1 1.5-1.5z', 'M13.5 3.5V8H18'] },
  clock: { paths: [circle(12, 12, 8.5), 'M12 7.5V12l3 2'] },
  agent: { paths: ['M7.5 8h9A2.5 2.5 0 0 1 19 10.5v6a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 16.5v-6A2.5 2.5 0 0 1 7.5 8z', 'M12 8V5', 'M9.5 12.5v1.5', 'M14.5 12.5v1.5', 'M2.5 12.5v2.5', 'M21.5 12.5v2.5'] },
  refresh: { paths: ['M19.5 12a7.5 7.5 0 1 1-2.2-5.3', 'M19.5 4.5v4h-4'] },
  share: { paths: ['M12 15V4.5', 'M8 8.5l4-4 4 4', 'M7 11.5H5.5A1.5 1.5 0 0 0 4 13v5.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V13a1.5 1.5 0 0 0-1.5-1.5H17'] },
  bookmark: { paths: ['M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z'] },
  trophy: { paths: ['M8 4h8v5a4 4 0 0 1-8 0z', 'M8 6H5v1.5a3 3 0 0 0 3 3', 'M16 6h3v1.5a3 3 0 0 1-3 3', 'M12 13v3.5', 'M8.5 20h7', 'M10 16.5h4V20h-4z'] },
  chart: { paths: ['M5 19v-8', 'M10 19V5', 'M15 19v-6', 'M20 19V8'] },
  list: { paths: ['M9 6.5h11', 'M9 12h11', 'M9 17.5h11', 'M4.5 6.5h.01', 'M4.5 12h.01', 'M4.5 17.5h.01'] },
  info: { paths: [circle(12, 12, 8.5), 'M12 11v5', 'M12 7.75h.01'] },
  alert: { paths: ['M10.3 5.2a2 2 0 0 1 3.4 0l7.1 12.3a2 2 0 0 1-1.7 3H4.9a2 2 0 0 1-1.7-3z', 'M12 9.5V14', 'M12 17h.01'] },
  signout: { paths: ['M14 4.5h4A1.5 1.5 0 0 1 19.5 6v12a1.5 1.5 0 0 1-1.5 1.5h-4', 'M10 8l-4 4 4 4', 'M6 12h9'] },
  more: { fill: true, paths: [circle(6, 12, 1.6), circle(12, 12, 1.6), circle(18, 12, 1.6)] },
  dot: { fill: true, paths: [circle(12, 12, 3)] },
  minimize: { paths: ['M4 12h16'] },
  fold: { paths: ['M4 5.5h16', 'M4 18.5h16', 'M9 9l3 3-3 3', 'M14 12h6'] },
  history: { paths: ['M4.5 12a7.5 7.5 0 1 0 2.2-5.3', 'M4.5 4.5v4h4', 'M12 8v4l2.5 1.5'] },
  gauge: { paths: ['M4.5 17a8.5 8.5 0 1 1 15 0', 'M12 13l3.5-4'] },
  home: { paths: ['M4 11l8-6.5 8 6.5', 'M6 9.5V19a1 1 0 0 0 1 1h3.5v-5h3v5H17a1 1 0 0 0 1-1V9.5'] },
  stage: { paths: ['M4.5 5h15A1.5 1.5 0 0 1 21 6.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 15.5v-9A1.5 1.5 0 0 1 4.5 5z', 'M8.5 20.5h7', 'M10.5 8.5v5l4-2.5z'] },
  gear: { paths: ['M18.24 9.86L20.43 10.29L20.43 13.71L18.24 14.14L17.93 14.9L19.17 16.75L16.75 19.17L14.9 17.93L14.14 18.24L13.71 20.43L10.29 20.43L9.86 18.24L9.1 17.93L7.25 19.17L4.83 16.75L6.07 14.9L5.76 14.14L3.57 13.71L3.57 10.29L5.76 9.86L6.07 9.1L4.83 7.25L7.25 4.83L9.1 6.07L9.86 5.76L10.29 3.57L13.71 3.57L14.14 5.76L14.9 6.07L16.75 4.83L19.17 7.25L17.93 9.1z', circle(12, 12, 2.6)] },
  'side-fold': { paths: ['M5.5 4.5h13A1.5 1.5 0 0 1 20 6v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18V6a1.5 1.5 0 0 1 1.5-1.5z', 'M9.5 4.5v15'] },
};

const ICONS: Record<string, IconDef> = { ...(family as Record<string, IconDef>), ...OWN };
const NS = 'http://www.w3.org/2000/svg';
const STROKE: Record<string, string> = { fill: 'none', stroke: 'currentColor', 'stroke-width': '1.75', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };

export type IconSize = 's' | 'm';

export function hasIcon(name: string): boolean {
  return name in ICONS;
}

export function icon(name: string, size: IconSize = 'm', extraClass = ''): SVGSVGElement {
  const def = ICONS[name] ?? ICONS.dot;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', `ic ic-${size}${extraClass ? ` ${extraClass}` : ''}`);
  svg.setAttribute('viewBox', def.viewBox ?? '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (def.fill) svg.setAttribute('fill', 'currentColor');
  else for (const [k, v] of Object.entries(STROKE)) svg.setAttribute(k, v);
  for (const d of def.paths) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

export function iconHTML(name: string, size: IconSize = 'm', extraClass = ''): string {
  const def = ICONS[name] ?? ICONS.dot;
  const paint = def.fill ? 'fill="currentColor"' : Object.entries(STROKE).map(([k, v]) => `${k}="${v}"`).join(' ');
  const paths = def.paths.map((d) => `<path d="${d}"/>`).join('');
  return `<svg class="ic ic-${size}${extraClass ? ` ${extraClass}` : ''}" viewBox="${def.viewBox ?? '0 0 24 24'}" ${paint} aria-hidden="true" focusable="false">${paths}</svg>`;
}

export function iconNames(): string[] {
  return Object.keys(ICONS).sort();
}

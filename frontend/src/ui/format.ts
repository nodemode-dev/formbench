const UNITS: [number, Intl.RelativeTimeFormatUnit][] = [
  [60, 'second'],
  [60, 'minute'],
  [24, 'hour'],
  [7, 'day'],
  [4.345, 'week'],
  [12, 'month'],
  [Number.POSITIVE_INFINITY, 'year'],
];
const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const DAY = /^\d{4}-\d\d-\d\d$/;
const dateFmt = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', day: 'numeric' });
const dayFmt = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const dateTimeFmt = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const numFmt = new Intl.NumberFormat('en-US');

export function parseTime(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(DAY.test(iso) ? `${iso}T00:00:00Z` : /(?:Z|[+-]\d\d:?\d\d)$/i.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function relTime(iso: string | null | undefined): string {
  const d = parseTime(iso);
  if (!d) return '';
  let delta = (d.getTime() - Date.now()) / 1000;
  for (const [step, unit] of UNITS) {
    if (Math.abs(delta) < step) return rtf.format(Math.round(delta), unit);
    delta /= step;
  }
  return dateFmt.format(d);
}

export function shortDate(iso: string | null | undefined): string {
  const d = parseTime(iso);
  return d ? (DAY.test(iso ?? '') ? dayFmt : dateFmt).format(d) : '';
}

export function dateTime(iso: string | null | undefined): string {
  const d = parseTime(iso);
  return d ? dateTimeFmt.format(d) : '';
}

export function num(n: number | null | undefined): string {
  return n === null || n === undefined ? '' : numFmt.format(n);
}

export function pct(n: number | null | undefined): string {
  return n === null || n === undefined ? 'n/a' : `${Math.round(n)}%`;
}

export function pts(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}

export function plural(n: number, one: string, many?: string): string {
  return `${num(n)} ${n === 1 ? one : many ?? `${one}s`}`;
}

export function joinAnd(items: string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export function timeEl(iso: string | null | undefined): HTMLTimeElement {
  const el = document.createElement('time');
  const d = parseTime(iso);
  if (d) {
    el.dateTime = d.toISOString();
    el.title = dateTimeFmt.format(d);
    el.textContent = relTime(iso);
  }
  return el;
}

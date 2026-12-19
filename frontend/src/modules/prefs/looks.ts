export const SCALE_KEY = 'formbench-ui-scale';
export const MOTION_KEY = 'formbench-motion';
export const SCALES = [90, 100, 110, 125] as const;

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    return;
  }
}

export function readScale(): number {
  const n = Number(stored(SCALE_KEY));
  return (SCALES as readonly number[]).includes(n) ? n : 100;
}

export function readMotion(): boolean {
  return stored(MOTION_KEY) === 'reduce';
}

export function scaleFactor(): number {
  return readScale() / 100;
}

function paintScale(n: number): void {
  const root = document.documentElement;
  const want = n === 100 ? null : String(n);
  if (root.getAttribute('data-ui-scale') !== want) {
    if (want === null) root.removeAttribute('data-ui-scale');
    else root.setAttribute('data-ui-scale', want);
  }
}

function paintMotion(reduce: boolean): void {
  const root = document.documentElement;
  if (reduce && root.getAttribute('data-motion') !== 'reduce') root.setAttribute('data-motion', 'reduce');
  if (!reduce && root.hasAttribute('data-motion')) root.removeAttribute('data-motion');
}

export function setScale(n: number): void {
  store(SCALE_KEY, n === 100 ? null : String(n));
  paintScale(n);
  window.dispatchEvent(new CustomEvent('fb:ui-scale', { detail: { scale: n } }));
}

export function setMotion(reduce: boolean): void {
  store(MOTION_KEY, reduce ? 'reduce' : null);
  paintMotion(reduce);
}

export function lessMotion(): boolean {
  return readMotion() || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function applyLooks(): void {
  paintScale(readScale());
  paintMotion(readMotion());
  window.addEventListener('storage', (e) => {
    if (e.key === SCALE_KEY) paintScale(readScale());
    if (e.key === MOTION_KEY) paintMotion(readMotion());
  });
}

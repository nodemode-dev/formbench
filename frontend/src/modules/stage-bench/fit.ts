const CHECKED_WIDTH = 1180;
const SMALLEST = 0.72;

const TIGHTEST = 0.5;
const WIDEST = 2200;

export interface Fitted {
  scale(): number;
  widen(by: number): boolean;
  narrow(): void;
}

export function fitFrames(host: HTMLElement): Fitted {
  let last = '';
  let scale = 1;
  let extra = 0;
  const wideAt = (w: number, more: number): number => (more
    ? Math.min(Math.max(CHECKED_WIDTH, w) + more, Math.round(w / TIGHTEST), WIDEST)
    : Math.min(CHECKED_WIDTH, Math.round(w / SMALLEST)));
  const fit = (): void => {
    const w = host.clientWidth;
    const tall = host.clientHeight;
    if (!w || !tall) return;
    const wide = wideAt(w, extra);
    const now = w >= wide ? '' : `${wide}|${w}|${tall}`;
    if (now === last) return;
    last = now;
    scale = now ? w / wide : 1;
    if (!now) {
      host.removeAttribute('data-fit');
      return;
    }
    host.style.setProperty('--fb-app-w', `${wide}px`);
    host.style.setProperty('--fb-app-h', `${Math.round(tall / scale)}px`);
    host.style.setProperty('--fb-app-scale', String(scale));
    host.setAttribute('data-fit', '');
  };
  new ResizeObserver(fit).observe(host);
  return {
    scale: () => scale,
    widen: (by) => {
      const w = host.clientWidth;
      if (by <= 0 || wideAt(w, extra + by) <= wideAt(w, extra)) return false;
      extra += by;
      fit();
      return true;
    },
    narrow: () => {
      if (!extra) return;
      extra = 0;
      fit();
    },
  };
}

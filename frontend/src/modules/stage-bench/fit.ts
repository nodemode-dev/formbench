const CHECKED_WIDTH = 1180;
const SMALLEST = 0.72;

export interface Fitted {
  scale(): number;
}

export function fitFrames(host: HTMLElement): Fitted {
  let last = '';
  let scale = 1;
  const fit = (): void => {
    const w = host.clientWidth;
    const tall = host.clientHeight;
    if (!w || !tall) return;
    const wide = Math.min(CHECKED_WIDTH, Math.round(w / SMALLEST));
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
  return { scale: () => scale };
}

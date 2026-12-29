export const WINDOW_HEADER = 'x-formbench-window-key';

let key = '';
const waiting = new Set<(value: string) => void>();

export function windowKey(): string {
  return key;
}

export function keyHeader(): Record<string, string> {
  return key ? { [WINDOW_HEADER]: key } : {};
}

export function setWindowKey(value: string): void {
  key = value;
  if (!value) return;
  for (const tell of [...waiting]) tell(value);
  waiting.clear();
}

export function whenKey(limit: number): Promise<string> {
  if (key) return Promise.resolve(key);
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => { waiting.delete(tell); resolve(''); }, limit);
    const tell = (value: string): void => { window.clearTimeout(timer); resolve(value); };
    waiting.add(tell);
  });
}

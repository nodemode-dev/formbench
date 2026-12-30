import { BASE } from './base';
import { keyHeader } from './window-key';

interface Bridge { save(token: string, path: string, name: string, mime: string): void }
type Win = Window & { __FORM_PLATFORM__?: { os?: string }; FormbenchAndroid?: Bridge; __formbenchAndroidDone?: (token: string, text: string) => void };

const WAIT = 10 * 60_000;
const page = window as Win;
const waiting = new Map<string, (text: string) => void>();
let serial = 0;

export const onAndroid = (): boolean => page.__FORM_PLATFORM__?.os === 'android';

export function saveSheet(path: string, name: string, mime: string): Promise<string> {
  const bridge = page.FormbenchAndroid;
  if (!bridge) return Promise.resolve('');
  page.__formbenchAndroidDone ??= (token, text) => {
    waiting.get(token)?.(text);
    waiting.delete(token);
  };
  const token = `s${++serial}`;
  return new Promise((done) => {
    const timer = window.setTimeout(() => { waiting.delete(token); done(''); }, WAIT);
    waiting.set(token, (text) => { window.clearTimeout(timer); done(text); });
    bridge.save(token, path, name, mime);
  });
}

export async function saveBlob(blob: Blob, name: string): Promise<void> {
  if (!onAndroid()) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  const res = await fetch(`${BASE}/api/android/outbox?name=${encodeURIComponent(name)}`, { method: 'POST', credentials: 'same-origin', headers: { ...keyHeader(), 'content-type': 'application/octet-stream' }, body: blob });
  if (!res.ok) return;
  const held = await res.json() as { path: string; name: string };
  await saveSheet(held.path, held.name, blob.type || 'application/octet-stream');
}

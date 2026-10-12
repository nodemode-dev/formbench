import { cmd } from '../../engine/client';
import { setMe } from '../../engine/session';
import type { Me, Role } from '../../engine/types';
import { h, setAttr, setText, show } from '../../ui/dom';
import { roleLabel } from '../../ui/badges';

interface Face {
  handle: string;
  display_name?: string;
  avatar_url: string | null;
}

export interface AvatarBox {
  el: HTMLElement;
  set: (face: Face | null) => void;
}

export function avatarBox(size: 'm' | 'l'): AvatarBox {
  const letter = h('span', { class: 'ac-av-letter', 'aria-hidden': 'true' });
  const img = h('img', { class: 'ac-av-img', alt: '', decoding: 'async', hidden: true });
  const el = h('span', { class: `avatar avatar-${size} ac-av` }, letter, img);
  let src = '';
  img.addEventListener('load', () => setAttr(el, 'data-img', 'ready'));
  img.addEventListener('error', () => {
    show(img, false);
    setAttr(el, 'data-img', null);
  });
  const set = (face: Face | null) => {
    setText(letter, (face?.handle ?? '').slice(0, 1).toUpperCase());
    setAttr(el, 'title', face ? face.display_name || face.handle : null);
    const next = face?.avatar_url ?? '';
    if (next === src) return;
    src = next;
    setAttr(el, 'data-img', null);
    if (!next) {
      img.removeAttribute('src');
      show(img, false);
      return;
    }
    img.src = next;
    show(img, true);
    if (img.complete && img.naturalWidth > 0) setAttr(el, 'data-img', 'ready');
  };
  return { el, set };
}

export function roleTag(): { el: HTMLElement; set: (role: Role) => void } {
  const el = h('span', { class: 'role-badge ac-role' });
  return {
    el,
    set: (role) => {
      setAttr(el, 'data-role', role);
      setText(el, roleLabel(role));
    },
  };
}

export function safeNext(value: string | null | undefined): string {
  const text = (value ?? '').trim();
  if (!text.startsWith('/') || text.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(text)) return '/';
  const path = text.split(/[?#]/, 1)[0];
  if (path.startsWith('/api/') || path.replace(/\/+$/, '') === '/signin') return '/';
  return text;
}

export function handleProblem(handle: string): string | null {
  if (handle.length < 3 || handle.length > 32) return 'A handle is 3 to 32 characters long.';
  if (!/^[a-z0-9-]+$/.test(handle)) return 'Use lowercase letters, digits and hyphens only.';
  if (handle.startsWith('-') || handle.endsWith('-')) return 'Start and end with a letter or a digit.';
  if (handle.includes('--')) return 'Avoid two hyphens in a row.';
  return null;
}

export async function refreshMe(): Promise<Me | null> {
  const fresh = await cmd<Me | null>('account.me');
  setMe(fresh);
  return fresh;
}

export function retitle(text: string): void {
  setText(document.getElementById('fr-title'), text);
  const full = text ? `${text} · FormRanker` : 'FormRanker';
  if (document.title !== full) document.title = full;
}

export function readWho(): string {
  try {
    return (localStorage.getItem('formranker-who') ?? '').split(':')[0];
  } catch {
    return '';
  }
}

const AVATAR_KEY = 'formranker-ac-avatar';

export function readAvatar(): string | null {
  try {
    return localStorage.getItem(AVATAR_KEY);
  } catch {
    return null;
  }
}

export function writeAvatar(url: string | null): void {
  try {
    if (url) localStorage.setItem(AVATAR_KEY, url);
    else localStorage.removeItem(AVATAR_KEY);
  } catch {
    return;
  }
}

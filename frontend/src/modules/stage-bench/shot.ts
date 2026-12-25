import { h, setAttr, setText, show } from '../../ui/dom';
import { icon } from '../../ui/icons';

const LONGEST = 1600;
const LIMIT = 1_500_000;
const TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export interface ShotPicker {
  el: HTMLElement;
  file(): File | null;
  take(data: DataTransfer | null): boolean;
  clear(): void;
}

async function shrink(source: Blob): Promise<Blob> {
  const image = await createImageBitmap(source);
  try {
    let scale = Math.min(1, LONGEST / Math.max(image.width, image.height));
    if (scale === 1 && source.size <= LIMIT && TYPES.includes(source.type)) return source;
    for (let i = 0; i < 6; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
      const made = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.86));
      if (made && made.size <= LIMIT) return made;
      scale *= 0.75;
    }
  } finally {
    image.close();
  }
  throw new Error('That picture is too large to keep.');
}

export function makeShotPicker(onError: (message: string) => void): ShotPicker {
  const input = h('input', { type: 'file', accept: TYPES.join(','), hidden: true, tabindex: '-1' });
  const thumb = h('img', { class: 'fb-shot-thumb', alt: '', hidden: true });
  const mark = icon('image', 'm');
  const label = h('span', { class: 'fb-shot-label', text: 'Add a picture' });
  const hint = h('span', { class: 'fb-shot-hint', text: 'Paste, drop or choose' });
  const pick = h('button', { class: 'fb-shot-pick', type: 'button' }, h('span', { class: 'fb-shot-frame' }, mark, thumb), h('span', { class: 'fb-shot-words' }, label, hint));
  const drop = h('button', { class: 'icon-btn fb-shot-drop', type: 'button', 'aria-label': 'Remove the picture', title: 'Remove the picture', disabled: true }, icon('close', 's'));
  const el = h('div', { class: 'fb-shot' }, pick, drop, input);
  let held: File | null = null;
  let url = '';
  let turn = 0;

  const paint = (): void => {
    show(thumb, held !== null);
    setAttr(mark, 'data-off', held ? '' : null);
    setText(label, held ? 'Picture added' : 'Add a picture');
    setText(hint, held ? `${Math.max(1, Math.round(held.size / 1024))} KB. Choose again to replace it` : 'Paste, drop or choose');
    drop.disabled = held === null;
  };
  const clear = (): void => {
    turn++;
    held = null;
    if (url) URL.revokeObjectURL(url);
    url = '';
    thumb.removeAttribute('src');
    paint();
  };
  const set = async (source: File): Promise<void> => {
    const mine = ++turn;
    try {
      const made = await shrink(source);
      if (mine !== turn) return;
      const ext = made.type === 'image/png' ? 'png' : made.type === 'image/jpeg' ? 'jpg' : 'webp';
      held = new File([made], `check.${ext}`, { type: made.type });
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(held);
      thumb.src = url;
      paint();
    } catch (err) {
      if (mine === turn) onError(err instanceof Error && err.message.startsWith('That') ? err.message : 'That file could not be read as a picture.');
    }
  };
  const take = (data: DataTransfer | null): boolean => {
    const found = Array.from(data?.files ?? []).find((f) => f.type.startsWith('image/'));
    if (!found) return false;
    void set(found);
    return true;
  };

  pick.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) void set(file);
  });
  drop.addEventListener('click', clear);
  el.addEventListener('dragover', (e) => {
    if (!Array.from(e.dataTransfer?.items ?? []).some((i) => i.kind === 'file')) return;
    e.preventDefault();
    setAttr(el, 'data-over', '');
  });
  el.addEventListener('dragleave', () => setAttr(el, 'data-over', null));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    setAttr(el, 'data-over', null);
    if (!take(e.dataTransfer)) onError('Drop a PNG, JPEG or WebP picture.');
  });

  return { el, file: () => held, take, clear };
}

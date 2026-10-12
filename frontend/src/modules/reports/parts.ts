import { CLIENT_HEADER, cmd, events } from '../../engine/client';
import { requireSignIn } from '../../engine/session';
import type { AttachmentDTO, CommentDTO, ReportKind } from '../../engine/types';
import type { AttachmentPicker } from '../../app/registry';
import { render } from '../../app/registry';
import { busy, h, keyed, setText, show } from '../../ui/dom';
import { textArea } from '../../ui/fields';
import { icon } from '../../ui/icons';
import { accountLink } from '../../ui/badges';
import { timeEl } from '../../ui/format';
import { markdown } from '../../ui/markdown';
import { openDialog, toast } from '../../ui/overlay';

export interface KindMeta {
  value: ReportKind;
  label: string;
  plural: string;
  icon: string;
  blurb: string;
}

export const KINDS: KindMeta[] = [
  { value: 'bug', label: 'Bug', plural: 'Bugs', icon: 'bug', blurb: 'Something is broken or behaves wrongly.' },
  { value: 'feature', label: 'Feature', plural: 'Features', icon: 'feature', blurb: 'Something an app should be able to do.' },
  { value: 'idea', label: 'Idea', plural: 'Ideas', icon: 'idea', blurb: 'A thought worth discussing, big or small.' },
  { value: 'feedback', label: 'Site feedback', plural: 'Site feedback', icon: 'feedback', blurb: 'Something about FormRanker itself.' },
];

export function kindMeta(kind: string): KindMeta {
  return KINDS.find((k) => k.value === kind) ?? KINDS[0];
}

export function errMsg(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'Something went wrong. Try again.';
}

export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

export async function uploadFile(file: File): Promise<AttachmentDTO> {
  const body = new FormData();
  body.append('file', file);
  const res = await fetch('/api/attachments', { method: 'POST', credentials: 'same-origin', headers: { [CLIENT_HEADER]: 'window' }, body });
  let data: Record<string, unknown> | null = null;
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const why = data ? data.error ?? data.detail : '';
    throw new Error(typeof why === 'string' && why ? why : `Upload failed (${res.status})`);
  }
  return data as unknown as AttachmentDTO;
}

export function makePicker(): AttachmentPicker {
  const items: AttachmentDTO[] = [];
  const input = h('input', { type: 'file', multiple: true, hidden: true, accept: 'image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,.txt,.log,.json' });
  const add = h('button', { class: 'btn btn-small', type: 'button' }, icon('upload', 's'), h('span', { text: 'Add screenshots or files' }));
  const list = h('ul', { class: 'rp-picked' });
  const note = h('p', { class: 'rp-hint', text: 'Images, short videos, text and log files. A picture usually saves everyone a round trip.' });
  const draw = () => keyed(list, items, {
    key: (a) => String(a.id),
    create: (a) => {
      const drop = h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Remove ${a.name}` }, icon('close', 's'));
      drop.addEventListener('click', () => {
        const at = items.findIndex((x) => x.id === a.id);
        if (at >= 0) items.splice(at, 1);
        draw();
      });
      return h('li', { class: 'rp-picked-item' }, icon(a.mime.startsWith('image/') ? 'image' : 'file', 's'), h('span', { class: 'rp-picked-name', text: a.name }), h('span', { class: 'rp-muted', text: fmtSize(a.size) }), drop);
    },
  });
  add.addEventListener('click', () => {
    if (requireSignIn('Sign in to attach files')) input.click();
  });
  input.addEventListener('change', () => {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;
    void busy(add, async () => {
      for (const file of files) {
        if (items.length >= 10) {
          toast('You can attach up to 10 files.', 'fault');
          break;
        }
        try {
          items.push(await uploadFile(file));
          draw();
        } catch (err) {
          toast(`${file.name}: ${errMsg(err)}`, 'fault');
        }
      }
    });
  });
  const el = h('div', { class: 'rp-picker' }, h('div', { class: 'rp-picker-bar' }, add, input), list, note);
  return { el, ids: () => items.map((a) => a.id), clear: () => { items.length = 0; draw(); } };
}

export function makeAttachmentList(items: AttachmentDTO[]): HTMLElement {
  const el = h('div', { class: 'rp-attachments' });
  for (const a of items) {
    if (a.mime.startsWith('image/')) {
      const img = h('img', { src: a.url, alt: a.name, loading: 'lazy', decoding: 'async' });
      if (a.width) img.setAttribute('width', String(a.width));
      if (a.height) img.setAttribute('height', String(a.height));
      el.appendChild(h('a', { class: 'rp-shot', href: a.url, target: '_blank', rel: 'noopener', title: a.name }, img));
    } else if (a.mime.startsWith('video/')) {
      el.appendChild(h('video', { class: 'rp-video', src: a.url, controls: true, preload: 'metadata' }));
    } else {
      el.appendChild(h('a', { class: 'rp-file', href: a.url, target: '_blank', rel: 'noopener' }, icon('file', 's'), h('span', { text: a.name }), h('span', { class: 'rp-muted', text: fmtSize(a.size) })));
    }
  }
  return el;
}

export function makeFlag(target: string): HTMLElement {
  const btn = h('button', { class: 'btn btn-ghost btn-small', type: 'button' }, icon('flag', 's'), h('span', { text: 'Flag' }));
  btn.addEventListener('click', () => {
    if (!requireSignIn('Sign in to flag content')) return;
    const reason = textArea({ rows: 4, maxLength: 1000, placeholder: 'What is wrong with this? A sentence is plenty.' });
    openDialog({
      title: 'Flag for the maintainers',
      body: h('div', { class: 'form' }, h('p', { class: 'dialog-text', text: 'Flags go to the maintainers, who will take a look. Thanks for keeping this place friendly.' }), reason),
      actions: [
        { label: 'Cancel' },
        {
          label: 'Send flag',
          primary: true,
          onClick: async () => {
            if (!reason.value.trim()) {
              reason.focus();
              return true;
            }
            try {
              await cmd('flags.create', { target, reason: reason.value.trim() });
              toast('Thanks, the maintainers will take a look.', 'ok');
            } catch (err) {
              toast(errMsg(err), 'fault');
              return true;
            }
          },
        },
      ],
    });
  });
  return btn;
}

export function makeReportButton(opts: { product?: string | null; row?: string | null; kind?: string; label?: string }): HTMLElement {
  const q = new URLSearchParams();
  if (opts.kind) q.set('kind', opts.kind);
  if (opts.product) q.set('product', opts.product);
  if (opts.row) q.set('row', opts.row);
  const qs = q.toString();
  return h('a', { class: 'btn btn-small rp-report-btn', href: `/reports/new${qs ? `?${qs}` : ''}` }, icon('plus', 's'), h('span', { text: opts.label ?? 'Report a problem' }));
}

function makeComposer(placeholder: string, label: string, submit: (body: string) => Promise<void>, onCancel?: () => void): HTMLElement {
  const ta = textArea({ rows: 3, placeholder, maxLength: 5000 });
  const btn = h('button', { class: 'btn btn-primary btn-small', type: 'button', text: label });
  btn.addEventListener('click', () => {
    const body = ta.value.trim();
    if (!body) {
      ta.focus();
      return;
    }
    if (!requireSignIn('Sign in to join the conversation')) return;
    void busy(btn, async () => {
      try {
        await submit(body);
        ta.value = '';
      } catch (err) {
        toast(errMsg(err), 'fault');
      }
    });
  });
  const cancel = onCancel ? h('button', { class: 'btn btn-ghost btn-small', type: 'button', text: 'Cancel' }) : null;
  cancel?.addEventListener('click', onCancel as () => void);
  return h('div', { class: 'rp-composer' }, ta, h('div', { class: 'actions' }, btn, cancel, h('span', { class: 'rp-muted', text: 'Markdown works here.' })));
}

export function makeComments(target: string): HTMLElement {
  let all: CommentDTO[] = [];
  let seen = false;
  const count = h('span', { class: 'rp-count', text: '' });
  const list = h('div', { class: 'rp-comments-list' });
  const empty = h('p', { class: 'empty', text: 'No comments yet. Say hello, add what you found, or ask a question.' });
  const kids = (id: number) => all.filter((c) => c.parent === id);

  const syncReplies = (el: HTMLElement, c: CommentDTO) => {
    const box = el.querySelector<HTMLElement>(':scope > .rp-replies');
    if (!box) return;
    keyed(box, kids(c.id), { key: (x) => String(x.id), create: (x) => commentEl(x, false) });
  };
  const commentEl = (c: CommentDTO, root: boolean): HTMLElement => {
    const body = c.hidden ? h('p', { class: 'rp-muted', text: 'A moderator hid this comment.' }) : markdown(c.body);
    const replies = h('div', { class: 'rp-replies' });
    const slot = h('div', { class: 'rp-reply-slot', hidden: true });
    const replyBtn = root ? h('button', { class: 'btn btn-ghost btn-small', type: 'button', text: 'Reply' }) : null;
    replyBtn?.addEventListener('click', () => {
      if (!slot.firstChild) {
        slot.appendChild(makeComposer('Write a reply', 'Reply', async (text) => {
          await cmd('comments.add', { target, body: text, parent: c.id });
          show(slot, false);
          await load();
        }, () => show(slot, false)));
      }
      const opening = slot.hidden === true;
      show(slot, opening);
      if (opening) slot.querySelector('textarea')?.focus();
    });
    const el = h('article', { class: 'rp-comment' },
      h('header', { class: 'rp-comment-head' }, accountLink(c.account), timeEl(c.created_at), c.edited_at ? h('span', { class: 'rp-muted', text: 'edited' }) : null),
      body,
      h('div', { class: 'rp-comment-foot' }, c.hidden ? null : render('upvote', `comment:${c.id}`, null), replyBtn),
      slot, replies);
    syncReplies(el, c);
    return el;
  };
  const paint = () => {
    const roots = all.filter((c) => c.parent === null);
    keyed(list, roots, { key: (c) => String(c.id), create: (c) => commentEl(c, true), update: syncReplies });
    show(empty, all.length === 0);
    setText(count, all.length ? String(all.length) : '');
  };
  const load = async () => {
    try {
      all = await cmd<CommentDTO[]>('comments.list', { target });
      paint();
    } catch {
      show(empty, all.length === 0);
    }
  };
  const el = h('section', { class: 'rp-comments' },
    h('h3', { class: 'section-title' }, 'Conversation ', count),
    list, empty,
    makeComposer('Add to the conversation', 'Post comment', async (text) => {
      await cmd('comments.add', { target, body: text });
      await load();
    }));
  const off = events.on('comment', (e) => {
    if (e.target !== target) return;
    if (el.isConnected) {
      seen = true;
      void load();
    } else if (seen) off();
  });
  void load();
  return el;
}

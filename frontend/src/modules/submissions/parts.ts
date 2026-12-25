import { withBase } from '../../app/base';
import { CLIENT_HEADER } from '../../engine/client';
import type { AttachmentDTO } from '../../engine/types';
import { h } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { openDialog } from '../../ui/overlay';
import type { BenchSystem } from './types';

const SIDES = [2200, 1800, 1440, 1150, 920, 740];
const QUALITY = [0.86, 0.82, 0.78, 0.74, 0.7, 0.66];

export function size(bytes: number): string {
  return bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
}

const PLAIN = /^[0-9A-Za-z.]{1,20}$/;

export function shownSystem(s: BenchSystem): BenchSystem {
  return { ...s, os_version: PLAIN.test(s.os_version) ? s.os_version : '', arch: PLAIN.test(s.arch) ? s.arch : '' };
}

export function systemText(s: BenchSystem): string {
  const os = s.os_version.startsWith(s.os) ? s.os_version : `${s.os} ${s.os_version}`.trim();
  return [os, s.arch].filter(Boolean).join(', ');
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function picture(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.decoding = 'async';
  img.src = withBase(url);
  await img.decode();
  return img;
}

export async function smallerCopy(url: string, target: number): Promise<number> {
  const img = await picture(url);
  const long = Math.max(img.naturalWidth, img.naturalHeight, 1);
  let found: Blob | null = null;
  for (let i = 0; i < SIDES.length; i += 1) {
    const scale = Math.min(1, SIDES[i] / long);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const webp = await encode(canvas, 'image/webp', QUALITY[i]);
    found = webp?.type === 'image/webp' ? webp : await encode(canvas, 'image/jpeg', QUALITY[i]);
    if (found && found.size <= target) break;
  }
  if (!found || found.size > target) throw new Error('This picture could not be made small enough.');
  const body = new FormData();
  body.append('file', new File([found], `copy.${found.type === 'image/webp' ? 'webp' : 'jpg'}`, { type: found.type }));
  const res = await fetch('/api/attachments', { method: 'POST', credentials: 'same-origin', headers: { [CLIENT_HEADER]: 'window' }, body });
  if (!res.ok) throw new Error('The smaller copy could not be kept.');
  return ((await res.json()) as AttachmentDTO).id;
}

export function thumb(label: string): HTMLButtonElement {
  const img = h('img', { class: 'sb-thumb-img', alt: '', decoding: 'async', hidden: true });
  const button = h('button', { class: 'sb-thumb', type: 'button', 'aria-label': `Look at the picture on ${label}` }, img);
  button.addEventListener('click', () => {
    if (!img.src) return;
    openDialog({ title: label, body: h('img', { class: 'sb-full', src: img.src, alt: `The picture on ${label}` }), wide: true });
  });
  return button;
}

export function setThumb(button: HTMLElement, url: string): void {
  const src = withBase(url);
  const img = button.querySelector('img');
  if (!img || img.getAttribute('src') === src) return;
  img.src = src;
  img.hidden = false;
}

export function seenTags(guided: boolean, commandSeen: boolean): HTMLElement | null {
  if (!guided && !commandSeen) return null;
  return h('span', { class: 'sb-tags' },
    guided ? h('span', { class: 'sb-tag' }, icon('test', 's'), 'Guide followed') : null,
    commandSeen ? h('span', { class: 'sb-tag' }, icon('agree', 's'), 'Command seen') : null);
}

export function webLink(href: string, label: string): HTMLAnchorElement {
  return h('a', { class: 'link-btn', href, target: '_blank', rel: 'noopener noreferrer', text: label });
}

export function said(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'Something went wrong. Try again.';
}

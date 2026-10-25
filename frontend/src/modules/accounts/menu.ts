import { contributed, provide } from '../../app/registry';
import { postJSON, publicConfig } from '../../engine/client';
import { atLeast, me, onMe, setMe } from '../../engine/session';
import type { AccountRef, Me } from '../../engine/types';
import { h, setAttr, setText, show } from '../../ui/dom';
import { num } from '../../ui/format';
import { icon } from '../../ui/icons';
import { openPopover, toast, type PopoverHandle } from '../../ui/overlay';
import { avatarBox, readAvatar, readWho, roleTag, writeAvatar } from './parts';

function accountButton(): HTMLElement {
  const face = avatarBox('m');
  const btn = h('button', { class: 'icon-btn ac-btn', type: 'button', 'aria-label': 'Your account', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, face.el);
  const who = readWho();
  face.set(who ? { handle: who, avatar_url: readAvatar() } : null);

  const menuFace = avatarBox('m');
  const name = h('div', { class: 'ac-menu-name' });
  const handle = h('span', { class: 'ac-menu-handle' });
  const role = roleTag();
  const rep = h('span', { class: 'ac-menu-rep num' });
  const profile = h('a', { class: 'menu-item', href: '/', role: 'menuitem' }, icon('user', 's'), h('span', { text: 'Your profile' }));
  const settings = h('a', { class: 'menu-item', href: '/settings', role: 'menuitem' }, icon('settings', 's'), h('span', { text: 'Settings' }));
  const extra = h('div', { class: 'ac-menu-extra' });
  const signOut = h('button', { class: 'menu-item', type: 'button', role: 'menuitem' }, icon('signout', 's'), h('span', { text: 'Sign out' }));
  const signOutSep = h('div', { class: 'menu-sep' });
  void publicConfig().then((cfg) => {
    show(signOut, !cfg.local);
    show(signOutSep, !cfg.local);
  }).catch(() => undefined);
  const content = h('div', { class: 'ac-menu' },
    h('div', { class: 'ac-menu-head' }, menuFace.el, h('div', { class: 'ac-menu-who' }, name, h('div', { class: 'ac-menu-sub' }, handle, role.el, rep))),
    h('div', { class: 'menu', role: 'menu' }, profile, settings, extra, signOutSep, signOut));
  let pop: PopoverHandle | null = null;
  let extraFor: number | null = null;

  const fillExtra = (account: AccountRef) => {
    if (extraFor === account.id) return;
    extraFor = account.id;
    extra.replaceChildren(...contributed('account.menu').map((p) => {
      const node = p.render(account);
      node.dataset.minRole = p.minRole ?? '';
      return node;
    }));
  };
  const gateExtra = () => {
    for (const node of Array.from(extra.children) as HTMLElement[]) {
      const need = node.dataset.minRole as AccountRef['role'] | '';
      show(node, !need || atLeast(need));
    }
  };

  const patch = (m: Me | null) => {
    face.set(m);
    menuFace.set(m);
    writeAvatar(m?.avatar_url ?? null);
    setAttr(btn, 'aria-label', m ? `Your account, ${m.display_name || m.handle}` : 'Your account');
    if (!m) {
      pop?.close();
      return;
    }
    setText(name, m.display_name || m.handle);
    setText(handle, `@${m.handle}`);
    role.set(m.role);
    setText(rep, `${num(m.reputation)} rep`);
    setAttr(profile, 'href', `/u/${encodeURIComponent(m.handle)}`);
    if (!pop) fillExtra(m);
    gateExtra();
  };

  btn.addEventListener('click', () => {
    if (pop) {
      pop.close();
      return;
    }
    const m = me();
    if (!m) return;
    fillExtra(m);
    gateExtra();
    pop = openPopover(btn, content, { align: 'end', width: '17rem', onClose: () => { pop = null; } });
  });
  content.addEventListener('click', (e) => {
    if ((e.target as Element).closest('a[href]')) pop?.close();
  });
  signOut.addEventListener('click', async () => {
    pop?.close();
    try {
      await postJSON('/api/auth/logout', {});
    } catch (err) {
      toast((err as Error).message, 'fault');
      return;
    }
    setMe(null);
    toast('Signed out', 'ok');
  });
  onMe(patch);
  if (me()) patch(me());
  return btn;
}

provide('account', accountButton);

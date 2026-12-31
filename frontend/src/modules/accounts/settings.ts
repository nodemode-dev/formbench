import { onAndroid } from '../../app/android';
import { contribute } from '../../app/registry';
import { cmd, postJSON } from '../../engine/client';
import { atLeast, me, onMe } from '../../engine/session';
import type { AccountRef, Me, PasskeyDTO, Profile, Role, Scope, TokenDTO } from '../../engine/types';
import { busy, h, keyed, setAttr, setText, show, type KeyedOptions } from '../../ui/dom';
import { checkbox, field, select, textArea, textInput } from '../../ui/fields';
import { relTime, shortDate } from '../../ui/format';
import { icon } from '../../ui/icons';
import { confirmDialog, openDialog, toast } from '../../ui/overlay';
import { roleLabel } from '../../ui/badges';
import { githubPanel } from './github';
import { avatarBox, refreshMe, roleTag } from './parts';
import { createPasskey, describeFailure, passkeysSupported, type CreationOptionsJSON } from './webauthn';

const fault = (err: unknown) => toast(describeFailure(err), 'fault');

function keyedAll<T>(list: HTMLElement, items: T[], opts: KeyedOptions<T> & { update: (el: HTMLElement, item: T) => void }): void {
  keyed(list, items, { key: opts.key, update: opts.update, create: (item) => {
    const el = opts.create(item);
    opts.update(el, item);
    return el;
  } });
}

function profilePanel(): HTMLElement {
  const wrap = h('div', { class: 'reserve ac-panel', style: '--reserve: 32rem' });
  const m = me();
  if (!m) return wrap;
  void cmd<Profile>('account.get', { handle: m.handle }).then((p) => {
    const nameInput = textInput({ value: p.display_name === p.handle ? '' : p.display_name, maxLength: 80, placeholder: p.handle });
    const bioInput = textArea({ value: p.bio, rows: 5, maxLength: 2000, placeholder: 'What you test, which apps you use, what you care about.' });
    const rows = h('div', { class: 'ac-link-rows' });
    const addBtn = h('button', { class: 'btn btn-small btn-ghost', type: 'button' }, icon('plus', 's'), 'Add a link');
    const addRow = (label = '', url = '') => {
      const l = textInput({ value: label, maxLength: 40, placeholder: 'Label' });
      const u = textInput({ value: url, maxLength: 300, placeholder: 'https://', type: 'url' });
      const del = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Remove this link' }, icon('trash', 's'));
      const row = h('div', { class: 'ac-link-row' }, l, u, del);
      del.addEventListener('click', () => {
        row.remove();
        show(addBtn, rows.children.length < 5);
      });
      rows.appendChild(row);
      show(addBtn, rows.children.length < 5);
    };
    p.links.forEach((l) => addRow(l.label, l.url));
    addBtn.addEventListener('click', () => addRow());
    show(addBtn, rows.children.length < 5);
    const save = h('button', { class: 'btn btn-primary', type: 'button', text: 'Save profile' });
    save.addEventListener('click', () => void busy(save, async () => {
      const links = (Array.from(rows.children) as HTMLElement[]).map((r) => {
        const [l, u] = Array.from(r.querySelectorAll('input'));
        return { label: l.value.trim(), url: u.value.trim() };
      }).filter((x) => x.label || x.url);
      try {
        const fresh = await cmd<Me>('account.update', { display_name: nameInput.value, bio: bioInput.value, links });
        await refreshMe().catch(() => fresh);
        toast('Profile saved', 'ok');
      } catch (err) {
        fault(err);
      }
    }));
    wrap.appendChild(h('div', { class: 'form ac-form' },
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: 'Handle' }), h('p', { class: 'ac-static' }, `@${p.handle}`), h('p', { class: 'field-hint', text: 'Handles cannot be changed.' })),
      field('Display name', nameInput, 'Shown beside your handle. Leave empty to show the handle.'),
      field('Bio', bioInput, 'Markdown works. Up to 2000 characters.'),
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: 'Links' }), rows, h('div', null, addBtn)),
      h('div', { class: 'field', hidden: !!m.owner }, h('span', { class: 'field-label', text: 'Email' }), h('p', { class: 'ac-static', text: me()?.email ?? 'No email on file' }), h('p', { class: 'field-hint', text: 'Private. It comes from your GitHub account and is never shown on your profile.' })),
      h('div', { class: 'actions' }, save, h('a', { class: 'btn btn-ghost', href: `/u/${encodeURIComponent(p.handle)}`, text: 'View your profile' }))));
  }).catch(fault);
  return wrap;
}

function signInPanel(): HTMLElement {
  const ghText = h('span');
  const ghLink = h('a', { class: 'link-btn', target: '_blank', rel: 'noopener noreferrer', hidden: true });
  const gh = h('div', { class: 'ac-status' }, icon('branch', 's'), h('div', null, ghText, ' ', ghLink));
  const patchGh = (m: Me | null) => {
    setText(ghText, m?.github_login ? 'Linked to GitHub as' : 'Not linked to GitHub. This account signs in with passkeys.');
    show(ghLink, !!m?.github_login);
    if (m?.github_login) {
      setText(ghLink, `@${m.github_login}`);
      setAttr(ghLink, 'href', `https://github.com/${encodeURIComponent(m.github_login)}`);
    }
  };
  patchGh(me());
  onMe(patchGh);
  const list = h('div', { class: 'list ac-list' });
  const empty = h('div', { class: 'empty', hidden: true, text: 'No passkeys yet. Add one to sign in without GitHub.' });
  const add = h('button', { class: 'btn btn-small', type: 'button' }, icon('plus', 's'), 'Add a passkey');
  const load = async () => {
    const items = await cmd<PasskeyDTO[]>('passkeys.list');
    show(empty, items.length === 0);
    show(list, items.length > 0);
    keyedAll(list, items, {
      key: (p) => String(p.id),
      create: (p) => {
        const name = h('div', { class: 'list-title' });
        const meta = h('div', { class: 'list-meta' });
        const rename = h('button', { class: 'btn btn-small btn-ghost', type: 'button', text: 'Rename' });
        const remove = h('button', { class: 'btn btn-small btn-ghost', type: 'button', text: 'Remove' });
        const row = h('div', { class: 'list-row' }, icon('passkey'), h('div', { class: 'list-main' }, name, meta), h('div', { class: 'actions' }, rename, remove));
        rename.addEventListener('click', () => {
          const input = textInput({ value: name.textContent ?? '', maxLength: 80 });
          openDialog({ title: 'Rename passkey', body: field('Name', input), actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, onClick: async () => {
            try {
              const out = await cmd<PasskeyDTO>('passkeys.rename', { id: p.id, name: input.value });
              setText(name, out.name);
              return false;
            } catch (err) {
              fault(err);
              return true;
            }
          } }] });
        });
        remove.addEventListener('click', async () => {
          if (!(await confirmDialog('Remove passkey?', `${name.textContent} will no longer sign in to FormBench.`, 'Remove', true))) return;
          try {
            await cmd('passkeys.remove', { id: p.id });
            await load();
            await refreshMe();
            toast('Passkey removed', 'ok');
          } catch (err) {
            fault(err);
          }
        });
        return row;
      },
      update: (el, p) => {
        setText(el.querySelector('.list-title'), p.name);
        setText(el.querySelector('.list-meta'), `Added ${shortDate(p.created_at)} · ${p.last_used_at ? `last used ${relTime(p.last_used_at)}` : 'not used yet'}`);
      },
    });
  };
  add.addEventListener('click', () => void busy(add, async () => {
    if (!passkeysSupported()) return fault(new Error('This browser cannot create passkeys here.'));
    try {
      const options = await postJSON<CreationOptionsJSON>('/api/auth/passkey/register/options', {});
      const credential = await createPasskey(options);
      await postJSON('/api/auth/passkey/register/verify', { credential });
      await load();
      await refreshMe();
      toast('Passkey added', 'ok');
    } catch (err) {
      fault(err);
    }
  }));
  void load().catch(fault);
  return h('div', { class: 'ac-panel' },
    h('div', { class: 'section' }, h('h3', { class: 'section-title', text: 'GitHub' }), gh),
    h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h3', { class: 'section-title', text: 'Passkeys' }), add),
      h('p', { class: 'ac-note', text: 'A passkey signs you in with your device fingerprint, face or PIN. Add one on each device you use.' }),
      h('div', { class: 'reserve', style: '--reserve: 4.5rem' }, list, empty)));
}

const SCOPE_INFO: { scope: Scope; label: string; role?: Role }[] = [
  { scope: 'read', label: 'read · read reports, results and your notifications' },
  { scope: 'test', label: 'test · run test sessions and record results' },
  { scope: 'report', label: 'report · file reports, comment, vote, follow and answer polls' },
  { scope: 'maintain', label: 'maintain · triage reports, edit parity rows, resolve proposals', role: 'maintainer' },
  { scope: 'admin', label: 'admin · change roles and site rules', role: 'admin' },
];

function createTokenDialog(onCreated: () => void): void {
  const name = textInput({ maxLength: 80, placeholder: 'Claude Code on my laptop' });
  const boxes = SCOPE_INFO.filter((s) => !s.role || atLeast(s.role)).map((s) => ({ s, box: checkbox(s.label, s.scope !== 'maintain' && s.scope !== 'admin') }));
  const expiry = select([{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '365', label: '1 year' }, { value: '', label: 'Never' }], '90');
  const create = h('button', { class: 'btn btn-primary', type: 'button', text: 'Create token' });
  const cancel = h('button', { class: 'btn', type: 'button', text: 'Cancel' });
  const form = h('div', { class: 'form' }, field('Name', name, 'What the token is for, so you can recognise it later.'),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: 'Scopes' }), h('div', { class: 'ac-scopes' }, ...boxes.map((b) => b.box.el)),
      h('p', { class: 'field-hint', text: 'A token never does more than your role allows.' })),
    field('Expires', expiry), h('div', { class: 'actions ac-dialog-actions' }, cancel, create));
  const value = h('input', { class: 'input mono', readonly: true, 'aria-label': 'Your new token' });
  const header = h('code', { class: 'ac-code' });
  const copy = h('button', { class: 'btn', type: 'button' }, icon('copy', 's'), 'Copy');
  const done = h('button', { class: 'btn btn-primary', type: 'button', text: 'Done' });
  const result = h('div', { class: 'form', hidden: true },
    h('p', { class: 'ac-alert ac-alert-ok', text: 'Copy this token now. FormBench shows it only once.' }),
    h('div', { class: 'ac-copy' }, value, copy),
    h('div', { class: 'ac-guide' },
      h('p', null, 'MCP endpoint: ', h('code', { class: 'ac-code', text: `${location.origin}/mcp` })),
      h('p', null, 'Send this header with every request: ', header),
      h('p', { class: 'ac-note', text: 'Setup for Claude Code, Codex and Cursor lives in the formbench skill pack.' })),
    h('div', { class: 'actions ac-dialog-actions' }, done));
  const dlg = openDialog({ title: 'Create an access token', body: h('div', null, form, result) });
  cancel.addEventListener('click', () => dlg.close());
  done.addEventListener('click', () => dlg.close());
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(value.value);
      toast('Token copied', 'ok');
    } catch {
      value.select();
    }
  });
  create.addEventListener('click', () => void busy(create, async () => {
    const scopes = boxes.filter((b) => b.box.input.checked).map((b) => b.s.scope);
    try {
      const out = await cmd<{ token: string; info: TokenDTO }>('tokens.create', { name: name.value, scopes, expires_days: expiry.value ? Number(expiry.value) : null });
      value.value = out.token;
      setText(header, `Authorization: Bearer ${out.token}`);
      show(form, false);
      show(result, true);
      value.focus();
      value.select();
      onCreated();
    } catch (err) {
      fault(err);
    }
  }));
}

function tokensPanel(): HTMLElement {
  const list = h('div', { class: 'list ac-list' });
  const empty = h('div', { class: 'empty', hidden: true, text: 'No tokens yet. Create one to connect Claude Code, Codex or Cursor.' });
  const load = async () => {
    const items = await cmd<TokenDTO[]>('tokens.list');
    show(empty, items.length === 0);
    show(list, items.length > 0);
    keyedAll(list, items, {
      key: (t) => String(t.id),
      create: (t) => {
        const revoke = h('button', { class: 'btn btn-small btn-ghost', type: 'button', text: 'Revoke' });
        const row = h('div', { class: 'list-row' }, icon('key'), h('div', { class: 'list-main' }, h('div', { class: 'list-title' }), h('div', { class: 'list-meta' })), revoke);
        revoke.addEventListener('click', async () => {
          if (!(await confirmDialog('Revoke token?', `Agents using ${t.name} stop working immediately.`, 'Revoke', true))) return;
          try {
            await cmd('tokens.revoke', { id: t.id });
            await load();
            toast('Token revoked', 'ok');
          } catch (err) {
            fault(err);
          }
        });
        return row;
      },
      update: (el, t) => {
        const expired = !!t.expires_at && Date.parse(t.expires_at) < Date.now();
        setText(el.querySelector('.list-title'), `${t.name} · ${t.prefix}…`);
        setText(el.querySelector('.list-meta'), [t.scopes.join(', '), `created ${shortDate(t.created_at)}`, t.last_used_at ? `last used ${relTime(t.last_used_at)}` : 'never used',
          t.expires_at ? `${expired ? 'expired' : 'expires'} ${shortDate(t.expires_at)}` : 'no expiry'].join(' · '));
      },
    });
  };
  const create = h('button', { class: 'btn btn-small', type: 'button' }, icon('plus', 's'), 'Create a token');
  create.addEventListener('click', () => createTokenDialog(() => void load().catch(fault)));
  void load().catch(fault);
  return h('div', { class: 'ac-panel section' },
    h('div', { class: 'section-head' }, h('h3', { class: 'section-title', text: 'Access tokens' }), create),
    h('p', { class: 'ac-note', text: 'Personal access tokens let coding agents such as Claude Code, Codex and Cursor act as you through FormBench\'s MCP endpoint. Each token carries only the scopes you choose.' }),
    h('div', { class: 'reserve', style: '--reserve: 4.5rem' }, list, empty));
}

const ROLES: Role[] = ['banned', 'tester', 'verified', 'maintainer', 'admin'];

function accountsPanel(): HTMLElement {
  const q = h('input', { class: 'input', type: 'search', placeholder: 'Search by handle, name or email', 'aria-label': 'Search accounts' });
  const filter = select([{ value: '', label: 'All roles' }, ...ROLES.map((r) => ({ value: r, label: roleLabel(r) }))], '');
  const list = h('div', { class: 'list ac-list' });
  const empty = h('div', { class: 'empty', hidden: true, text: 'No accounts match.' });
  let seq = 0;
  let timer = 0;
  const load = async () => {
    const mine = ++seq;
    const items = await cmd<AccountRef[]>('accounts.list', { q: q.value.trim() || null, role: filter.value || null, limit: 100 });
    if (mine !== seq) return;
    show(empty, items.length === 0);
    show(list, items.length > 0);
    keyedAll(list, items, {
      key: (a) => String(a.id),
      create: (a) => {
        const face = avatarBox('m');
        const tag = roleTag();
        const pick = select(ROLES.map((r) => ({ value: r, label: roleLabel(r) })), a.role);
        pick.setAttribute('aria-label', `Role for @${a.handle}`);
        const row = h('div', { class: 'list-row ac-acct-row' }, face.el,
          h('div', { class: 'list-main' }, h('a', { class: 'list-title', href: `/u/${encodeURIComponent(a.handle)}` }), h('div', { class: 'list-meta' }, h('span', { class: 'ac-acct-handle' }), tag.el)), pick);
        (row as HTMLElement & { _ac?: unknown })._ac = { face, tag };
        pick.addEventListener('change', async () => {
          const to = pick.value as Role;
          const from = pick.dataset.role as Role;
          const ok = await confirmDialog('Change role?', `Make @${a.handle} ${roleLabel(to).toLowerCase()}?${to === 'banned' ? ' They can still read but cannot post, vote or test.' : ''}`, 'Change role', to === 'banned');
          if (!ok) {
            pick.value = from;
            return;
          }
          try {
            const out = await cmd<AccountRef>('roles.set', { handle: a.handle, role: to });
            pick.dataset.role = out.role;
            tag.set(out.role);
            toast(`@${a.handle} is now ${roleLabel(out.role).toLowerCase()}`, 'ok');
          } catch (err) {
            pick.value = from;
            fault(err);
          }
        });
        return row;
      },
      update: (el, a) => {
        const parts = (el as HTMLElement & { _ac?: { face: ReturnType<typeof avatarBox>; tag: ReturnType<typeof roleTag> } })._ac;
        parts?.face.set(a);
        parts?.tag.set(a.role);
        setText(el.querySelector('.list-title'), a.display_name || a.handle);
        setText(el.querySelector('.ac-acct-handle'), `@${a.handle} · ${a.reputation} rep`);
        const pick = el.querySelector('select') as HTMLSelectElement;
        if (pick.dataset.role !== a.role) {
          pick.dataset.role = a.role;
          pick.value = a.role;
        }
      },
    });
  };
  q.addEventListener('input', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void load().catch(fault), 200);
  });
  filter.addEventListener('change', () => void load().catch(fault));
  void load().catch(fault);
  return h('div', { class: 'ac-panel section' }, h('div', { class: 'ac-admin-bar' }, q, filter), h('div', { class: 'reserve', style: '--reserve: 20rem' }, list, empty));
}

contribute('settings.panels', { id: 'profile', label: 'Profile', order: 10, icon: 'user', render: profilePanel });
if (document.documentElement.hasAttribute('data-local')) contribute('settings.panels', { id: 'github', label: 'GitHub', order: 20, icon: 'branch', render: githubPanel });
else contribute('settings.panels', { id: 'signin', label: 'Sign-in', order: 20, icon: 'passkey', render: signInPanel });
if (!onAndroid()) contribute('settings.panels', { id: 'tokens', label: 'Access tokens', order: 30, icon: 'key', render: tokensPanel });
contribute('admin.panels', { id: 'accounts', label: 'Accounts and roles', order: 20, icon: 'user', render: accountsPanel });

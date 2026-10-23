import { stripBase } from '../../app/base';
import { registerView } from '../../app/registry';
import { navigate } from '../../app/router';
import { postJSON, publicConfig } from '../../engine/client';
import { me, onMe, ready, setMe } from '../../engine/session';
import type { Me, PublicConfig } from '../../engine/types';
import { busy, h, setAttr, setText, show } from '../../ui/dom';
import { field, segmented, select, textInput } from '../../ui/fields';
import { icon } from '../../ui/icons';
import { openDialog, toast, type DialogHandle } from '../../ui/overlay';
import { handleProblem, refreshMe, safeNext } from './parts';
import { createPasskey, describeFailure, getPasskey, passkeysSupported, type CreationOptionsJSON, type RequestOptionsJSON } from './webauthn';

const ERRORS: Record<string, string> = {
  github: 'GitHub sign-in is not set up on this server. Use a passkey instead.',
  state: 'That sign-in link expired or was opened in another browser. Try again.',
  denied: 'GitHub sign-in was cancelled.',
  exchange: 'GitHub did not confirm the sign-in. Try again in a moment.',
  profile: 'GitHub did not share your profile. Try again in a moment.',
  busy: 'Too many sign-in attempts. Wait a minute and try again.',
  server: 'Something went wrong while signing you in. Try again.',
};

const FALLBACK: PublicConfig = { name: 'FormRanker', version: '', env: '', public_url: '', sign_in: { github: false, passkeys: true, dev: false }, tickets: { github_app: false, token: false }, settings: {} };

interface Panel {
  el: HTMLElement;
  setMode: (mode: 'join' | 'in') => void;
  setNext: (next: string) => void;
  setError: (code: string | null) => void;
  setReason: (text: string) => void;
  focus: () => void;
}

function wide(tag: 'a' | 'button', label: string, iconName: string, primary: boolean): HTMLElement {
  const attrs: Record<string, unknown> = { class: `btn ac-wide${primary ? ' btn-primary' : ''}` };
  if (tag === 'button') attrs.type = 'button';
  return h(tag, attrs, icon(iconName, 's'), h('span', { text: label }));
}

function buildPanel(cfg: PublicConfig, done: (m: Me) => void): Panel {
  let next = '/';
  const reason = h('p', { class: 'ac-lede', text: 'Reading FormRanker is open to everyone. Sign in to test apps, report bugs, vote and comment.' });
  const alert = h('p', { class: 'ac-alert', role: 'alert', hidden: true });
  const githubLinks: HTMLAnchorElement[] = [];
  const githubBlock = (note: string) => {
    if (!cfg.sign_in.github) return null;
    const a = wide('a', 'Continue with GitHub', 'branch', true) as HTMLAnchorElement;
    a.dataset.native = '';
    githubLinks.push(a);
    return h('div', { class: 'ac-group' }, a, h('p', { class: 'ac-note', text: note }));
  };
  const fail = (err: unknown) => toast(describeFailure(err), 'fault');
  const finish = async () => {
    const fresh = await refreshMe();
    if (!fresh) throw new Error('Signing in did not complete. Try again.');
    done(fresh);
  };

  const passkeyBtn = wide('button', 'Sign in with a passkey', 'passkey', !cfg.sign_in.github) as HTMLButtonElement;
  passkeyBtn.addEventListener('click', () => void busy(passkeyBtn, async () => {
    if (!passkeysSupported()) return fail(new Error('This browser cannot use passkeys here. Try another browser or sign in with GitHub.'));
    try {
      const options = await postJSON<RequestOptionsJSON>('/api/auth/passkey/login/options', {});
      const credential = await getPasskey(options);
      await postJSON('/api/auth/passkey/login/verify', { credential });
      await finish();
    } catch (err) {
      fail(err);
    }
  }));

  const handleInput = textInput({ maxLength: 32, placeholder: 'ada-lovelace', name: 'handle' });
  handleInput.autocomplete = 'username';
  handleInput.spellcheck = false;
  const nameInput = textInput({ maxLength: 80, placeholder: 'Ada Lovelace', name: 'display_name' });
  const handleField = field('Handle', handleInput, 'Your public name in links, as in /u/handle. 3 to 32 lowercase letters, digits or hyphens.');
  const hint = handleField.querySelector('.field-hint') as HTMLElement;
  const hintText = hint.textContent ?? '';
  handleInput.addEventListener('input', () => {
    const lower = handleInput.value.toLowerCase().replace(/\s+/g, '-');
    if (lower !== handleInput.value) handleInput.value = lower;
    setText(hint, hintText);
    setAttr(hint, 'data-invalid', null);
  });
  const createBtn = wide('button', 'Create an account with a passkey', 'passkey', !cfg.sign_in.github) as HTMLButtonElement;
  createBtn.addEventListener('click', () => {
    const handle = handleInput.value.trim().replace(/^@/, '').toLowerCase();
    const problem = handleProblem(handle);
    if (problem) {
      setText(hint, problem);
      setAttr(hint, 'data-invalid', '');
      handleInput.focus();
      return;
    }
    void busy(createBtn, async () => {
      if (!passkeysSupported()) return fail(new Error('This browser cannot create passkeys here. Try another browser or sign in with GitHub.'));
      try {
        const options = await postJSON<CreationOptionsJSON>('/api/auth/passkey/signup/options', { handle, display_name: nameInput.value.trim() || null });
        const credential = await createPasskey(options);
        await postJSON('/api/auth/passkey/signup/verify', { credential });
        await finish();
      } catch (err) {
        fail(err);
      }
    });
  });

  passkeyBtn.classList.remove('btn-primary');
  createBtn.classList.remove('btn-primary');
  const emailInput = textInput({ maxLength: 120, placeholder: 'you@example.com', type: 'email', name: 'email' });
  emailInput.autocomplete = 'email';
  const joinPass = textInput({ type: 'password', maxLength: 200, name: 'new-password' });
  joinPass.autocomplete = 'new-password';
  const loginInput = textInput({ maxLength: 120, placeholder: 'handle or email', name: 'login' });
  loginInput.autocomplete = 'username';
  loginInput.spellcheck = false;
  const loginPass = textInput({ type: 'password', maxLength: 200, name: 'current-password' });
  loginPass.autocomplete = 'current-password';
  const joinBtn = h('button', { class: 'btn btn-primary ac-wide', type: 'submit', text: 'Join free' });
  const loginBtn = h('button', { class: 'btn btn-primary ac-wide', type: 'submit', text: 'Sign in' });
  const joinForm = h('form', { class: 'form ac-pass', novalidate: true },
    handleField,
    field('Display name', nameInput, 'Optional. Shown beside your handle.'),
    field('Email', emailInput, 'Optional. Lets you sign in with your email too.'),
    field('Password', joinPass, 'At least 8 characters.'),
    joinBtn);
  const loginForm = h('form', { class: 'form ac-pass', novalidate: true, hidden: true },
    field('Handle or email', loginInput),
    field('Password', loginPass),
    loginBtn);
  joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const handle = handleInput.value.trim().replace(/^@/, '').toLowerCase();
    const problem = handleProblem(handle);
    if (problem) {
      setText(hint, problem);
      setAttr(hint, 'data-invalid', '');
      handleInput.focus();
      return;
    }
    if (joinPass.value.length < 8) return fail(new Error('Use a password of at least 8 characters.'));
    const body: Record<string, string> = { handle, password: joinPass.value };
    if (nameInput.value.trim()) body.display_name = nameInput.value.trim();
    if (emailInput.value.trim()) body.email = emailInput.value.trim();
    void busy(joinBtn, async () => {
      try {
        await postJSON('/api/auth/password/signup', body);
        await finish();
      } catch (err) {
        fail(err);
      }
    });
  });
  loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!loginInput.value.trim() || !loginPass.value) return fail(new Error('Enter your handle or email, and your password.'));
    void busy(loginBtn, async () => {
      try {
        await postJSON('/api/auth/password/login', { login: loginInput.value.trim(), password: loginPass.value });
        await finish();
      } catch (err) {
        fail(err);
      }
    });
  });
  const other = h('details', { class: 'ac-other' },
    h('summary', { text: 'Other ways to sign in (optional)' }),
    githubBlock('Links your reports and test results to your GitHub identity. Not needed.'),
    h('div', { class: 'ac-group' }, passkeyBtn, createBtn,
      h('p', { class: 'ac-note', text: 'Passkeys are optional. Creating one uses the handle typed in the Join form. Your device unlocks it with a fingerprint, face or PIN.' })));
  let mode: 'join' | 'in' = 'join';
  const seg = segmented<'join' | 'in'>([{ value: 'join', label: 'Join free' }, { value: 'in', label: 'Sign in' }], mode, (v) => setMode(v), 'Join or sign in');
  function setMode(v: 'join' | 'in'): void {
    mode = v;
    seg.set(v);
    show(joinForm, v === 'join');
    show(loginForm, v === 'in');
    show(passkeyBtn, v === 'in');
    show(createBtn, v === 'join');
    setText(reason, v === 'join' ? "Join FormRanker. It's free, and you can start testing in a minute." : 'Welcome back. Sign in with your handle or email and password.');
  }
  setMode('join');

  let dev: HTMLElement | null = null;
  if (cfg.sign_in.dev) {
    const devHandle = textInput({ maxLength: 32, placeholder: 'ada', name: 'dev-handle' });
    const devRole = select(['tester', 'verified', 'maintainer', 'admin', 'banned'].map((r) => ({ value: r, label: r })), 'tester');
    const devBtn = h('button', { class: 'btn', type: 'button', text: 'Sign in' });
    devBtn.addEventListener('click', () => void busy(devBtn, async () => {
      try {
        await postJSON('/api/auth/dev', { handle: devHandle.value.trim().toLowerCase(), role: devRole.value });
        await finish();
      } catch (err) {
        fail(err);
      }
    }));
    dev = h('div', { class: 'ac-dev' }, h('h3', { class: 'ac-dev-title', text: 'Developer sign-in' }),
      h('p', { class: 'ac-note', text: 'Only on development servers. Creates the account if it does not exist.' }),
      h('div', { class: 'ac-dev-row' }, devHandle, devRole, devBtn));
  }

  const el = h('div', { class: 'ac-signin' }, seg.el, reason, alert, joinForm, loginForm, other, dev);
  return {
    el,
    setMode,
    setNext: (value) => {
      next = value;
      for (const a of githubLinks) setAttr(a, 'href', `/api/auth/github/start?next=${encodeURIComponent(next)}`);
    },
    setError: (code) => {
      setText(alert, code ? ERRORS[code] ?? 'Sign-in did not complete. Try again.' : '');
      show(alert, !!code);
    },
    setReason: (text) => setText(reason, text),
    focus: () => (mode === 'join' ? handleInput : loginInput).focus(),
  };
}

function config(): Promise<PublicConfig> {
  return publicConfig().catch(() => FALLBACK);
}

let dialog: DialogHandle | null = null;

async function openSignIn(message: string): Promise<void> {
  if (dialog || stripBase(location.pathname).replace(/\/+$/, '') === '/signin') return;
  const cfg = await config();
  if (dialog || me()) return;
  const panel = buildPanel(cfg, (m) => {
    dialog?.close();
    toast(`Signed in as ${m.display_name || m.handle}`, 'ok');
  });
  panel.setNext(location.pathname + location.search);
  if (message && !/^sign in to do this$/i.test(message)) panel.setReason(message);
  dialog = openDialog({ title: 'Join or sign in', body: panel.el, onClose: () => { dialog = null; } });
  panel.focus();
}

window.addEventListener('fr:auth-required', (e) => {
  if (me()) setMe(null);
  const detail = (e as CustomEvent<{ message?: string }>).detail;
  void openSignIn(detail?.message ?? '');
});
void config();

registerView({
  id: 'signin',
  path: '/signin',
  title: () => 'Sign in',
  mount(root, ctx) {
    let next = safeNext(ctx.query.get('next'));
    let error = ctx.query.get('error');
    let panel: Panel | null = null;
    const slot = h('div', { class: 'card ac-signin-card', hidden: true });
    const who = h('strong');
    const cont = h('a', { class: 'btn btn-primary', href: '/', text: 'Continue' });
    const signedIn = h('div', { class: 'card ac-signin-card', hidden: true }, h('p', null, 'You are signed in as ', who, '.'), h('div', { class: 'actions' }, cont, h('a', { class: 'btn btn-ghost', href: '/settings', text: 'Settings' })));
    const stage = h('div', { class: 'reserve ac-signin-stage', style: '--reserve: 26rem' }, slot, signedIn);
    root.appendChild(h('div', { class: 'page ac-signin-page' },
      h('div', { class: 'page-head' }, h('h2', { class: 'page-title', id: 'ac-heading', text: ctx.query.get('mode') === 'in' ? 'Sign in' : 'Join FormRanker' }), h('p', { class: 'lede', text: 'Test the Form apps, report what you find and help rank them.' })), stage));
    const refresh = () => {
      if (!panel) return;
      const m = me();
      setText(document.getElementById('ac-heading'), new URLSearchParams(location.search).get('mode') === 'in' ? 'Sign in' : 'Join FormRanker');
      setText(who,m ? `${m.display_name || m.handle} (@${m.handle})` : '');
      setAttr(cont, 'href', next);
      panel.setNext(next);
      panel.setError(error);
      show(signedIn, !!m && !error);
      show(slot, !m || !!error);
    };
    void Promise.all([config(), ready]).then(([cfg]) => {
      panel = buildPanel(cfg, (m) => {
        error = null;
        toast(`Signed in as ${m.display_name || m.handle}`, 'ok');
        navigate(next, true);
      });
      slot.appendChild(panel.el);
      panel.setMode(ctx.query.get('mode') === 'in' ? 'in' : 'join');
      refresh();
    });
    onMe(refresh);
    this.enter = (c) => {
      next = safeNext(c.query.get('next'));
      error = c.query.get('error');
      panel?.setMode(c.query.get('mode') === 'in' ? 'in' : 'join');
      refresh();
    };
  },
});

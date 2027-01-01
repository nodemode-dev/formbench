import { cmd } from '../../engine/client';
import { me, onMe } from '../../engine/session';
import type { Me } from '../../engine/types';
import { busy, h, setAttr, setText, show } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { toast } from '../../ui/overlay';
import { refreshMe } from './parts';
import { describeFailure } from './webauthn';

interface CodeDTO { user_code: string; device_code: string; page: string; expires_in: number; interval: number }
interface AnswerDTO { status: 'waiting' | 'refused' | 'expired' | 'linked'; interval?: number; login?: string }

const TROUBLE_WAIT = 15;

export function githubPanel(): HTMLElement {
  let turn = 0;
  let timer = 0;

  const headline = h('strong', { text: '\u00a0' });
  const account = h('a', { class: 'link-btn', target: '_blank', rel: 'noopener noreferrer', hidden: true });
  const link = h('button', { class: 'btn btn-primary', type: 'button', text: 'Link GitHub' });
  const unlink = h('button', { class: 'btn', type: 'button', text: 'Unlink' });
  const code = h('output', { class: 'ac-gh-code', 'aria-label': 'Your code', text: '\u00a0' });
  const open = h('a', { class: 'btn btn-primary', target: '_blank', rel: 'noopener noreferrer' }, icon('external', 's'), 'Copy the code and open GitHub');
  const cancel = h('button', { class: 'btn btn-ghost', type: 'button', text: 'Cancel' });
  const status = h('p', { class: 'ac-gh-status', role: 'status' });

  const idle = h('div', { class: 'ac-gh-step' }, h('div', { class: 'actions' }, link));
  const waiting = h('div', { class: 'ac-gh-step', hidden: true },
    h('p', { class: 'ac-gh-say', text: 'Enter this code on GitHub, then press Authorize there:' }), code, h('div', { class: 'actions' }, open, cancel),
    h('p', { class: 'ac-gh-say', text: 'GitHub will name a place in Iowa, such as Council Bluffs. That is the formai.tools server asking for you, not your own location. The button there says nodemode-dev, who make FormBench. Only authorize it if you pressed Link GitHub here yourself.' }));
  const linked = h('div', { class: 'ac-gh-step', hidden: true }, h('div', { class: 'actions' }, unlink));

  const tell = (text: string, tone: '' | 'fault' = '') => {
    setText(status, text);
    setAttr(status, 'data-tone', tone || null);
  };

  const step = (now: HTMLElement) => {
    for (const one of [idle, waiting, linked]) show(one, one === now);
  };

  const rest = (m: Me | null) => {
    const login = m?.github_login ?? '';
    setText(headline, login ? 'Linked to GitHub as' : 'Not linked to GitHub');
    show(account, !!login);
    setText(account, login ? `@${login}` : '');
    setAttr(account, 'href', login ? `https://github.com/${encodeURIComponent(login)}` : null);
    if (waiting.hidden || login) step(login ? linked : idle);
  };

  const stop = () => {
    turn += 1;
    window.clearTimeout(timer);
    step(me()?.github_login ? linked : idle);
  };

  const ask = (mine: number, device: string, wait: number, until: number) => {
    timer = window.setTimeout(() => void (async () => {
      if (mine !== turn) return;
      if (Date.now() > until) {
        stop();
        tell('The code ran out. Press Link GitHub for a new one.', 'fault');
        return;
      }
      try {
        const found = await cmd<AnswerDTO>('github.finish', { device_code: device });
        if (mine !== turn) return;
        if (found.status === 'waiting') {
          ask(mine, device, found.interval ?? wait, until);
          return;
        }
        if (found.status === 'linked') {
          await refreshMe();
          stop();
          tell('');
          toast(`Linked to GitHub as @${found.login}`, 'ok');
          return;
        }
        stop();
        tell(found.status === 'refused' ? 'GitHub says you cancelled. Nothing was linked.' : 'The code ran out. Press Link GitHub for a new one.', 'fault');
      } catch (err) {
        if (mine !== turn) return;
        tell(describeFailure(err), 'fault');
        ask(mine, device, TROUBLE_WAIT, until);
      }
    })(), wait * 1000);
  };

  link.addEventListener('click', () => void busy(link, async () => {
    tell('');
    try {
      const found = await cmd<CodeDTO>('github.start');
      turn += 1;
      window.clearTimeout(timer);
      setText(code, found.user_code);
      setAttr(open, 'href', found.page);
      step(waiting);
      tell(`Waiting for GitHub. The code is good for ${Math.round(found.expires_in / 60)} minutes.`);
      ask(turn, found.device_code, found.interval, Date.now() + found.expires_in * 1000);
    } catch (err) {
      tell(describeFailure(err), 'fault');
    }
  }));
  open.addEventListener('click', () => {
    void navigator.clipboard?.writeText(code.textContent ?? '').catch(() => undefined);
  });
  cancel.addEventListener('click', () => {
    stop();
    tell('');
  });
  unlink.addEventListener('click', () => void busy(unlink, async () => {
    try {
      await cmd('github.unlink');
      await refreshMe();
      tell('');
      toast('GitHub is no longer linked', 'ok');
    } catch (err) {
      tell(describeFailure(err), 'fault');
    }
  }));

  rest(me());
  onMe(rest);
  return h('div', { class: 'ac-panel' },
    h('div', { class: 'section ac-gh' },
      h('p', { class: 'ac-gh-head' }, icon('branch', 's'), h('span', null, headline, ' ', account)),
      h('p', { class: 'ac-gh-say', text: 'Optional. A benchmark you submit while GitHub is linked is marked as coming from an account that GitHub confirmed. A reviewer still has to verify it.' }),
      h('div', { class: 'ac-gh-kept' },
        h('h3', { class: 'section-title', text: 'What is read and kept' }),
        h('ul', null,
          h('li', { text: 'FormBench asks GitHub for no permissions. It cannot see your email, your private repositories or anything else that is not public, and it cannot change anything.' }),
          h('li', { text: 'Only your GitHub name and account number are kept: on this computer, and by formai.tools with the benchmarks you submit. Beside them this computer keeps a note, signed by formai.tools, that they were checked. The number is never shown on the site.' }),
          h('li', { text: 'You sign in on github.com. FormBench never sees your password, and no GitHub access is stored.' }),
          h('li', null, 'Unlink forgets both here. To remove FormBench on GitHub too, open ',
            h('a', { class: 'link-btn', href: 'https://github.com/settings/applications', target: '_blank', rel: 'noopener noreferrer', text: 'your authorized apps' }), '.'))),
      h('div', { class: 'ac-gh-steps' }, idle, waiting, linked),
      status));
}

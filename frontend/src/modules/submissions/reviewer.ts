import { cmd } from '../../engine/client';
import { busy, h, setAttr, setText } from '../../ui/dom';
import { field, select, textInput } from '../../ui/fields';
import { toast } from '../../ui/overlay';
import { refreshMe } from '../accounts/parts';
import { said } from './parts';

export interface ReviewerDTO {
  login: string;
  key: string;
  reviewers: string[];
  proved: boolean;
  site: string;
}

export interface ReviewerForm {
  el: HTMLElement;
  focus: () => void;
}

export function reviewerForm(onState: (state: ReviewerDTO) => void = () => undefined): ReviewerForm {
  const who = select([{ value: '', label: 'Nobody' }, { value: 'nodemode-ai', label: 'nodemode-ai' }, { value: 'gbarnai', label: 'gbarnai' }]);
  const key = textInput({ placeholder: '~/.ssh/id_ed25519', maxLength: 400 });
  const keep = h('button', { class: 'btn btn-primary btn-small', type: 'button', text: 'Check the key and save' }) as HTMLButtonElement;
  const status = h('p', { class: 'sb-status', role: 'status' });
  const tell = (text: string, tone: '' | 'ok' | 'fault' = ''): void => {
    setText(status, text);
    setAttr(status, 'data-tone', tone || null);
  };
  const paint = (state: ReviewerDTO): void => {
    who.value = state.login;
    key.value = state.key;
    if (state.login && !state.proved) tell(`${state.site} has not checked this key from here yet. Press the button to do it.`);
    onState(state);
  };
  keep.addEventListener('click', () => {
    void busy(keep, async () => {
      const login = who.value;
      tell(login ? 'Signing with your key and asking formai.tools.' : '');
      try {
        const state = await cmd<ReviewerDTO>('reviews.setup', { login, key: login ? key.value.trim() : '' });
        paint(state);
        tell(login ? `${state.site} knows this key. Moderation and Admin are in the sidebar.` : 'Nobody reviews on this computer.', 'ok');
        await refreshMe();
        toast('Saved', 'ok');
      } catch (err) {
        tell(said(err), 'fault');
      }
    });
  });
  void cmd<ReviewerDTO>('reviews.who').then(paint).catch((err) => tell(said(err), 'fault'));
  const el = h('div', { class: 'sb-setup' },
    h('p', { class: 'sb-hint', text: 'Only nodemode-ai and gbarnai review benchmarks. formai.tools checks a signature made with the reviewer\u2019s own SSH key; until it has, this FormBench is a tester\u2019s like any other. FormBench hands the key\u2019s path to ssh-keygen and never reads or copies the key. A key with a passphrase has to be in your SSH agent first (ssh-add).' }),
    h('div', { class: 'sb-who' }, field('Reviewer', who), field('SSH key file', key)),
    h('div', { class: 'actions' }, keep), status);
  return { el, focus: () => who.focus() };
}

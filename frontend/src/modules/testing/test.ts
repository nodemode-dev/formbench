import { navigate } from '../../app/router';
import { cmd } from '../../engine/client';
import { productVersion, products } from '../../engine/catalog';
import { requireSignIn } from '../../engine/session';
import type { ComparisonDTO, SessionDetailDTO } from '../../engine/types';
import { h, show } from '../../ui/dom';
import { checkbox, detectOS, field, segmented, textInput } from '../../ui/fields';
import { openDialog, toast } from '../../ui/overlay';

export async function openStart(productId: string): Promise<void> {
  if (!requireSignIn('Sign in to start a test session.')) return;
  const list = await products();
  const p = list.find((x) => x.id === productId);
  if (!p) {
    toast('That app was not found.', 'fault');
    return;
  }
  const release = textInput({ value: productVersion(p), placeholder: 'For example 1.4.2', maxLength: 40, required: true });
  const os = textInput({ value: detectOS(), placeholder: 'macOS, Windows, Linux', maxLength: 60 });
  const notes = textInput({ placeholder: 'Hardware or anything unusual', maxLength: 200 });
  const picks = h('div', { class: 'ts-picks', hidden: true });
  const checks: { name: string; input: HTMLInputElement }[] = [];
  let scope: 'all' | 'some' = 'all';
  const seg = segmented<'all' | 'some'>(
    [
      { value: 'all', label: 'Every capability' },
      { value: 'some', label: 'Choose categories' },
    ],
    'all',
    (v) => {
      scope = v;
      show(picks, v === 'some');
    },
    'Scope',
  );
  picks.appendChild(h('p', { class: 'field-hint', text: 'Loading categories' }));
  void cmd<ComparisonDTO>('comparisons.get', { product: p.id })
    .then((c) => {
      picks.replaceChildren();
      for (const cat of c.categories) {
        const cb = checkbox(cat.name, true);
        checks.push({ name: cat.name, input: cb.input });
        picks.appendChild(cb.el);
      }
    })
    .catch(() => picks.replaceChildren(h('p', { class: 'field-hint', text: 'Categories are unavailable, so all capabilities will be used.' })));

  const body = h(
    'div',
    { class: 'form ts-start' },
    h('p', { class: 'dialog-text', text: `You will check ${p.name} against what the official comparison claims. Use the release you actually installed.` }),
    field('Release you installed', release),
    field('Operating system', os),
    field('Environment notes', notes),
    field('Scope', seg.el),
    picks,
  );
  openDialog({
    title: `Test ${p.name}`,
    body,
    actions: [
      { label: 'Cancel' },
      {
        label: 'Start session',
        primary: true,
        onClick: async (close) => {
          if (!release.value.trim()) {
            toast('Enter the release you installed.', 'fault');
            return false;
          }
          const chosen = checks.filter((c) => c.input.checked).map((c) => c.name);
          if (scope === 'some' && !chosen.length) {
            toast('Choose at least one category.', 'fault');
            return false;
          }
          try {
            const detail = await cmd<SessionDetailDTO>('sessions.start', {
              product: p.id,
              release: release.value.trim(),
              environment: { os: os.value.trim() || undefined, notes: notes.value.trim() || undefined },
              ...(scope === 'some' && chosen.length < checks.length ? { categories: chosen } : {}),
            });
            close();
            navigate(`/test/${detail.session.id}`);
          } catch (e) {
            toast((e as Error).message, 'fault');
            return false;
          }
          return undefined;
        },
      },
    ],
  });
}

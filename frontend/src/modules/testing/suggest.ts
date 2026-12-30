import type { SuggestionDTO, SuggestionKind } from '../../engine/types';
import { h, setAttr } from '../../ui/dom';
import { select, textArea } from '../../ui/fields';

export const SUGGESTIONS: { value: SuggestionKind; label: string; short: string; ask: string }[] = [
  { value: 'improve', label: 'How this should work', short: 'How it should work', ask: 'What would make this better, and why?' },
  { value: 'setting', label: 'A setting or field that should exist', short: 'Setting or field', ask: 'Which setting or field, and what should it do?' },
  { value: 'grade', label: 'The official grade looks wrong', short: 'Grade looks wrong', ask: 'Which grade would be right, and what shows it?' },
  { value: 'check', label: 'This check is unclear or wrong', short: 'Check is unclear', ask: 'What does the check get wrong or leave out?' },
];

export const MAX_SUGGESTION = 1000;

export function suggestionShort(kind: SuggestionKind): string {
  return SUGGESTIONS.find((s) => s.value === kind)?.short ?? kind;
}

export function suggestionBox(s: SuggestionDTO): HTMLElement {
  return h('div', { class: 'fb-suggested' }, h('span', { class: 'fb-suggested-kind', text: suggestionShort(s.kind) }), h('p', { text: s.text }));
}

export interface SuggestField {
  el: HTMLElement;
  text: HTMLTextAreaElement;
  set(s: SuggestionDTO): void;
  value(): SuggestionDTO;
  enable(on: boolean): void;
}

export function suggestField(change: (s: SuggestionDTO) => void, what: string): SuggestField {
  const kind = select(SUGGESTIONS.map(({ value, label }) => ({ value, label })), 'improve');
  kind.setAttribute('aria-label', `What the suggestion on ${what} is about`);
  const text = textArea({ rows: 2, maxLength: MAX_SUGGESTION });
  text.setAttribute('aria-label', `Suggestion on ${what}`);
  const value = (): SuggestionDTO => ({ kind: kind.value as SuggestionKind, text: text.value });
  const ask = (): void => setAttr(text, 'placeholder', SUGGESTIONS.find((s) => s.value === kind.value)?.ask ?? '');
  kind.addEventListener('change', () => {
    ask();
    change(value());
  });
  text.addEventListener('input', () => change(value()));
  ask();
  return {
    el: h('div', { class: 'fb-suggest' }, kind, text),
    text,
    set(s) {
      if (kind.value !== s.kind) kind.value = s.kind;
      if (text.value !== s.text) text.value = s.text;
      ask();
    },
    value,
    enable(on) {
      kind.disabled = !on;
      text.disabled = !on;
    },
  };
}

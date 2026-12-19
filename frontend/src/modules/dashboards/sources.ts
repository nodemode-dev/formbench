import { placeholderPage } from './tabs';

export function mount(root: HTMLElement): () => void {
  return placeholderPage(root, 'sources', 'Sources', 'What the parity data rests on: kinds, publishers and age.');
}

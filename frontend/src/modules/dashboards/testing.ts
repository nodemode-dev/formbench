import { placeholderPage } from './tabs';

export function mount(root: HTMLElement): () => void {
  return placeholderPage(root, 'testing', 'Testing', 'Test sessions, results and outcomes across the family.');
}

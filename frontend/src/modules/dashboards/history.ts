import { placeholderPage } from './tabs';

export function mount(root: HTMLElement): () => void {
  return placeholderPage(root, 'history', 'History', 'Grade changes, sources read and lanes tested over time.');
}

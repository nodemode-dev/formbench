import { placeholderPage } from './tabs';

export function mount(root: HTMLElement): () => void {
  return placeholderPage(root, 'rivals', 'Rivals', 'Every rival product, where it appears and how the Form apps compare.');
}

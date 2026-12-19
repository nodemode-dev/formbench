import { placeholderPage } from './tabs';

export function mount(root: HTMLElement): () => void {
  return placeholderPage(root, 'flows', 'Flows', 'How the grades in each category flow from the Form app to its best rival.');
}

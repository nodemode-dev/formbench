import type { AccountRef, AttachmentDTO, ProductDTO, Profile, ReportDTO, RowDTO, TallyDTO } from '../engine/types';

export interface RouteContext {
  path: string;
  params: Record<string, string>;
  query: URLSearchParams;
}

export interface View {
  id: string;
  path: string;
  nav?: string;
  title: (ctx: RouteContext) => string;
  mount: (root: HTMLElement, ctx: RouteContext) => void;
  enter?: (ctx: RouteContext) => void;
  leave?: () => void;
}

const views: View[] = [];

export function registerView(view: View): void {
  if (views.some((v) => v.id === view.id)) throw new Error(`view registered twice: ${view.id}`);
  views.push(view);
}

export function allViews(): View[] {
  return views;
}

export interface AttachmentPicker {
  el: HTMLElement;
  ids: () => number[];
  clear: () => void;
}

export interface Components {
  comments: (target: string) => HTMLElement;
  upvote: (target: string, initial?: TallyDTO | null, label?: string) => HTMLElement;
  stance: (rowTarget: string, initial?: TallyDTO | null) => HTMLElement;
  rating: (productTarget: string, initial?: TallyDTO | null) => HTMLElement;
  follow: (target: string, label?: string) => HTMLElement;
  flag: (target: string) => HTMLElement;
  attachmentPicker: () => AttachmentPicker;
  attachmentList: (items: AttachmentDTO[]) => HTMLElement;
  ticket: (report: ReportDTO) => HTMLElement;
  bell: () => HTMLElement;
  account: () => HTMLElement;
  reportButton: (opts: { product?: string | null; row?: string | null; kind?: string; label?: string }) => HTMLElement;
  submitBenchmark: (sessionId: number) => HTMLElement;
}

const components = new Map<keyof Components, Components[keyof Components]>();

export function provide<K extends keyof Components>(name: K, factory: Components[K]): void {
  components.set(name, factory);
}

export function has(name: keyof Components): boolean {
  return components.has(name);
}

export function component<K extends keyof Components>(name: K): Components[K] | null {
  return (components.get(name) as Components[K] | undefined) ?? null;
}

export function render<K extends keyof Components>(name: K, ...args: Parameters<Components[K]>): HTMLElement {
  const factory = components.get(name) as ((...a: Parameters<Components[K]>) => unknown) | undefined;
  if (!factory) {
    const empty = document.createElement('span');
    empty.className = 'slot-empty';
    empty.dataset.slot = String(name);
    return empty;
  }
  const out = factory(...args);
  return out instanceof HTMLElement ? out : (out as { el: HTMLElement }).el;
}

export interface Panel<A extends unknown[] = []> {
  id: string;
  label: string;
  order: number;
  icon?: string;
  minRole?: 'tester' | 'verified' | 'maintainer' | 'admin';
  render: (...args: A) => HTMLElement;
}

export interface Contributions {
  'admin.panels': Panel;
  'mod.panels': Panel;
  'settings.panels': Panel;
  'profile.tabs': Panel<[Profile]>;
  'row.panels': Panel<[RowDTO, ProductDTO]>;
  'product.panels': Panel<[ProductDTO]>;
  'report.panels': Panel<[ReportDTO]>;
  'account.menu': Panel<[AccountRef]>;
}

const contributions = new Map<keyof Contributions, unknown[]>();

export function contribute<K extends keyof Contributions>(point: K, item: Contributions[K]): void {
  const list = (contributions.get(point) as Contributions[K][] | undefined) ?? [];
  list.push(item);
  list.sort((a, b) => (a as Panel<unknown[]>).order - (b as Panel<unknown[]>).order);
  contributions.set(point, list);
}

export function contributed<K extends keyof Contributions>(point: K): Contributions[K][] {
  return ((contributions.get(point) as Contributions[K][] | undefined) ?? []).slice();
}

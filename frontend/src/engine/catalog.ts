import { cmd, events } from './client';
import type { ProductDTO } from './types';

let cache: Promise<ProductDTO[]> | null = null;
let byId = new Map<string, ProductDTO>();

export function products(): Promise<ProductDTO[]> {
  cache ??= cmd<ProductDTO[]>('products.list').then((list) => {
    byId = new Map(list.map((p) => [p.id, p]));
    return list;
  });
  return cache;
}

export function productSync(id: string | null | undefined): ProductDTO | undefined {
  return id ? byId.get(id) : undefined;
}

export function formApps(list: ProductDTO[]): ProductDTO[] {
  return list.filter((p) => p.kind === 'form');
}

export function productVersion(p: ProductDTO | null | undefined): string {
  if (!p) return '';
  return p.tested?.version || p.release?.version || (p.kind === 'form' ? p.family?.released : p.latest?.version) || '';
}

export async function product(id: string): Promise<ProductDTO | undefined> {
  await products();
  return byId.get(id);
}

export function invalidateProducts(): void {
  cache = null;
}

events.on('comparison', () => invalidateProducts());
events.on('product', () => invalidateProducts());

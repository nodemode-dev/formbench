export interface FrameState {
  state: 'ok' | 'unknown' | 'refused' | 'error' | 'silent';
  reason: string;
  notes: string[];
}

export interface StageApp {
  product: string;
  name: string;
  catalogue_id: string;
  link: string;
  ports: { engine: number; window: number; shared_with_formbench: number[] };
  installed: { version: string; channel: string; path: string } | null;
  checkout: string;
  can_start: boolean;
  opens_here: boolean;
  why: string;
  strangers: number[];
  running: boolean;
  engine: boolean;
  window: boolean;
  started_by_formbench: boolean;
  run: { pid: number; alive: boolean; exit: number | null; stopping: boolean; where: string; mode: string; lines: string[] } | null;
  address: string;
  base: string;
  outside: string;
  studio: boolean;
  claim: boolean;
  ready: boolean;
  frame: FrameState;
}

export interface StageOpen extends StageApp {
  started: boolean;
  next: string;
}

export interface StageInstall {
  product: string;
  name: string;
  link: string;
  opened: boolean;
  next: string;
}

export interface Probe {
  commands: string[];
  targets: string[];
  steps: string;
  expect: string;
}

export interface StageRow {
  id: string;
  section?: string;
  category?: string;
  feature: string;
  probe?: Probe | null;
}

export interface StageComparison {
  product: string;
  categories?: { id: string; name: string; short?: string }[];
  rows: StageRow[];
  tested?: Record<string, { version?: string; date?: string }>;
  tested_version?: string | null;
}

export interface BridgeTarget {
  id: string;
  command?: string;
  label: string;
  where: string;
}

export interface BridgeHello {
  product: string;
  version: string;
  protocol: number;
  targets: number;
}

export interface CommandRan {
  command: string;
  ok: boolean;
  via: string;
  at: string;
}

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
  version?: string;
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

export interface Locator {
  target?: string;
  cmd?: string;
  css?: string;
  role?: string;
  name?: string;
  text?: string;
  menu?: string[];
  in?: string;
}

export interface GuideStep {
  do: 'open' | 'act' | 'look';
  find: Locator;
  say: string;
  done?: { command?: string; used?: boolean; appears?: Locator; manual?: boolean };
}

export interface Guide {
  checked: 'run' | 'source';
  version: string;
  steps: GuideStep[];
}

export interface GuideShown {
  shown: boolean;
  reason?: string;
  kind?: string;
  need?: number;
}

export interface GuideEvent {
  name: string;
  n: number;
  how: string;
  reason: string;
}

export interface Probe {
  commands: string[];
  targets: string[];
  steps: string;
  expect: string;
  guide?: Guide | null;
}

export interface StageRow {
  id: string;
  section?: string;
  category?: string;
  feature: string;
  scored?: boolean;
  retired_in?: string | null;
  grades?: Record<string, { grade?: string }>;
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

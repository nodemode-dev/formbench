import type { Observed, ParityGapDTO, SessionScopeDTO, SuggestionDTO } from '../../engine/types';

export type SentStatus = 'pending' | 'verified' | 'rejected' | 'gone';

export interface SentDTO {
  id: string;
  status: SentStatus;
  url: string;
  sent_at: string;
  checked_at: string;
  already?: boolean;
}

export interface PreviewPicture {
  original: number;
  id: number;
  url: string;
  size: number;
  width: number | null;
  height: number | null;
  copy: boolean;
  trouble: '' | 'type' | 'size' | 'details' | 'gone';
  sent: boolean;
  more: number;
}

export interface PreviewRow {
  row: string;
  feature: string;
  observed: Observed;
  guided: boolean;
  command_seen: boolean;
  sent: boolean;
  known: boolean;
  note: string;
  note_length: number;
  note_sent: boolean;
  suggestion: SuggestionDTO | null;
  suggestion_sent: boolean;
  picture: PreviewPicture | null;
}

export interface BenchSystem {
  os: string;
  os_version: string;
  arch: string;
}

export interface PreviewDTO {
  session: number;
  id: string;
  product: string;
  name: string;
  version: string;
  parity_release: string;
  formbench_version: string;
  system: BenchSystem;
  started_at: string;
  finished_at: string;
  mode: 'manual' | 'agent';
  agent: { client?: string; model?: string };
  rows: PreviewRow[];
  scope: SessionScopeDTO | null;
  ready: boolean;
  problem: { code: string; message: string } | null;
  bytes: number;
  site: string;
  page: string;
  drop_page: string;
  sent: SentDTO | null;
  limits: { name: number; note: number; pictures: number; picture_bytes: number; bytes: number };
}

export interface ExportDTO {
  file: string;
  path: string;
  folder: string;
  bytes: number;
  drop_page: string;
}

export interface GradedResult {
  row: string;
  observed: Observed;
  feature: string;
  official: string;
  starred?: boolean;
  implied: string;
  lane: string;
  gap: ParityGapDTO | null;
  differs: boolean;
  guided?: boolean;
  command_seen?: boolean;
  note?: string;
  suggestion?: SuggestionDTO | null;
  picture?: string | null;
}

export interface QueueItem {
  id: string;
  sha256: string;
  received_at: string;
  problem: string;
  name?: string;
  graded_version?: string;
  page?: string;
  github_checked?: boolean;
  submission: {
    product: string;
    version: string;
    parity_release: string;
    formbench_version: string;
    system: BenchSystem;
    started_at: string;
    finished_at: string;
    mode: 'manual' | 'agent';
    agent: { client: string; model: string } | null;
    tester: { name: string; github: string | null };
    scope?: SessionScopeDTO;
  } | null;
  results?: GradedResult[];
}

export interface VerifiedItem {
  id: string;
  product: string;
  name: string;
  version: string;
  graded_version: string;
  parity_release: string;
  system: BenchSystem;
  tester: { name: string };
  mode: 'manual' | 'agent';
  finished_at: string;
  received_at: string;
  url: string;
  scope?: SessionScopeDTO | null;
  results: GradedResult[];
}

export interface QueueDTO {
  reviewer: string;
  site: string;
  items: QueueItem[];
  waiting: number;
  next: string | null;
  verified: VerifiedItem[];
  note: string;
}

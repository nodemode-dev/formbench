export type Role = 'banned' | 'visitor' | 'tester' | 'verified' | 'maintainer' | 'admin';
export type Scope = 'read' | 'test' | 'report' | 'maintain' | 'admin';
export type Grade = 'full' | 'partial' | 'none';
export type Observed = 'works' | 'partial' | 'broken' | 'missing' | 'skip';
export type ReportKind = 'bug' | 'feature' | 'feedback' | 'idea';
export type ReportStatus = 'open' | 'triaged' | 'verified' | 'in_progress' | 'fixed' | 'verified_fixed' | 'roadmap' | 'wont_fix' | 'duplicate' | 'closed';
export type Severity = 'low' | 'medium' | 'high' | 'critical';
export type Site = 'formbench' |'formai.dev';
export type RankerGroup = 'adobe' | 'other' | 'tools' | 'active';

export interface Page<T> {
  items: T[];
  next: number | null;
  total?: number;
}

export interface AccountRef {
  id: number;
  handle: string;
  display_name: string;
  avatar_url: string | null;
  role: Role;
  reputation: number;
}

export interface Me extends AccountRef {
  email: string | null;
  github_login: string | null;
  created_at: string;
  has_passkey: boolean;
  unread: number;
}

export interface Profile extends AccountRef {
  bio: string;
  links: { label: string; url: string }[];
  github_login: string | null;
  created_at: string;
  stats: { reports: number; verified_reports: number; results: number; verified_results: number; sessions: number; comments: number };
  badges: string[];
}

export interface TokenDTO {
  id: number;
  name: string;
  prefix: string;
  scopes: Scope[];
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
}

export interface PasskeyDTO {
  id: number;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

export interface ScoreDTO {
  pts: number;
  n: number;
  full: number;
  partial: number;
  none: number;
  pct: number;
}

export interface ReleaseRef {
  version: string;
  date: string | null;
  url: string | null;
}

export interface ProductDTO {
  id: string;
  name: string;
  kind: string;
  summary: string;
  alt_of: string;
  group: RankerGroup;
  status: string;
  repository: string;
  hue: string | null;
  sort: number;
  release: ReleaseRef | null;
  commits: number | null;
  has_comparison: boolean;
  official: ScoreDTO | null;
  baseline: string | null;
  best_rival: { name: string; pct: number; pts: number; n: number } | null;
  needs_reverify: boolean;
}

export interface LaneDTO {
  key: string;
  name: string;
  kind: 'form' | 'rival' | 'own' | 'baseline';
  short?: string;
}

export interface SourceDTO {
  tag: string;
  title: string;
  publisher: string;
  date_read: string;
  url: string;
  kind: string;
  note: string;
}

export interface SectionDTO {
  id: string;
  title: string;
  shape: 'table' | 'cards' | 'list' | 'text';
  columns?: string[];
  rows?: string[][];
  items?: { heading?: string; body: string; meta?: string }[];
  text?: string;
}

export interface GradeCell {
  grade: string;
  evidence: string;
}

export interface RowDTO {
  id: string;
  product: string;
  position: number;
  cat: number;
  feature: string;
  baseline_note: string;
  sources: string[];
  confidence: string;
  scored: boolean;
  beyond: boolean;
  dist: boolean;
  added_in: string | null;
  grades: Record<string, GradeCell>;
  updated_at: string;
}

export interface CategoryDTO {
  name: string;
  short: string;
}

export interface ComparisonDTO {
  product: ProductDTO;
  title: string;
  h1: string;
  baseline: { name: string; note: string; extra: string[] };
  revision: string;
  tested_version: string | null;
  lanes: LaneDTO[];
  categories: CategoryDTO[];
  scores: Record<string, ScoreDTO>;
  refs: { ref: string; pct: number }[];
  sections: SectionDTO[];
  sources: Record<string, SourceDTO>;
  rows: RowDTO[];
  needs_reverify: boolean;
  reverify_release: string | null;
  updated_at: string;
  archive_url: string | null;
}

export interface OverviewDTO {
  built: number;
  total: number;
  mean_pct: number;
  pts: number;
  rows: number;
  overall_pct: number;
  ahead: string[];
  behind: { product: string; rival: string }[];
  lowest: { product: string; pct: number; baseline: string } | null;
  commits: { total: number; counted: number; items: { product: string; name: string; version: string; commits: number }[] };
  groups: { id: RankerGroup; label: string; products: string[] }[];
  products: ProductDTO[];
}

export interface RowRevisionDTO {
  id: number;
  row: string;
  account: AccountRef | null;
  at: string;
  reason: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface ProposalDTO {
  id: number;
  row: string;
  product: string;
  feature: string;
  lane: string;
  grade: Grade;
  evidence: string;
  release: string | null;
  status: 'open' | 'accepted' | 'rejected';
  account: AccountRef;
  created_at: string;
  resolved_by: AccountRef | null;
  resolved_at: string | null;
  note: string;
}

export interface UpdateQuestionDTO {
  id: number;
  row: string;
  product: string;
  feature: string;
  field: string;
  base: unknown;
  mine: unknown;
  shipped: unknown;
  revision: string;
  status: 'open' | 'mine' | 'shipped' | 'settled';
  created_at: string;
}

export interface RowDetailDTO {
  row: RowDTO;
  product: ProductDTO;
  lanes: LaneDTO[];
  category: CategoryDTO;
  sources: SourceDTO[];
  history: RowRevisionDTO[];
  proposals: ProposalDTO[];
}

export interface SearchDTO {
  products: ProductDTO[];
  rows: { row: RowDTO; product: string }[];
}

export interface AttachmentDTO {
  id: number;
  name: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  url: string;
  created_at: string;
}

export interface ReportRef {
  id: number;
  kind: ReportKind;
  title: string;
  status: ReportStatus;
  product: string | null;
}

export interface Environment {
  os?: string;
  os_version?: string;
  hardware?: string;
  notes?: string;
}

export interface ReportDTO {
  id: number;
  kind: ReportKind;
  product: string | null;
  site: Site | null;
  title: string;
  body: string;
  release: string | null;
  environment: Environment;
  steps: string;
  expected: string;
  actual: string;
  severity: Severity | null;
  status: ReportStatus;
  status_note: string;
  fixed_in: string | null;
  duplicate_of: number | null;
  author: AccountRef;
  via: string;
  verified_at: string | null;
  verified_via: string | null;
  up: number;
  reproductions: number;
  comments: number;
  rows: string[];
  attachments: number[];
  created_at: string;
  updated_at: string;
  can_edit: boolean;
}

export interface ReproductionDTO {
  id: number;
  account: AccountRef;
  release: string | null;
  environment: Environment;
  note: string;
  via: string;
  created_at: string;
}

export interface StatusChangeDTO {
  id: number;
  account: AccountRef | null;
  from_status: ReportStatus;
  to_status: ReportStatus;
  note: string;
  at: string;
}

export interface TicketDTO {
  id: number;
  report: number;
  provider: string;
  repo: string;
  number: number | null;
  url: string | null;
  state: 'pending' | 'open' | 'closed' | 'failed';
  error: string;
  created_by: AccountRef | null;
  created_at: string;
  synced_at: string | null;
}

export interface ReportDetailDTO {
  report: ReportDTO;
  rows: { id: string; feature: string; product: string }[];
  reproductions: ReproductionDTO[];
  history: StatusChangeDTO[];
  attachments: AttachmentDTO[];
  ticket: TicketDTO | null;
  duplicates: ReportRef[];
  mine_reproduced: boolean;
}

export interface CommentDTO {
  id: number;
  target: string;
  parent: number | null;
  account: AccountRef;
  body: string;
  created_at: string;
  edited_at: string | null;
  up: number;
  hidden: boolean;
  can_edit: boolean;
}

export interface FlagDTO {
  id: number;
  target: string;
  target_title: string;
  target_url: string;
  account: AccountRef;
  reason: string;
  status: 'open' | 'dismissed' | 'actioned';
  created_at: string;
  note: string;
}

export interface TallyDTO {
  target: string;
  up: number;
  agree: number;
  disagree: number;
  matters: number;
  rating_avg: number | null;
  rating_count: number;
  mine: { up?: boolean; stance?: 'agree' | 'disagree' | null; grade?: string | null; matters?: boolean; rating?: number | null } | null;
}

export interface PollOptionDTO {
  id: number;
  label: string;
  position: number;
  votes?: number;
  points?: number;
  share?: number;
}

export interface PollDTO {
  id: number;
  question: string;
  description: string;
  kind: 'single' | 'multiple' | 'ranked';
  scope: 'family' | 'product' | 'site';
  product: string | null;
  site: Site | null;
  official: boolean;
  results_visibility: 'always' | 'after_vote' | 'after_close';
  max_choices: number | null;
  created_by: AccountRef;
  created_at: string;
  closes_at: string | null;
  closed_at: string | null;
  open: boolean;
  ballots: number;
  options: PollOptionDTO[];
  results_visible: boolean;
  mine: number[] | null;
}

export interface ActivityDTO {
  id: number;
  kind: string;
  actor: AccountRef | null;
  product: string | null;
  target: string | null;
  target_title: string | null;
  target_url: string | null;
  data: Record<string, unknown>;
  created_at: string;
  text: string;
}

export interface NotificationDTO {
  id: number;
  kind: string;
  target: string | null;
  target_title: string | null;
  target_url: string | null;
  actor: AccountRef | null;
  data: Record<string, unknown>;
  created_at: string;
  read: boolean;
  text: string;
}

export interface FollowStateDTO {
  on: boolean;
  followers: number;
}

export interface SessionDTO {
  id: number;
  account: AccountRef;
  product: string;
  release: string;
  environment: Environment;
  mode: 'manual' | 'agent';
  agent: { client?: string; model?: string };
  status: 'open' | 'finished' | 'abandoned';
  started_at: string;
  finished_at: string | null;
  summary: string;
  rows_total: number;
  rows_done: number;
  has_transcript: boolean;
}

export interface ResultDTO {
  id: number;
  session: number;
  row: string;
  product: string;
  release: string;
  account: AccountRef;
  observed: Observed;
  note: string;
  attachments: number[];
  created_at: string;
  updated_at: string;
}

export interface RowVerificationDTO {
  row: string;
  release: string;
  observed: Observed;
  via: 'consensus' | 'maintainer' | 'agent';
  supporting: number[];
  verified_at: string;
}

export interface SessionRowDTO {
  id: string;
  cat: number;
  feature: string;
  baseline_note: string;
  official: string;
  result: ResultDTO | null;
}

export interface SessionDetailDTO {
  session: SessionDTO;
  rows: SessionRowDTO[];
  categories: CategoryDTO[];
}

export interface CommunityScoreDTO {
  pct: number | null;
  pts: number;
  verified_rows: number;
  scored_rows: number;
  coverage_pct: number;
}

export interface VerificationStatusDTO {
  product: string;
  release: string | null;
  rows: Record<string, RowVerificationDTO>;
  community: CommunityScoreDTO;
}

export interface RowResultsDTO {
  release: string | null;
  results: ResultDTO[];
  verification: RowVerificationDTO | null;
  tally: Partial<Record<Observed, number>>;
}

export interface RankingDTO {
  rank: number;
  product: ProductDTO;
  official: ScoreDTO | null;
  community: CommunityScoreDTO;
  satisfaction: { avg: number | null; count: number; bayes: number | null };
  bugs: { open: number; verified: number };
  momentum: { improved: number; regressed: number; days: number };
}

export interface LeaderPersonDTO {
  account: AccountRef;
  score: number;
  detail: string;
}

export interface LeaderRowDTO {
  row: string;
  product: string;
  feature: string;
  official: string;
  score: number;
  detail: string;
}

export interface ReleaseDTO {
  id: number;
  product: string;
  version: string;
  tag: string;
  url: string;
  notes: string;
  published_at: string | null;
  source: string;
}

export interface PublicConfig {
  name: string;
  version: string;
  env: string;
  public_url: string;
  open_read?: boolean;
  local?: boolean;
  sign_in: { github: boolean; passkeys: boolean; dev: boolean };
  tickets: { github_app: boolean; token: boolean };
  settings: Record<string, unknown>;
  skipped_modules?: Record<string, string>;
}

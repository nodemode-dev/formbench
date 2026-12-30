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
  owner?: boolean;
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
  pct_read?: number | null;
  starred?: number;
  stars?: StarCounts;
  total?: number;
  coverage?: number | null;
}

export interface ReleaseRef {
  version: string;
  date: string | null;
  url: string | null;
}

export interface ProductDTO {
  id: string;
  name: string;
  kind: 'form' | 'commercial' | 'freeware' | 'freemium' | 'open-source' | 'source-available' | 'unknown' | string;
  vendor?: string | null;
  licence?: string | null;
  homepage?: string | null;
  repository?: string | null;
  lane?: string | null;
  note?: string | null;
  verified?: boolean;
  family?: { catalogue_id?: string; repository?: string; wave?: string; replaces?: string; released?: string | null; released_read?: string; site?: string } | null;
  latest?: { version?: string | null; date?: string | null; url?: string | null; read?: string | null } | null;
  tested?: { version?: string | null; date?: string | null } | null;
  release?: ReleaseRef | null;
  has_comparison: boolean;
  hue?: string | null;
  group?: RankerGroup;
  status?: string;
  sort?: number;
}

export interface ProductSummaryDTO {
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
  starred?: boolean;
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
  id?: string;
  name: string;
  short: string;
}

export type ParityGrade = 'full' | 'partial' | 'none' | 'untested';
export type ParityStatus = 'migrated' | 'research' | 'reviewed';
export type ParitySection = 'parity' | 'reference' | 'beyond';

export interface ReleaseStatusDTO {
  version: string;
  released: string;
  methodology_version: string;
  source: 'bundled' | 'cache' | 'download';
  sha256: string;
  loaded_at: string;
  counts: { comparisons: number; rows: number; products: number };
  newest: { version: string; checked_at: string } | null;
  versions_read_at?: string | null;
  versions_error?: string;
  error?: string;
}

export interface VersionStandingDTO {
  graded: string | null;
  current: string | null;
  read: string | null;
  behind: boolean | null;
}

export interface BaselineLaneDTO {
  product: string;
  label: string;
  derived: boolean;
  parity: ParityTallyDTO;
  reference: ParityTallyDTO;
  beyond: { rows: number; pts: number; untested: number; n?: number };
}

export interface BoardItemDTO {
  product: string;
  name: string;
  wave: string;
  status: ParityStatus;
  rivals_only: boolean;
  baseline: { id: string; name: string; derived?: boolean; parity?: number | null } | null;
  best_rival?: { product: string; name: string; parity: number; read?: number | null } | null;
  unranked?: Unranked;
  read?: number | null;
  starred?: number;
  stars?: StarCounts;
  n?: number;
  total?: number;
  coverage?: number | null;
  beyond_score?: BeyondBriefDTO;
  grades?: Record<ParityGrade, number>;
  missing?: number;
  graded?: VersionStandingDTO;
  parity: number | null;
  reference: number | null;
  rank: number | null;
  of: number | null;
  beyond: number;
  untested: number;
  rows: number;
  freshness_days: number | null;
  stale: boolean;
}

export interface OverviewDTO {
  release: ReleaseStatusDTO;
  board: BoardItemDTO[];
}

export interface ParityCellDTO {
  grade: ParityGrade;
  evidence: string;
  sources?: string[];
  support?: 'run' | 'independent' | 'maker' | 'single' | string;
  source_count?: number;
  starred?: boolean;
  verified?: 'research' | 'owner-tested' | 'community-verified' | string | boolean;
}

export interface ParityGapDTO {
  reason: string;
  plan: string;
  target_version: string;
  tracking: string;
}

export interface ParityProbeDTO {
  commands: string[];
  targets: string[];
  steps: string;
  expect: string;
  guide?: { steps?: unknown[] } | null;
}

export interface ParityHistoryDTO {
  date: string;
  lane?: string;
  from?: string;
  to?: string;
  reason?: string;
  who?: string;
  proposal?: string;
}

export interface ParityRowDTO {
  id: string;
  section: ParitySection;
  category: string;
  feature: string;
  baseline_note?: string;
  scored: boolean;
  grades: Record<string, ParityCellDTO>;
  sources?: string[];
  gap: ParityGapDTO | null;
  probe: ParityProbeDTO | null;
  history: ParityHistoryDTO[];
  added_in: string | null;
  retired_in?: string | null;
  confidence?: string;
}

export interface ParitySourceDTO {
  id: string;
  kind: string;
  publisher: string;
  title: string;
  url: string;
  date_read: string;
  note?: string;
}

export type Unranked = 'coverage' | 'no rows' | null;

export interface PlaceDTO {
  rank?: number | null;
  of?: number | null;
  unranked?: Unranked;
}

export interface ParityTallyDTO {
  full: number;
  partial: number;
  none: number;
  n: number;
  pct: number | null;
  pts: number;
  untested: number;
  pct_read?: number | null;
  starred?: number;
  total?: number;
  coverage?: number | null;
}

export type BeyondScoreDTO = ParityTallyDTO & PlaceDTO & { rows: number };

export interface BeyondBriefDTO extends PlaceDTO {
  pct: number | null;
  pct_read: number | null;
  rows: number;
  full: number;
  partial: number;
  none: number;
  n: number;
  total: number;
  coverage: number | null;
  starred: number;
  stars?: StarCounts;
}

export type StarCounts = { full: number; partial: number; none: number };

export interface ParityLaneScoreDTO extends PlaceDTO {
  parity: ParityTallyDTO | number | null;
  reference: ParityTallyDTO | number | null;
  beyond: BeyondScoreDTO | number | null;
}

export interface ComparisonDTO {
  product: string;
  status: ParityStatus;
  rivals_only: boolean;
  baseline: string | null;
  baseline_label: string;
  baseline_note: string;
  also_replaces?: string[];
  rivals: string[];
  references: string[];
  lanes: string[];
  tested: Record<string, { version: string | null; date: string | null }>;
  headline: string;
  categories: { id: string; name: string; short?: string }[];
  rows: ParityRowDTO[];
  sources: ParitySourceDTO[];
  scores: Record<string, ParityLaneScoreDTO>;
  release: { version: string };
  lane_names: Record<string, string>;
  baseline_lane?: BaselineLaneDTO | null;
  current?: Record<string, { version: string; date: string | null; read: string | null; from: string }>;
  standing?: Record<string, VersionStandingDTO>;
  support_counts?: { run: number; independent: number; maker?: number; single: number };
  freshness: Record<string, { days: number | null; stale: boolean }>;
  proposals: { id?: number | string; row?: string; lane?: string; status?: string }[];
}

export interface ProposalChangeDTO {
  op: 'grade' | 'source' | 'tested' | 'gap' | 'row-add' | 'row-retire' | 'probe' | 'field' | 'product' | 'section';
  row?: string;
  lane?: string;
  to?: unknown;
  evidence?: string;
  sources?: string[];
  reason?: string;
  path?: string;
}

export interface ProposeResultDTO {
  path: string;
  branch: string;
  next: string;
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
  product: ProductSummaryDTO;
  lanes: LaneDTO[];
  category: CategoryDTO;
  sources: SourceDTO[];
  history: RowRevisionDTO[];
  proposals: ProposalDTO[];
}

export interface SearchDTO {
  products: (Pick<ProductSummaryDTO, 'id' | 'name'> & { official?: { pct: number | null } | null })[];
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

export type ScopeGrade = 'full' | 'partial' | 'none';

export interface SessionScopeDTO {
  kind: 'all' | 'grades' | 'categories' | 'chosen';
  grades?: ScopeGrade[];
  categories?: string[];
  rows: number;
  of: number;
}

export type SuggestionKind = 'improve' | 'setting' | 'grade' | 'check';

export interface SuggestionDTO {
  kind: SuggestionKind;
  text: string;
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
  scope?: SessionScopeDTO | null;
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
  suggestion?: SuggestionDTO | null;
  attachments: number[];
  guided?: boolean;
  command_seen?: boolean;
  created_at: string;
  updated_at: string;
}

export interface RowVerificationDTO {
  row: string;
  release: string;
  observed: Observed;
  via: 'consensus' | 'maintainer' | 'agent' | 'review';
  verified: boolean;
  testers: number;
  supporting: number[];
  agreed_at: string;
  verified_at: string | null;
}

export interface SessionRowDTO {
  id: string;
  cat: number;
  feature: string;
  baseline_note: string;
  official: string;
  starred?: boolean;
  guided?: boolean;
  checkable?: boolean;
  draft?: { note?: string; suggestion?: SuggestionDTO } | null;
  result: ResultDTO | null;
}

export interface SessionDetailDTO {
  resumed?: boolean;
  session: SessionDTO;
  rows: SessionRowDTO[];
  categories: CategoryDTO[];
}

export interface CommunityScoreDTO {
  pct: number | null;
  pts: number;
  agreed_rows: number;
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
  rank: number | null;
  product: ProductSummaryDTO;
  official: ScoreDTO | null;
  beyond?: BeyondBriefDTO | null;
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

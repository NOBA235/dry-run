/**
 * Core domain types for Dry Run.
 * Privacy invariant: no per-person scores, no raw Jira comment text stored or logged.
 */

export type Severity = 'high' | 'medium' | 'low';

export type CycleOutcome = 'returned' | 'approved' | 'in_review';

export type RehearsalMode = 'llm' | 'deterministic_fallback' | 'sample_precomputed';

export type SpendPurpose = 'extraction' | 'canonicalization' | 'rehearsal' | 'backtest' | 'other';

export type SpendStatus = 'completed' | 'blocked_cap' | 'blocked_kill_switch' | 'error';

export type BackfillStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface BackfillJob {
  id: string;
  scopeId: string;
  status: BackfillStatus;
  nextPageToken: string | null;
  processedIssues: number;
  cyclesUpserted: number;
  eligibleCommentsFound: number;
  restrictedCommentsSkipped: number;
  attemptCount: number;
  lastError: string | null;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface UpsertCycleInput {
  scopeId: string;
  issueKey: string;
  cycleNumber: number;
  submittedAt: string;
  resolvedAt: string | null;
  outcome: CycleOutcome;
  isSample?: boolean;
}

export interface UpsertObjectionInput {
  scopeId: string;
  cycleId: string;
  issueKey: string;
  commentId: string;
  categoryId?: string | null;
  rawCategory: string;
  paraphrase: string;
  severity: Severity;
  evidenceNeeded: string;
  promptVersion: string;
  isSample?: boolean;
}

export interface PlaybookCategoryView extends PlaybookCategory {
  meetsSupportThreshold: boolean;
  returnRatePct: number;
}

export interface PlaybookReadResult {
  scope: ReviewScope;
  totalReturnedCycles: number;
  supportThreshold: number;
  isSampleData: boolean;
  isEmpty: boolean;
  categories: PlaybookCategoryView[];
}

export interface SubmissionInput {
  scopeId: string;
  issueKey: string;
  summary: string;
  description: string;
  linkedConfluenceText?: string | null;
}

export interface RehearsalCitationView {
  restricted: boolean;
  issueKey: string | null;
  commentId: string | null;
  paraphrase: string | null;
}

export interface RehearsalObjectionItem {
  categorySlug: string;
  label: string;
  severity: Severity;
  returnedCycleCount: number;
  totalReturnedCycles: number;
  countText: string;
  fixHint: string;
  quotedSnippet: string;
  reason: string;
  citations: RehearsalCitationView[];
  restrictedSourceCount: number;
}

export interface RehearsalResult {
  status: 'ok' | 'no_playbook';
  scopeId: string;
  scopeName: string;
  issueKey: string;
  issueVersionHash: string;
  mode: RehearsalMode;
  cacheHit: boolean;
  isSampleData: boolean;
  supportThreshold: number;
  topK: number;
  checkedCategoryCount: number;
  likelyObjections: RehearsalObjectionItem[];
  llmCostUsd: number;
  fallbackNotice: string | null;
  promptVersion: string;
  checkedAt: string;
}

export interface AppSettings {
  id: 'default';
  budgetCapUsd: number;
  budgetPeriodEnd: string; // ISO date e.g. '2027-02-03'
  killSwitch: boolean;
  defaultModel: string;
  clusteringModel: string;
  supportThreshold: number;
  topK: number;
  sampleModeEnabled: boolean;
  updatedAt: string;
}

export interface ReviewScope {
  id: string;
  name: string;
  projectKey: string;
  issueTypes: string[];
  reviewQueueName: string;
  submittedStatus: string;
  returnedStatus: string;
  approvedStatus: string;
  isSample: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateScopeInput {
  name: string;
  projectKey: string;
  issueTypes: string[];
  reviewQueueName: string;
  submittedStatus: string;
  returnedStatus: string;
  approvedStatus: string;
  isSample?: boolean;
}

export interface UpdateSettingsInput {
  budgetCapUsd?: number;
  budgetPeriodEnd?: string;
  killSwitch?: boolean;
  defaultModel?: string;
  clusteringModel?: string;
  supportThreshold?: number;
  topK?: number;
  sampleModeEnabled?: boolean;
}

export interface ReviewCycle {
  id: string;
  scopeId: string;
  issueKey: string;
  cycleNumber: number;
  submittedAt: string;
  resolvedAt: string | null;
  outcome: CycleOutcome;
  isSample: boolean;
  createdAt: string;
}

export interface ObjectionRecord {
  id: string;
  scopeId: string;
  cycleId: string;
  issueKey: string;
  commentId: string;
  categoryId: string | null;
  rawCategory: string;
  paraphrase: string;
  severity: Severity;
  evidenceNeeded: string;
  promptVersion: string;
  isSample: boolean;
  createdAt: string;
}

export interface CitationRef {
  issueKey: string;
  commentId: string;
  paraphrase: string;
}

export interface PlaybookCategory {
  id: string;
  scopeId: string;
  slug: string;
  label: string;
  severity: Severity;
  fixHint: string;
  returnedCycleCount: number;
  totalReturnedCycles: number;
  exampleCitations: CitationRef[];
  isSample: boolean;
  updatedAt: string;
}

export interface CachedCheck {
  id: string;
  scopeId: string;
  issueKey: string;
  issueVersionHash: string;
  mode: RehearsalMode;
  resultJson: string;
  llmCostUsd: number;
  createdAt: string;
}

export interface BacktestRun {
  id: string;
  scopeId: string;
  splitMethod: string;
  isApproximate: boolean;
  approximateReason: string | null;
  learnCycles: number;
  testCycles: number;
  supportThreshold: number;
  topK: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  recall: number;
  precisionScore: number;
  isSample: boolean;
  createdAt: string;
}

export interface SpendLedgerEntry {
  id: string;
  purpose: SpendPurpose;
  scopeId: string | null;
  model: string;
  inputTokens: number;
  outputTokens: number;
  inputCreditsPer1M: number;
  outputCreditsPer1M: number;
  estimatedUsd: number;
  status: SpendStatus;
  createdAt: string;
}

export interface SpendSummary {
  totalUsd: number;
  budgetCapUsd: number;
  remainingUsd: number;
  killSwitch: boolean;
  isCapped: boolean;
  totalCalls: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  recentEntries: SpendLedgerEntry[];
}

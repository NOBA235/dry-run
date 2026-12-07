/**
 * Pure UI state derivation, calm plain-language copy registry, and chart data mappers.
 *
 * Principles enforced:
 *  - P2: Restricted citations always display "Restricted source" + count, never text.
 *  - P3: Honest numbers; sample data clearly labelled "Sample data"; approximate backtests disclosed.
 *  - P8: Calm, supportive copy ("likely objections"), avoiding predictive rejection phrasing.
 *  - P9: Every empty, loading, first-run, no-playbook, capped, and error state has clear copy.
 */

import type {
  BacktestRun,
  PlaybookReadResult,
  RehearsalCitationView,
  RehearsalResult,
  Severity,
} from './types';

export type IssuePanelViewState =
  | 'loading'
  | 'error'
  | 'first_run'
  | 'no_playbook'
  | 'ready_to_check'
  | 'results_clean'
  | 'results_flagged';

export const UI_COPY = {
  firstRun: {
    title: 'No review scopes configured yet',
    description:
      'Load zero-LLM sample data to explore a realistic Marketing → Legal playbook and run your first rehearsal in under two minutes, or configure a live review scope in Dry Run Admin.',
    ctaSample: 'Load Sample Data (0 LLM Calls)',
  },
  loadingPanel: 'Loading Dry Run review scopes and draft context…',
  loadingRehearsal: 'Checking draft against historical review objections…',
  noPlaybook: {
    title: 'Not enough review history yet',
    description:
      'Dry Run only flags objections backed by recurring past reviews (at least 3 returned cycles with verified citations). Run a backfill or load sample data to build a playbook first.',
  },
  cappedWarning: {
    title: 'Live Forge LLM calls are paused',
    description:
      'Budget cap or admin kill switch is active. Dry Run is using deterministic keyword/BM25 matching at $0.00 cost.',
  },
  errorGeneric: {
    title: 'Could not complete Dry Run check',
    description: 'Something went wrong while loading or rehearsing this issue. Please retry.',
  },
  cleanRehearsal: {
    title: 'No likely objections flagged',
    description:
      'This draft covers the recurring gaps checked in this review queue’s playbook. Reviewers still make the final call.',
  },
  flaggedSummaryPrefix: 'Likely objections to address before submitting',
  restrictedSourceLabel: 'Restricted source',
  sampleDataBadge: 'Sample data',
  emptyPlaybooks: {
    title: 'No playbook categories yet',
    description:
      'Backfill past Jira review cycles or load zero-LLM sample data to see what this reviewing team consistently sends back.',
  },
  emptyBacktest: {
    title: 'No backtest results recorded yet',
    description:
      'Load sample data or backfill at least 5 completed review cycles to measure recall and precision on held-out reviews.',
  },
} as const;

export const DEMO_UNFIXED_DRAFT = {
  issueKey: 'MKT-128',
  summary: 'Q4 Security & Launch Page — "Fastest Workflow Tool"',
  description:
    'Public landing page announcing Q4 launch with headline "The fastest workflow tool in the industry", a 25% off annual bundle promo, CloudCo partner logo on hero banner, and lead-capture signup form.',
};

export const DEMO_FIXED_DRAFT = {
  issueKey: 'MKT-128',
  summary: 'Q4 Security & Launch Page — Workflow Launch',
  description:
    'Public landing page announcing Q4 launch with dated benchmark study (report quarter Q3 2026), 25% off annual bundle valid through Dec 31 2026 UTC (new customers only, exclusion rules linked), CloudCo written co-branding approval attached, Terms & Conditions link in legal footer, and lead-capture signup form with Privacy Notice link and unchecked opt-in consent.',
};

export function deriveIssuePanelState(params: {
  loading: boolean;
  error: string | null;
  scopeCount: number;
  rehearsal: RehearsalResult | null;
}): IssuePanelViewState {
  if (params.loading) return 'loading';
  if (params.error) return 'error';
  if (params.scopeCount === 0) return 'first_run';
  if (!params.rehearsal) return 'ready_to_check';
  if (params.rehearsal.status === 'no_playbook') return 'no_playbook';
  if (params.rehearsal.likelyObjections.length === 0) return 'results_clean';
  return 'results_flagged';
}

export function severityLozengeAppearance(
  severity: Severity
): 'removed' | 'moved' | 'default' {
  if (severity === 'high') return 'removed';
  if (severity === 'medium') return 'moved';
  return 'default';
}

export function formatRiskHeadline(result: RehearsalResult): {
  title: string;
  appearance: 'success' | 'warning' | 'information';
  summary: string;
} {
  const count = result.likelyObjections.length;
  if (count === 0) {
    return {
      title: UI_COPY.cleanRehearsal.title,
      appearance: 'success',
      summary: `Checked ${result.checkedCategoryCount} recurring categories for ${result.scopeName}. ${UI_COPY.cleanRehearsal.description}`,
    };
  }

  const highCount = result.likelyObjections.filter((o) => o.severity === 'high').length;
  return {
    title: `${count} likely ${count === 1 ? 'objection' : 'objections'} found before review`,
    appearance: 'warning',
    summary:
      highCount > 0
        ? `${highCount} high-priority ${highCount === 1 ? 'gap' : 'gaps'} based on recurring past returns in ${result.scopeName}. Fix these first to help your submission pass on the first review.`
        : `Based on recurring past returns in ${result.scopeName}. Addressing these items before submitting helps avoid preventable review loops.`,
  };
}

export function formatCitationLine(citation: RehearsalCitationView): string {
  if (citation.restricted || !citation.issueKey || !citation.commentId) {
    return `${UI_COPY.restrictedSourceLabel} — you do not have permission to view this issue`;
  }
  const snippet = citation.paraphrase ? `: ${citation.paraphrase}` : '';
  return `${citation.issueKey}#${citation.commentId}${snippet}`;
}

export function formatRestrictedSourceSummary(restrictedCount: number): string | null {
  if (restrictedCount <= 0) return null;
  return `${restrictedCount} ${restrictedCount === 1 ? 'restricted source' : 'restricted sources'} (hidden to respect Jira permissions)`;
}

export function buildPlaybookChartData(playbook: PlaybookReadResult): Array<{
  category: string;
  returnedCycles: number;
}> {
  return playbook.categories.slice(0, 8).map((cat) => ({
    category: cat.label.length > 36 ? `${cat.label.slice(0, 35)}…` : cat.label,
    returnedCycles: cat.returnedCycleCount,
  }));
}

export function buildBacktestChartData(backtest: BacktestRun): Array<{
  metric: string;
  percentage: number;
}> {
  const recallPct = Math.round(backtest.recall * 100);
  const precisionPct = Math.round(backtest.precisionScore * 100);
  const f1 =
    backtest.recall + backtest.precisionScore > 0
      ? (2 * backtest.recall * backtest.precisionScore) / (backtest.recall + backtest.precisionScore)
      : 0;
  const f1Pct = Math.round(f1 * 100);

  return [
    { metric: 'Recall (Real objections caught)', percentage: recallPct },
    { metric: 'Precision (Flags that were real)', percentage: precisionPct },
    { metric: 'F1 Balance', percentage: f1Pct },
  ];
}

export function buildBacktestHeadline(backtest: BacktestRun): {
  headline: string;
  plainExplanation: string;
  recallPct: number;
  precisionPct: number;
  f1Pct: number;
} {
  const recallPct = Math.round(backtest.recall * 100);
  const precisionPct = Math.round(backtest.precisionScore * 100);
  const f1 =
    backtest.recall + backtest.precisionScore > 0
      ? (2 * backtest.recall * backtest.precisionScore) / (backtest.recall + backtest.precisionScore)
      : 0;
  const f1Pct = Math.round(f1 * 100);

  return {
    headline: `Caught ${recallPct}% of recurring objections at ${precisionPct}% precision on held-out reviews`,
    plainExplanation: `Dry Run learned only from the oldest ${backtest.learnCycles} completed reviews (80%), then checked the newest ${backtest.testCycles} reviews (20%) it had never seen. Across those held-out reviews it logged ${backtest.truePositives} true catches, ${backtest.falsePositives} false alarms, and ${backtest.falseNegatives} missed objections (support threshold ≥ ${backtest.supportThreshold}, top ${backtest.topK} categories).`,
    recallPct,
    precisionPct,
    f1Pct,
  };
}

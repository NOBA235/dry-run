import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createRepositories } from '../../db/repositories';
import { InMemorySqlExecutor } from '../../db/__tests__/in-memory-sql';
import { LlmGateway } from '../llm-gateway';
import { getPlaybookForScope } from '../playbook';
import { rehearseSubmission } from '../rehearsal';
import { loadSampleData } from '../sample-loader';
import {
  buildBacktestChartData,
  buildBacktestHeadline,
  buildPlaybookChartData,
  DEMO_FIXED_DRAFT,
  DEMO_UNFIXED_DRAFT,
  deriveIssuePanelState,
  formatCitationLine,
  formatRestrictedSourceSummary,
  formatRiskHeadline,
  UI_COPY,
} from '../ui-state';

function collectFiles(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      out.push(...collectFiles(full, exts));
    } else if (exts.some((e) => name.endsWith(e))) {
      out.push(full);
    }
  }
  return out;
}

describe('UI state machine, calm copy (P8), and P2 restricted-source formatting', () => {
  it('derives all required issue panel states cleanly', () => {
    expect(deriveIssuePanelState({ loading: true, error: null, scopeCount: 0, rehearsal: null })).toBe('loading');
    expect(deriveIssuePanelState({ loading: false, error: 'Boom', scopeCount: 1, rehearsal: null })).toBe('error');
    expect(deriveIssuePanelState({ loading: false, error: null, scopeCount: 0, rehearsal: null })).toBe('first_run');
    expect(deriveIssuePanelState({ loading: false, error: null, scopeCount: 1, rehearsal: null })).toBe('ready_to_check');
    expect(
      deriveIssuePanelState({
        loading: false,
        error: null,
        scopeCount: 1,
        rehearsal: { status: 'no_playbook', likelyObjections: [] } as never,
      })
    ).toBe('no_playbook');
    expect(
      deriveIssuePanelState({
        loading: false,
        error: null,
        scopeCount: 1,
        rehearsal: { status: 'ok', likelyObjections: [] } as never,
      })
    ).toBe('results_clean');
    expect(
      deriveIssuePanelState({
        loading: false,
        error: null,
        scopeCount: 1,
        rehearsal: { status: 'ok', likelyObjections: [{}] } as never,
      })
    ).toBe('results_flagged');
  });

  it('masks restricted citations without leaking text (P2)', () => {
    expect(
      formatCitationLine({
        restricted: true,
        issueKey: null,
        commentId: null,
        paraphrase: null,
      })
    ).toContain('Restricted source');
    expect(formatRestrictedSourceSummary(0)).toBeNull();
    expect(formatRestrictedSourceSummary(2)).toContain('2 restricted sources');
  });

  it('enforces calm P8 wording across all frontend files (never "will be rejected")', () => {
    const frontendDir = join(process.cwd(), 'src', 'frontend');
    const files = [...collectFiles(frontendDir, ['.tsx']), join(process.cwd(), 'src', 'lib', 'ui-state.ts')];
    expect(files.length).toBeGreaterThanOrEqual(6);

    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      expect(content.toLowerCase()).not.toContain('will be rejected');
      expect(content.toLowerCase()).not.toContain('reviewer score');
      expect(content.toLowerCase()).not.toContain('submitter score');
    }

    // Every empty/error/capped/first-run state has explicit copy
    expect(UI_COPY.firstRun.title.length).toBeGreaterThan(5);
    expect(UI_COPY.noPlaybook.description.length).toBeGreaterThan(20);
    expect(UI_COPY.cappedWarning.description.length).toBeGreaterThan(20);
    expect(UI_COPY.errorGeneric.description.length).toBeGreaterThan(10);
    expect(UI_COPY.emptyPlaybooks.description.length).toBeGreaterThan(20);
    expect(UI_COPY.emptyBacktest.description.length).toBeGreaterThan(20);
  });

  it('verifies accessible labels on interactive controls and status indicators across src/frontend/', () => {
    const frontendDir = join(process.cwd(), 'src', 'frontend');
    const files = collectFiles(frontendDir, ['.tsx']);

    for (const file of files) {
      const content = readFileSync(file, 'utf8');

      // Every Spinner must declare an accessible label
      for (const m of content.matchAll(/<Spinner\b[^>]*>/g)) {
        expect(m[0], `Missing label on Spinner in ${file}`).toMatch(/\blabel=/);
      }
      // Every ProgressBar must declare ariaLabel
      for (const m of content.matchAll(/<ProgressBar\b[^>]*>/g)) {
        expect(m[0], `Missing ariaLabel on ProgressBar in ${file}`).toMatch(/\bariaLabel=/);
      }
      // Every ProgressTracker must declare label
      for (const m of content.matchAll(/<ProgressTracker\b[^>]*>/g)) {
        expect(m[0], `Missing label on ProgressTracker in ${file}`).toMatch(/\blabel=/);
      }
      // Every ButtonGroup must declare label
      for (const m of content.matchAll(/<ButtonGroup\b[^>]*>/g)) {
        expect(m[0], `Missing label on ButtonGroup in ${file}`).toMatch(/\blabel=/);
      }
      // Every Textfield / TextArea must have an id paired with Label labelFor
      for (const m of content.matchAll(/<(Textfield|TextArea)\b[\s\S]*?\/>/g)) {
        const idMatch = m[0].match(/\bid="([^"]+)"/);
        expect(idMatch, `Missing id on form input in ${file}`).not.toBeNull();
        expect(content, `Missing <Label labelFor="${idMatch?.[1]}"> in ${file}`).toContain(
          `labelFor="${idMatch?.[1]}"`
        );
      }
      // Every Select must have inputId paired with Label labelFor
      for (const m of content.matchAll(/<Select\b[\s\S]*?\/>/g)) {
        const idMatch = m[0].match(/\binputId="([^"]+)"/);
        expect(idMatch, `Missing inputId on Select in ${file}`).not.toBeNull();
        expect(content, `Missing <Label labelFor="${idMatch?.[1]}"> in ${file}`).toContain(
          `labelFor="${idMatch?.[1]}"`
        );
      }
    }
  });
});

describe('Fresh-install empty-site 3-step onboarding journey (zero LLM calls, < 2 minutes — P9)', () => {
  it('reaches a populated playbook, backtest, and working rehearsal from an empty database with 0 LLM calls', async () => {
    const startedAt = Date.now();
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    const chatSpy = vi.fn(async () => {
      throw new Error('Zero-LLM sample onboarding must NEVER call Forge LLM');
    });
    const gateway = new LlmGateway(repos, {
      list: vi.fn(async () => ({ models: [] })),
      chat: chatSpy,
    });

    // Fresh install starts completely empty
    expect(await repos.scopes.list()).toHaveLength(0);

    // Step 1: One-click Load Sample Data (0 LLM calls)
    const sample = await loadSampleData(repos);
    expect(sample.llmCallsUsed).toBe(0);
    expect(sample.isSampleData).toBe(true);

    // Step 2: Inspect populated Playbook & Backtest
    const playbook = await getPlaybookForScope(repos, sample.scopeId);
    expect(playbook).not.toBeNull();
    expect(playbook!.isSampleData).toBe(true);
    expect(playbook!.categories.length).toBe(5);
    expect(buildPlaybookChartData(playbook!)).toHaveLength(5);

    const backtest = await repos.backtests.getLatestByScope(sample.scopeId);
    expect(backtest).not.toBeNull();
    expect(backtest!.isSample).toBe(true);
    expect(buildBacktestChartData(backtest!)).toHaveLength(3);
    expect(buildBacktestHeadline(backtest!).headline).toContain('%');

    // Step 3a: Rehearse realistic unfixed draft -> flags cited likely objections
    const unfixed = await rehearseSubmission(repos, gateway, {
      scopeId: sample.scopeId,
      ...DEMO_UNFIXED_DRAFT,
    });
    expect(unfixed.status).toBe('ok');
    expect(unfixed.isSampleData).toBe(true);
    expect(unfixed.llmCostUsd).toBe(0);
    expect(unfixed.likelyObjections.length).toBeGreaterThanOrEqual(3);
    expect(formatRiskHeadline(unfixed).appearance).toBe('warning');

    // Step 3b: Apply suggested fixes & re-check -> passes cleanly with 0 likely objections!
    const fixed = await rehearseSubmission(repos, gateway, {
      scopeId: sample.scopeId,
      ...DEMO_FIXED_DRAFT,
    });
    expect(fixed.status).toBe('ok');
    expect(fixed.likelyObjections).toHaveLength(0);
    expect(formatRiskHeadline(fixed).appearance).toBe('success');

    // Verify ZERO LLM calls and under-2-minute execution
    const settings = await repos.settings.getOrCreateDefault();
    const spend = await repos.spendLedger.getSummary(settings);
    expect(spend.totalCalls).toBe(0);
    expect(spend.totalUsd).toBe(0);
    expect(chatSpy).not.toHaveBeenCalled();
    expect(Date.now() - startedAt).toBeLessThan(2_000);
  });
});

import { describe, expect, it } from 'vitest';
import { TWENTY_REVIEW_COMMENTS } from './s1-forge-llm/comments-20.ts';
import {
  SpikeSpendMeter,
  estimateCostUsd,
  parseAndVerifyObjections,
} from './s1-forge-llm/spend-meter.ts';
import { validatorHandler } from './s2-submit-hook/index.ts';
import {
  computeRetryDelayMs,
  needsChangelogPagination,
  needsCommentPagination,
} from './s3-backfill/index.ts';
import { getSpikePlaybook } from './s4-rovo-agent/index.ts';
import { helloMcpTool } from './s5-rovo-mcp/index.ts';
import { buildSeedDataset } from './s10-seeding/dataset.ts';
import { generateSampleFixture } from './s10-seeding/seed-jira.ts';

describe('S1: Forge LLM spend meter & P1 citation validator', () => {
  it('computes exact credit-to-USD cost for Haiku 5.5 and Haiku 4.5', () => {
    // 2M input + 0.5M output on claude-haiku-5-5 (5/5 credits @ $0.10/$0.50) = $1.00 + $1.25 = $2.25
    expect(estimateCostUsd('claude-haiku-5-5', 2_000_000, 500_000)).toBe(2.25);
    // 1M input + 1M output on claude-haiku-4-5-20251001 = $1.00 + $5.00 = $6.00
    expect(estimateCostUsd('claude-haiku-4-5-20251001', 1_000_000, 1_000_000)).toBe(6.0);
  });

  it('enforces hard cap and kill switch (P5)', () => {
    const meter = new SpikeSpendMeter(1.0);
    expect(meter.canSpend(0.5).allowed).toBe(true);
    meter.record('claude-haiku-4-5-20251001', 500_000, 100_000); // $0.50 + $0.50 = $1.00
    expect(meter.getTotalUsd()).toBe(1.0);
    expect(meter.canSpend(0.01).allowed).toBe(false);

    const meter2 = new SpikeSpendMeter(15.0);
    meter2.setKillSwitch(true);
    expect(meter2.canSpend(0.01).allowed).toBe(false);
  });

  it('drops hallucinated comment_ids (P1: No citation, no warning)', () => {
    const allowed = new Set(['10001', '10002']);
    const raw = `\`\`\`json
    {
      "objections": [
        { "category": "Claim substantiation", "paraphrase": "Unsubstantiated superlative", "severity": "high", "evidence_needed": "Benchmark link", "comment_id": "10001" },
        { "category": "Invented", "paraphrase": "Hallucinated item", "severity": "low", "evidence_needed": "None", "comment_id": "99999" }
      ]
    }
    \`\`\``;
    const res = parseAndVerifyObjections(raw, allowed);
    expect(res.validJson).toBe(true);
    expect(res.accepted).toHaveLength(1);
    expect(res.accepted[0].comment_id).toBe('10001');
    expect(res.droppedInvalidCitation).toBe(1);
  });

  it('has 20 realistic review comments with unique comment IDs', () => {
    expect(TWENTY_REVIEW_COMMENTS).toHaveLength(20);
    const ids = new Set(TWENTY_REVIEW_COMMENTS.map((c) => c.commentId));
    expect(ids.size).toBe(20);
  });
});

describe('S2: Submit-time validator spike', () => {
  it('flags unqualified superlative claims and allows clean summaries', async () => {
    const blocked = await validatorHandler({
      issue: { key: 'MKT-1', fields: { summary: 'Launch fastest tool ever' } },
    });
    expect(blocked.result).toBe(false);
    expect(blocked.errorMessage).toContain('Likely Legal objection');

    const ok = await validatorHandler({
      issue: { key: 'MKT-2', fields: { summary: 'May changelog blog post' } },
    });
    expect(ok.result).toBe(true);
  });
});

describe('S3: Backfill pagination & retry helpers', () => {
  it('triggers sub-pagination whenever total > returned or total > 20', () => {
    expect(needsCommentPagination({ total: 25, comments: new Array(20) })).toBe(true);
    expect(needsCommentPagination({ total: 5, comments: new Array(5) })).toBe(false);
    expect(needsChangelogPagination({ total: 21, histories: new Array(20) })).toBe(true);
    expect(needsChangelogPagination({ total: 8, histories: new Array(8) })).toBe(false);
  });

  it('respects Retry-After and caps backoff at 30s', () => {
    expect(computeRetryDelayMs('5', 0)).toBe(5000);
    expect(computeRetryDelayMs('120', 0)).toBe(30_000);
    expect(computeRetryDelayMs(null, 2)).toBe(4000);
  });
});

describe('S4 & S5: Rovo agent & MCP tool handlers', () => {
  it('returns cited playbook for Legal queue and refuses unknown queue', async () => {
    const found = await getSpikePlaybook({ reviewQueue: 'Legal' });
    expect(found.found).toBe(true);
    expect(found.categories?.[0].citations.length).toBeGreaterThan(0);

    const missing = await getSpikePlaybook({ reviewQueue: 'UnknownQueue' });
    expect(missing.found).toBe(false);
  });

  it('responds cleanly from S5 MCP hello tool', async () => {
    const res = await helloMcpTool({ callerName: 'ClaudeDesktop' });
    expect(res.ok).toBe(true);
    expect(res.message).toContain('ClaudeDesktop');
  });
});

describe('S10: 30-issue seeder & zero-LLM sample fixture', () => {
  it('generates 30 issues and a valid zero-LLM sample fixture with real citations', () => {
    const issues = buildSeedDataset();
    expect(issues).toHaveLength(30);

    const fixture = generateSampleFixture(issues);
    expect(fixture.isSampleData).toBe(true);
    expect(fixture.label).toBe('Sample data');
    expect(fixture.playbook.length).toBe(5);

    const allIssueKeys = new Set(issues.map((i) => i.sampleKey));
    for (const cat of fixture.playbook) {
      expect(cat.citations.length).toBeGreaterThanOrEqual(2);
      for (const cit of cat.citations) {
        expect(allIssueKeys.has(cit.issueKey)).toBe(true);
      }
    }

    expect(fixture.backtest.learnCycleCount + fixture.backtest.testCycleCount).toBe(
      fixture.summary.completedCycles
    );
    expect(fixture.backtest.recall).toBeGreaterThanOrEqual(0);
    expect(fixture.backtest.recall).toBeLessThanOrEqual(1);
    expect(fixture.sampleRehearsals.every((r) => r.llmCallsUsed === 0)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { buildSeedDataset, PLANTED_CATEGORIES } from '../../../spikes/s10-seeding/dataset';
import { createRepositories } from '../../db/repositories';
import { InMemorySqlExecutor } from '../../db/__tests__/in-memory-sql';
import {
  buildLearnSplitPlaybook,
  computeClassificationMetrics,
  runChronologicalBacktest,
  splitCyclesChronologically,
  tuneBacktestParameters,
  type BacktestCycleInput,
} from '../backtest';

function buildSampleBacktestInputs(): BacktestCycleInput[] {
  const catMeta = new Map(PLANTED_CATEGORIES.map((c) => [c.key, c]));
  const rawIssues = buildSeedDataset().filter((i) => i.outcome !== 'in_review');

  const nowMs = Date.parse('2026-12-01T00:00:00Z');
  return rawIssues.map((iss) => {
    const submittedAt = new Date(nowMs - iss.createdDaysAgo * 86_400_000).toISOString();
    const objectionComments = iss.comments.filter((c) => c.plantedCategory !== null);
    const actualSlugs = [...new Set(objectionComments.map((c) => c.plantedCategory!))];

    return {
      cycleId: `cyc_sample_${iss.sampleKey}_1`,
      issueKey: iss.sampleKey,
      submittedAt,
      outcome: iss.outcome === 'returned_then_approved' ? 'returned' : 'approved',
      summary: iss.summary,
      description: iss.description,
      actualCategorySlugs: actualSlugs,
      objectionDetails: objectionComments.map((c) => {
        const meta = catMeta.get(c.plantedCategory! as (typeof PLANTED_CATEGORIES)[number]['key'])!;
        return {
          categorySlug: meta.key,
          label: meta.label,
          severity: meta.severity,
          fixHint: meta.fixHint,
          commentId: c.id,
          paraphrase: c.body.replace(/^\[Legal Review Queue\]\s*Returned(\s*\(round \d+\))?:\s*/i, ''),
        };
      }),
    };
  });
}

/**
 * Independent 30-cycle realistic SaaS campaign & compliance dataset with
 * reconstructed submit-time text (simulating a real Jira project history run).
 */
function buildRealisticRunInputs(): BacktestCycleInput[] {
  const catMeta = new Map(PLANTED_CATEGORIES.map((c) => [c.key, c]));
  const baseMs = Date.parse('2026-07-01T09:00:00Z');
  const day = 86_400_000;

  const entries: Array<{
    key: string;
    summary: string;
    description: string;
    cats: Array<(typeof PLANTED_CATEGORIES)[number]['key']>;
  }> = [
    // Learn 80% (oldest 24 cycles)
    { key: 'REV-1', summary: 'Q3 Fastest Analytics Landing Page', description: 'Hero claims fastest analytics tool with signup form.', cats: ['claim-substantiation', 'privacy-consent'] },
    { key: 'REV-2', summary: 'Summer 25% Off Promo Email Blast', description: 'Promotional discount email blast offering 25% off annual plan.', cats: ['promo-eligibility', 'legal-disclaimer', 'privacy-consent'] },
    { key: 'REV-3', summary: 'Partner Webinar with CloudCo', description: 'Registration form featuring CloudCo logo.', cats: ['third-party-trademark', 'privacy-consent'] },
    { key: 'REV-4', summary: 'July Changelog Post', description: 'Standard blog footer included summarizing bug fixes.', cats: [] },
    { key: 'REV-5', summary: 'Enterprise 100% Uptime Ad Copy', description: 'Paid campaign promising 100% uptime and zero-risk deployment.', cats: ['claim-substantiation'] },
    { key: 'REV-6', summary: 'Partner Logo Banner Refresh', description: 'Displays Slack and Microsoft Teams logos on landing page.', cats: ['third-party-trademark', 'legal-disclaimer'] },
    { key: 'REV-7', summary: 'Q3 Giveaway Raffle Flyer', description: 'Conference giveaway raffle with promotional code.', cats: ['promo-eligibility', 'legal-disclaimer'] },
    { key: 'REV-8', summary: 'Internal FAQ Update', description: 'Internal-only notes with legal footer included.', cats: [] },
    { key: 'REV-9', summary: 'EU Newsletter Waitlist', description: 'Newsletter waitlist collecting work emails.', cats: ['privacy-consent'] },
    { key: 'REV-10', summary: 'Customer Story — 3x Faster Releases', description: 'FinBank brand mark and 3x faster delivery claim.', cats: ['claim-substantiation', 'third-party-trademark'] },
    { key: 'REV-11', summary: 'Referral Gift Card Landing Page', description: 'Referral gift card offer on public landing page.', cats: ['promo-eligibility', 'legal-disclaimer'] },
    { key: 'REV-12', summary: 'Roadmap Press Release', description: 'Public press release announcing Q4 roadmap and #1 rating.', cats: ['claim-substantiation', 'legal-disclaimer'] },
    { key: 'REV-13', summary: 'API Docs Typography Guide', description: 'Public developer documentation with standard license footer.', cats: [] },
    { key: 'REV-14', summary: 'ROI Calculator Microsite', description: 'Interactive calculator with email me report modal.', cats: ['legal-disclaimer', 'privacy-consent'] },
    { key: 'REV-15', summary: 'Partner Directory Listing', description: 'App listing showing partner logos and promotional discount.', cats: ['third-party-trademark', 'promo-eligibility', 'legal-disclaimer'] },
    { key: 'REV-16', summary: 'Search Ad — Saves 10 Hours Weekly', description: 'Ad headline "Saves 10 hours per team" with zero-risk guarantee.', cats: ['claim-substantiation'] },
    { key: 'REV-17', summary: 'Autumn Bundle Discount Email', description: 'Email blast offering 30% bundle savings.', cats: ['promo-eligibility', 'legal-disclaimer', 'privacy-consent'] },
    { key: 'REV-18', summary: 'Engineering Culture Blog', description: 'Recruiting article with standard brand review complete.', cats: [] },
    { key: 'REV-19', summary: 'Competitor Comparison Matrix', description: 'Compares uptime against CompetitorX using #1 claim.', cats: ['claim-substantiation', 'third-party-trademark'] },
    { key: 'REV-20', summary: 'Webinar Lead-Capture Page', description: 'Landing page with HubSpot form for enterprise webinar.', cats: ['privacy-consent', 'legal-disclaimer'] },
    { key: 'REV-21', summary: 'Black Friday First 50 Upgrades', description: 'Waitlist for first 50 upgrades at 20% off.', cats: ['promo-eligibility', 'privacy-consent'] },
    { key: 'REV-22', summary: 'Pricing Matrix Update', description: 'Updated matrix with billing footnote and Privacy Policy link.', cats: [] },
    { key: 'REV-23', summary: 'Customer Logo Wall Slide', description: 'Closing slide displaying 6 customer logos.', cats: ['third-party-trademark'] },
    { key: 'REV-24', summary: 'Podcast Read — Guaranteed Compliance', description: 'Podcast script claiming guaranteed compliance.', cats: ['claim-substantiation', 'legal-disclaimer'] },

    // Held-out newest 20% (6 test cycles)
    { key: 'REV-25', summary: 'Q4 Launch — Fastest Review Tool', description: 'Landing page claiming fastest tool with signup form.', cats: ['claim-substantiation', 'privacy-consent', 'legal-disclaimer'] },
    { key: 'REV-26', summary: 'Year-End 20% Off Annual Bundle', description: 'Promotional email blast offering 20% off annual seats.', cats: ['promo-eligibility', 'legal-disclaimer', 'privacy-consent'] },
    { key: 'REV-27', summary: 'Co-Branded Slack Integration Guide', description: 'Public landing page featuring Slack logo and written co-branding approval, Terms & Conditions link.', cats: [] },
    { key: 'REV-28', summary: 'Partner Case Study — 4x Faster Audits', description: 'Displays partner logos and claims 4x faster audits.', cats: ['claim-substantiation', 'third-party-trademark'] },
    { key: 'REV-29', summary: 'Winter Support Hours Banner', description: 'Informational in-app notice with standard footer.', cats: [] },
    { key: 'REV-30', summary: 'Holiday Referral Giveaway', description: 'Giveaway raffle on landing page with waitlist email form.', cats: ['promo-eligibility', 'legal-disclaimer', 'privacy-consent'] },
  ];

  return entries.map((e, idx) => ({
    cycleId: `cyc_real_${e.key}_1`,
    issueKey: e.key,
    submittedAt: new Date(baseMs + idx * 4 * day).toISOString(),
    outcome: e.cats.length > 0 ? 'returned' : 'approved',
    summary: e.summary,
    description: e.description,
    actualCategorySlugs: e.cats,
    objectionDetails: e.cats.map((slug, cIdx) => {
      const meta = catMeta.get(slug)!;
      return {
        categorySlug: meta.key,
        label: meta.label,
        severity: meta.severity,
        fixHint: meta.fixHint,
        commentId: `rc-${idx + 1}-${cIdx + 1}`,
        paraphrase: `${meta.label} noted on ${e.key}.`,
      };
    }),
  }));
}

describe('Backtest maths & temporal split unit tests', () => {
  it('computes exact micro-averaged TP, FP, FN, recall, precision, and F1 (including zero-division edge cases)', () => {
    const res = computeClassificationMetrics([
      { actual: new Set(['a', 'b']), predicted: new Set(['a', 'c']) }, // 1 TP, 1 FP, 1 FN
      { actual: new Set(['b']), predicted: new Set(['b']) }, // 1 TP
      { actual: new Set([]), predicted: new Set([]) }, // clean pass
    ]);
    expect(res).toEqual({
      truePositives: 2,
      falsePositives: 1,
      falseNegatives: 1,
      recall: 0.667,
      precisionScore: 0.667,
      f1: 0.667,
    });

    const empty = computeClassificationMetrics([]);
    expect(empty).toEqual({
      truePositives: 0,
      falsePositives: 0,
      falseNegatives: 0,
      recall: 0,
      precisionScore: 0,
      f1: 0,
    });
  });

  it('splits chronologically 80/20 with strictly zero temporal leakage into learn playbook', () => {
    const sample = buildSampleBacktestInputs();
    const { learnCycles, testCycles } = splitCyclesChronologically(sample, 0.8);

    expect(learnCycles).toHaveLength(21);
    expect(testCycles).toHaveLength(6);

    const maxLearnTs = Math.max(...learnCycles.map((c) => Date.parse(c.submittedAt)));
    const minTestTs = Math.min(...testCycles.map((c) => Date.parse(c.submittedAt)));
    expect(maxLearnTs).toBeLessThanOrEqual(minTestTs);

    const learnPlaybook = buildLearnSplitPlaybook('scope_test', learnCycles, true);
    const testKeys = new Set(testCycles.map((c) => c.issueKey));
    for (const cat of learnPlaybook) {
      for (const cit of cat.exampleCitations) {
        expect(testKeys.has(cit.issueKey)).toBe(false);
      }
    }
  });
});

describe('Backtest runs & parameter tuning (sample data + realistic reconstructed-text run)', () => {
  it('runs and persists chronological 80/20 backtest on Sample data (clearly labelled)', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    const sampleCycles = buildSampleBacktestInputs();

    const out = await runChronologicalBacktest(repos, sampleCycles, {
      scopeId: 'sample-mkt-legal',
      supportThreshold: 3,
      topK: 5,
      isApproximate: true,
      approximateReason:
        'Sample data run: submission text comes from precomputed issue snapshots rather than historical Jira field diffs.',
      isSample: true,
    });

    console.log('\n=== BACKTEST REPORT: SAMPLE DATA ===');
    console.log(JSON.stringify({ run: out.run, f1: out.f1, perTestCycle: out.perTestCycle }, null, 2));

    expect(out.run.isSample).toBe(true);
    expect(out.run.isApproximate).toBe(true);
    expect(out.run.learnCycles).toBe(21);
    expect(out.run.testCycles).toBe(6);
    expect(out.run.recall).toBeGreaterThan(0);

    const persisted = await repos.backtests.getLatestByScope('sample-mkt-legal');
    expect(persisted?.id).toBe(out.run.id);
  });

  it('runs and persists backtest on realistic 30-cycle dataset and tunes supportThreshold & topK', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    const realisticCycles = buildRealisticRunInputs();

    const tuning = await tuneBacktestParameters(realisticCycles, 'realistic-local-scope', [2, 3, 4], [3, 5, 7]);
    const out = await runChronologicalBacktest(repos, realisticCycles, {
      scopeId: 'realistic-local-scope',
      supportThreshold: tuning.best.supportThreshold,
      topK: tuning.best.topK,
      isApproximate: true,
      approximateReason:
        'Submit-time text reconstructed from final issue summary/description (Jira does not store historical description snapshots in basic search).',
      isSample: false,
    });

    console.log('\n=== BACKTEST REPORT: REALISTIC RECONSTRUCTED-TEXT RUN ===');
    console.log(
      JSON.stringify(
        {
          tunedBest: tuning.best,
          run: out.run,
          f1: out.f1,
          grid: tuning.grid,
        },
        null,
        2
      )
    );

    expect(out.run.learnCycles).toBe(24);
    expect(out.run.testCycles).toBe(6);
    expect(out.run.isApproximate).toBe(true);
    expect(out.run.recall).toBeGreaterThanOrEqual(0.8);
    expect(out.run.precisionScore).toBeGreaterThanOrEqual(0.8);

    const persisted = await repos.backtests.getLatestByScope('realistic-local-scope');
    expect(persisted?.id).toBe(out.run.id);
  });
});

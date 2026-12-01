/**
 * S10 — Dev-site Jira seeding script + zero-LLM sample fixture generator.
 *
 * Usage:
 *   npx tsx s10-seeding/seed-jira.ts --dry-run
 *   npx tsx s10-seeding/seed-jira.ts --generate-fixture
 *
 * Live seeding against a Jira Cloud dev site (requires env vars):
 *   JIRA_BASE_URL=https://<site>.atlassian.net
 *   JIRA_EMAIL=you@example.com
 *   JIRA_API_TOKEN=<api-token>
 *   JIRA_PROJECT_KEY=MKT
 *   npx tsx s10-seeding/seed-jira.ts --live
 */

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSeedDataset, PLANTED_CATEGORIES, type SeedIssue } from './dataset.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));

interface SampleFixture {
  schemaVersion: '1.0';
  isSampleData: true;
  label: 'Sample data';
  generatedAt: string;
  scope: {
    id: string;
    name: string;
    projectKey: string;
    reviewQueueName: string;
    submittedStatus: string;
    returnedStatus: string;
    approvedStatus: string;
  };
  summary: {
    totalIssues: number;
    completedCycles: number;
    returnedCycles: number;
    approvedFirstTryCycles: number;
    inReviewCount: number;
  };
  playbook: Array<{
    categoryKey: string;
    label: string;
    severity: 'high' | 'medium' | 'low';
    returnedCycleCount: number;
    totalReturnedCycles: number;
    fixHint: string;
    citations: Array<{
      issueKey: string;
      commentId: string;
      paraphrase: string;
    }>;
  }>;
  backtest: {
    splitMethod: 'time_80_20';
    isApproximate: true;
    approximateReason: 'Sample fixture uses precomputed submission snapshots without Jira field-level revision diffs.';
    learnCycleCount: number;
    testCycleCount: number;
    supportThreshold: number;
    topK: number;
    truePositives: number;
    falsePositives: number;
    falseNegatives: number;
    recall: number;
    precision: number;
  };
  sampleRehearsals: Array<{
    issueKey: string;
    summary: string;
    llmCallsUsed: 0;
    mode: 'sample_precomputed';
    likelyObjections: Array<{
      categoryKey: string;
      label: string;
      countText: string;
      fixHint: string;
      evidenceSnippet: string;
      citations: Array<{ issueKey: string; commentId: string }>;
    }>;
  }>;
}

export function generateSampleFixture(issues: SeedIssue[] = buildSeedDataset()): SampleFixture {
  const completed = issues.filter((i) => i.outcome !== 'in_review');
  const returned = issues.filter((i) => i.outcome === 'returned_then_approved');
  const approvedFirst = issues.filter((i) => i.outcome === 'approved_first_try');
  const inReview = issues.filter((i) => i.outcome === 'in_review');

  // Count how many distinct returned issues had each category + gather citations (P1)
  const playbook = PLANTED_CATEGORIES.map((cat) => {
    const matchingIssues = returned.filter((iss) =>
      iss.comments.some((c) => c.plantedCategory === cat.key)
    );
    const citations = matchingIssues.slice(0, 3).map((iss) => {
      const comment = iss.comments.find((c) => c.plantedCategory === cat.key)!;
      return {
        issueKey: iss.sampleKey,
        commentId: comment.id,
        paraphrase: comment.body.replace(/^\[Legal Review Queue\]\s*Returned(\s*\(round \d+\))?:\s*/i, ''),
      };
    });

    return {
      categoryKey: cat.key,
      label: cat.label,
      severity: cat.severity,
      returnedCycleCount: matchingIssues.length,
      totalReturnedCycles: returned.length,
      fixHint: cat.fixHint,
      citations,
    };
  }).sort((a, b) => b.returnedCycleCount - a.returnedCycleCount);

  // Honest 80/20 chronological backtest over the 27 completed issues
  const sortedCompleted = [...completed].sort((a, b) => b.createdDaysAgo - a.createdDaysAgo);
  const splitIdx = Math.floor(sortedCompleted.length * 0.8); // 21 learn, 6 test
  const learnSet = sortedCompleted.slice(0, splitIdx);
  const testSet = sortedCompleted.slice(splitIdx);

  const supportThreshold = 3;
  const learnCounts = new Map<string, number>();
  for (const iss of learnSet) {
    const cats = new Set(iss.comments.map((c) => c.plantedCategory).filter(Boolean) as string[]);
    for (const c of cats) learnCounts.set(c, (learnCounts.get(c) ?? 0) + 1);
  }
  const eligibleCategories = new Set(
    [...learnCounts.entries()].filter(([, count]) => count >= supportThreshold).map(([k]) => k)
  );

  // Simple deterministic keyword detector simulating zero-LLM check for honest sample backtest metrics
  const keywordRules: Record<string, RegExp> = {
    'claim-substantiation': /(fastest|100%|zero-risk|saves \d+|#1|enterprise teams|\dx |benchmark)/i,
    'legal-disclaimer': /(roadmap|calculator|press release|email|bundle|terms)/i,
    'third-party-trademark': /(logo|trademark|slack|teams|cloudco|finbank|retailcorp|partner)/i,
    'privacy-consent': /(email|form|waitlist|roi|newsletter|gdpr)/i,
    'promo-eligibility': /(discount|off|promo|referral|giveaway|bundle|savings)/i,
  };

  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (const iss of testSet) {
    const actual = new Set(iss.comments.map((c) => c.plantedCategory).filter(Boolean) as string[]);
    const text = `${iss.summary} ${iss.description}`;
    const predicted = new Set<string>();
    for (const cat of eligibleCategories) {
      if (keywordRules[cat]?.test(text)) predicted.add(cat);
    }
    for (const p of predicted) {
      if (actual.has(p)) tp++;
      else fp++;
    }
    for (const a of actual) {
      if (!predicted.has(a)) fn++;
    }
  }
  const recall = tp + fn > 0 ? Number((tp / (tp + fn)).toFixed(3)) : 0;
  const precision = tp + fp > 0 ? Number((tp / (tp + fp)).toFixed(3)) : 0;

  const byKey = new Map<string, (typeof playbook)[number]>(
    playbook.map((p) => [p.categoryKey, p])
  );
  const sampleRehearsals = inReview.map((iss) => {
    const text = `${iss.summary} ${iss.description}`;
    const matchedKeys = Object.entries(keywordRules)
      .filter(([k, re]) => eligibleCategories.has(k) && re.test(text))
      .map(([k]) => k);

    return {
      issueKey: iss.sampleKey,
      summary: iss.summary,
      llmCallsUsed: 0 as const,
      mode: 'sample_precomputed' as const,
      likelyObjections: matchedKeys.map((k) => {
        const entry = byKey.get(k)!;
        return {
          categoryKey: entry.categoryKey,
          label: entry.label,
          countText: `Returned in ${entry.returnedCycleCount} of ${entry.totalReturnedCycles} returned requests`,
          fixHint: entry.fixHint,
          evidenceSnippet: iss.description,
          citations: entry.citations.map((c) => ({ issueKey: c.issueKey, commentId: c.commentId })),
        };
      }),
    };
  });

  return {
    schemaVersion: '1.0',
    isSampleData: true,
    label: 'Sample data',
    generatedAt: '2026-12-01T00:00:00.000Z',
    scope: {
      id: 'sample-mkt-legal',
      name: 'Marketing -> Legal Review Queue',
      projectKey: 'MKT',
      reviewQueueName: 'Legal Review Queue',
      submittedStatus: 'In Legal Review',
      returnedStatus: 'Changes Requested',
      approvedStatus: 'Approved',
    },
    summary: {
      totalIssues: issues.length,
      completedCycles: completed.length,
      returnedCycles: returned.length,
      approvedFirstTryCycles: approvedFirst.length,
      inReviewCount: inReview.length,
    },
    playbook,
    backtest: {
      splitMethod: 'time_80_20',
      isApproximate: true,
      approximateReason:
        'Sample fixture uses precomputed submission snapshots without Jira field-level revision diffs.',
      learnCycleCount: learnSet.length,
      testCycleCount: testSet.length,
      supportThreshold,
      topK: 5,
      truePositives: tp,
      falsePositives: fp,
      falseNegatives: fn,
      recall,
      precision,
    },
    sampleRehearsals,
  };
}

function toAdf(text: string) {
  return {
    type: 'doc',
    version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

async function seedLiveJira(issues: SeedIssue[]) {
  const baseUrl = process.env.JIRA_BASE_URL?.replace(/\/$/, '');
  const email = process.env.JIRA_EMAIL;
  const token = process.env.JIRA_API_TOKEN;
  const projectKey = process.env.JIRA_PROJECT_KEY;

  if (!baseUrl || !email || !token || !projectKey) {
    throw new Error(
      'Missing required env vars for --live mode: JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, JIRA_PROJECT_KEY'
    );
  }

  const authHeader = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;
  const headers = {
    Authorization: authHeader,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };

  console.log(`Seeding ${issues.length} issues into ${baseUrl} (project ${projectKey})...`);
  let createdCount = 0;

  for (const iss of issues) {
    const createRes = await fetch(`${baseUrl}/rest/api/3/issue`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        fields: {
          project: { key: projectKey },
          issuetype: { name: 'Task' },
          summary: iss.summary,
          description: toAdf(iss.description),
          labels: ['dry-run-seed', 'legal-review-queue'],
        },
      }),
    });

    if (!createRes.ok) {
      throw new Error(`Failed creating ${iss.sampleKey}: ${createRes.status} ${await createRes.text()}`);
    }
    const created = (await createRes.json()) as { key: string };
    createdCount++;

    // Post comments
    for (const comment of iss.comments) {
      const cRes = await fetch(`${baseUrl}/rest/api/3/issue/${created.key}/comment`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ body: toAdf(comment.body) }),
      });
      if (!cRes.ok) {
        console.warn(`Warning: failed adding comment on ${created.key}: ${cRes.status}`);
      }
    }

    // Best-effort workflow transitions matching status names on the target project
    for (const tr of iss.transitions) {
      const listRes = await fetch(`${baseUrl}/rest/api/3/issue/${created.key}/transitions`, { headers });
      if (!listRes.ok) break;
      const { transitions } = (await listRes.json()) as {
        transitions: Array<{ id: string; to: { name: string } }>;
      };
      const match = transitions.find((t) => t.to.name.toLowerCase() === tr.to.toLowerCase());
      if (match) {
        await fetch(`${baseUrl}/rest/api/3/issue/${created.key}/transitions`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ transition: { id: match.id } }),
        });
      }
    }
  }

  console.log(`Done. Created ${createdCount}/${issues.length} issues in project ${projectKey}.`);
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const issues = buildSeedDataset();
  const fixture = generateSampleFixture(issues);

  if (args.has('--generate-fixture')) {
    const outPath = join(__dirname, 'sample-fixture.json');
    writeFileSync(outPath, JSON.stringify(fixture, null, 2) + '\n', 'utf8');
    console.log(`Wrote ${outPath} (${fixture.summary.totalIssues} issues, ${fixture.playbook.length} playbook categories).`);
    return;
  }

  if (args.has('--live')) {
    await seedLiveJira(issues);
    return;
  }

  // Default: --dry-run
  console.log('=== S10 Dry Run Seeding Summary ===');
  console.log(`Total issues: ${fixture.summary.totalIssues}`);
  console.log(`  Returned then approved: ${fixture.summary.returnedCycles}`);
  console.log(`  Approved first try:     ${fixture.summary.approvedFirstTryCycles}`);
  console.log(`  Currently in review:    ${fixture.summary.inReviewCount}`);
  console.log('\nPlanted Playbook Categories (queue-only, zero personal attribution):');
  for (const cat of fixture.playbook) {
    console.log(`  - ${cat.label}: ${cat.returnedCycleCount}/${cat.totalReturnedCycles} returned cycles (${cat.citations.length} citations)`);
  }
  console.log(
    `\nSample Backtest (80/20 chronological, ${fixture.backtest.learnCycleCount} learn / ${fixture.backtest.testCycleCount} test): recall=${fixture.backtest.recall}, precision=${fixture.backtest.precision} (TP=${fixture.backtest.truePositives}, FP=${fixture.backtest.falsePositives}, FN=${fixture.backtest.falseNegatives})`
  );
  console.log(`Precomputed zero-LLM sample rehearsals: ${fixture.sampleRehearsals.length}`);
}

// Run when invoked directly via tsx/node
const isMain = process.argv[1]?.endsWith('seed-jira.ts');
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

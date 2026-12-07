import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { ChatResponse } from '@forge/llm';
import { describe, expect, it, vi } from 'vitest';
import { createRepositories } from '../../db/repositories';
import { InMemorySqlExecutor } from '../../db/__tests__/in-memory-sql';
import { LlmGateway, type LlmProviderAdapter } from '../llm-gateway';
import { DEFAULT_BUDGET_CAP_USD, DEFAULT_BUDGET_PERIOD_END } from '../validation';

const REPO_ROOT = resolve(__dirname, '../../..');

function collectFiles(dir: string, filter: (fullPath: string) => boolean): string[] {
  const results: string[] = [];
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === 'node_modules' || entry === '.git' || entry === 'spikes') continue;
      results.push(...collectFiles(full, filter));
    } else if (filter(full)) {
      results.push(full);
    }
  }
  return results;
}

const prodSourceFiles = collectFiles(
  join(REPO_ROOT, 'src'),
  (p) => (p.endsWith('.ts') || p.endsWith('.tsx')) && !p.includes('__tests__')
);

const docFiles = [
  join(REPO_ROOT, 'README.md'),
  ...collectFiles(join(REPO_ROOT, 'docs'), (p) => p.endsWith('.md')),
  ...collectFiles(join(REPO_ROOT, 'submission'), (p) => p.endsWith('.md')),
];

describe('Hardening, Security, Privacy & Marketplace Audit (P1–P9)', () => {
  it('enforces minimum Forge scopes (storage:app, read:jira-work) and zero external permissions (P7)', () => {
    const manifestRaw = readFileSync(join(REPO_ROOT, 'manifest.yml'), 'utf8');

    // Extract the permissions block cleanly
    const permMatch = manifestRaw.match(/^permissions:\r?\n([\s\S]*?)(?=^\S|\Z)/m);
    expect(permMatch).not.toBeNull();
    const permBlock = permMatch?.[1] ?? '';

    const scopes = Array.from(permBlock.matchAll(/^\s*-\s*([a-z0-9:_-]+)\s*$/gm)).map((m) => m[1]);
    expect(scopes.sort()).toEqual(['read:jira-work', 'storage:app']);

    // Runs on Atlassian (P7): strictly no permissions.external egress
    expect(permBlock).not.toMatch(/^\s*external:/m);
    expect(manifestRaw).not.toMatch(/write:jira-work/);
    expect(manifestRaw).not.toMatch(/manage:jira/);

    // Verify native nodejs24.x runtime
    expect(manifestRaw).toMatch(/name:\s*nodejs24\.x/);

    // Verify self-event loop guard on triggers
    expect(manifestRaw).toMatch(/ignoreSelf:\s*true/);
  });

  it('guarantees zero external HTTP egress and zero third-party LLM SDKs (Runs on Atlassian P7)', () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ];

    const forbiddenDeps = [
      'openai',
      '@anthropic-ai/sdk',
      '@google/generative-ai',
      '@google/genai',
      'axios',
      'node-fetch',
      'got',
      'undici',
    ];
    for (const dep of forbiddenDeps) {
      expect(allDeps, `Forbidden external dependency found: ${dep}`).not.toContain(dep);
    }

    const forbiddenEgressPatterns = [
      /\bglobalThis\.fetch\s*\(/,
      /(?<![A-Za-z0-9_.])fetch\s*\(/,
      /\baxios\b/,
      /\bhttps?\.request\s*\(/,
      /\bnode:http\b/,
      /\bnode:https\b/,
    ];

    for (const file of prodSourceFiles) {
      const content = readFileSync(file, 'utf8');
      const rel = relative(REPO_ROOT, file);
      for (const pattern of forbiddenEgressPatterns) {
        expect(content, `Unexpected external HTTP call pattern ${pattern} in ${rel}`).not.toMatch(pattern);
      }
    }
  });

  it('routes ALL @forge/llm runtime calls exclusively through src/lib/llm-gateway.ts (P5)', () => {
    const runtimeImportPattern = /(?:import\s*\(\s*['"]@forge\/llm['"]\s*\)|from\s+['"]@forge\/llm['"])/;
    const typeOnlyImportPattern = /^\s*import\s+type\b.*from\s+['"]@forge\/llm['"]/;

    for (const file of prodSourceFiles) {
      const rel = relative(REPO_ROOT, file).replace(/\\/g, '/');
      if (rel === 'src/lib/llm-gateway.ts') continue;

      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        if (runtimeImportPattern.test(line) && !typeOnlyImportPattern.test(line)) {
          throw new Error(`Direct runtime @forge/llm import outside llm-gateway.ts in ${rel}: ${line}`);
        }
      }
    }

    // Confirm llm-gateway.ts DOES contain the lazy @forge/llm import
    const gatewaySource = readFileSync(join(REPO_ROOT, 'src/lib/llm-gateway.ts'), 'utf8');
    expect(gatewaySource).toMatch(/import\('@forge\/llm'\)/);
  });

  it('contains zero hardcoded API keys, tokens, or private keys across source, docs, and manifest', () => {
    const secretPatterns: Array<{ name: string; re: RegExp }> = [
      { name: 'OpenAI/Anthropic key', re: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/ },
      { name: 'GitHub PAT', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
      { name: 'Atlassian API token', re: /\bATATT[A-Za-z0-9_-]{20,}\b/ },
      { name: 'AWS Access Key', re: /\bAKIA[0-9A-Z]{16}\b/ },
      { name: 'Private key PEM', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
    ];

    const filesToScan = [
      ...prodSourceFiles,
      ...docFiles,
      join(REPO_ROOT, 'manifest.yml'),
    ];

    for (const file of filesToScan) {
      const content = readFileSync(file, 'utf8');
      const rel = relative(REPO_ROOT, file);
      for (const { name, re } of secretPatterns) {
        expect(content, `Possible hardcoded secret (${name}) in ${rel}`).not.toMatch(re);
      }
    }
  });

  it('uses strictly parameterized SQL queries in src/db/repositories.ts (no string interpolation in SQL)', () => {
    const repoSource = readFileSync(join(REPO_ROOT, 'src/db/repositories.ts'), 'utf8');

    // Every query passed to this.db.query(...) or this.db.execute(...) should be a string/template without ${...}
    const sqlCallMatches = repoSource.matchAll(/this\.db\.(?:query|execute)(?:<[^>]*>)?\(\s*`([\s\S]*?)`/g);
    let checkedStatements = 0;
    for (const match of sqlCallMatches) {
      checkedStatements += 1;
      const sqlBody = match[1];
      expect(sqlBody, `SQL statement must not interpolate values via \${...}:\n${sqlBody}`).not.toContain('${');
    }
    expect(checkedStatements).toBeGreaterThan(15);
  });

  it('bounds worst-case LLM burst spend strictly <= $15.00 default cap through Feb 3, 2027 (P5)', async () => {
    expect(DEFAULT_BUDGET_CAP_USD).toBe(15);
    expect(DEFAULT_BUDGET_PERIOD_END).toBe('2027-02-03');

    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    // Simulate a realistic high-cost burst where each call costs ~$0.30 (100k input + 100k output on haiku-5-5)
    // until the $15.00 cap trips and refuses all subsequent calls.
    const chatMock = vi.fn(
      async (): Promise<ChatResponse> => ({
        choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"matches":[]}' } }],
        usage: { input_tokens: 100_000, output_tokens: 100_000, total_tokens: 200_000 },
      })
    );
    const provider: LlmProviderAdapter = {
      list: vi.fn(async () => ({
        models: [
          {
            model: 'claude-haiku-5-5',
            status: 'active' as const,
            class: 'haiku' as const,
            pricing: { inputCreditsPerMillionTokens: 5, outputCreditsPerMillionTokens: 5 },
          },
        ],
      })),
      chat: chatMock,
    };
    const gateway = new LlmGateway(repos, provider);

    let completed = 0;
    let blockedByCap = 0;

    for (let i = 0; i < 80; i++) {
      const res = await gateway.call({
        purpose: 'rehearsal',
        scopeId: 'scope_stress',
        messages: [{ role: 'user', content: 'Draft campaign brief text for stress test' }],
        maxCompletionTokens: 100_000, // worst-case pre-flight estimate = ~$0.25/call
        fallback: () => ({ mode: 'deterministic_fallback' }),
      });
      if (res.ok) {
        completed += 1;
      } else if (res.blocked && res.blockReason === 'budget_cap') {
        blockedByCap += 1;
      }
    }

    const totalSpent = await repos.spendLedger.getTotalSpendUsd();
    expect(completed).toBeGreaterThan(0);
    expect(blockedByCap).toBeGreaterThan(0);
    expect(totalSpent).toBeLessThanOrEqual(DEFAULT_BUDGET_CAP_USD);
    // Provider must never be called once budget cap triggers
    expect(chatMock).toHaveBeenCalledTimes(completed);
  });

  it('ships required Privacy, Security, Cost, MCP, Skill, Marketplace & Submission docs without forbidden P3/P8 copy', () => {
    const requiredDocs = [
      'docs/PRIVACY.md',
      'docs/SECURITY.md',
      'docs/COST_AND_LIMITS.md',
      'docs/MARKETPLACE_SUBMISSION.md',
      'docs/MCP_SETUP.md',
      'docs/SKILL.md',
      'submission/DEVPOST.md',
      'submission/DEMO_SCRIPT.md',
      'submission/JUDGE_INSTALL_GUIDE.md',
      'submission/CHECKLIST.md',
    ];

    for (const rel of requiredDocs) {
      const full = join(REPO_ROOT, rel);
      expect(existsSync(full), `Missing required documentation file: ${rel}`).toBe(true);
      const content = readFileSync(full, 'utf8');
      expect(content.length).toBeGreaterThan(400);
      // P8 copy check: no deterministic rejection claims in product docs
      if (rel.startsWith('docs/')) {
        expect(content.toLowerCase()).not.toContain('will be rejected');
      }
      // P3 check: never claims to rank or score individuals
      expect(content.toLowerCase()).not.toContain('reviewer leaderboard');
    }
  });
});

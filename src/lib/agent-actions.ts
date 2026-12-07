/**
 * Reusable Agent & MCP Actions for Dry Run (Rovo Agent "Dry Run Coach" & rovo:mcp).
 *
 * Exposes four core actions:
 *   1. get_playbook      — returns cited recurring objection categories for a review queue/scope
 *   2. rehearse_issue    — checks a Jira issue or draft against the learned playbook
 *   3. explain_objection — deep-dives a single objection category with counts, fix hint, and citations
 *   4. list_top_returns  — lists the top recurring return reasons across a scope or all scopes
 *
 * Principles enforced:
 *   - P1: Every category/objection returned has verified citations (never guesses).
 *   - P2: Display-time citation masking via CitationVisibilityChecker (restricted source + count).
 *   - P3: Honest numbers; sample data clearly labelled "Sample data".
 *   - P4: Aggregate by review queue/scope only, never per person.
 *   - P5: All live LLM calls route strictly through LlmGateway (with BM25 fallback).
 *   - P8: Supportive "likely objections" language; refuses cleanly when no playbook exists.
 */

import type { Repositories } from '../db/repositories';
import type { LoadedIssueContext } from './jira-context';
import type { LlmGateway } from './llm-gateway';
import { getPlaybookForScope } from './playbook';
import {
  rehearseSubmission,
  type CitationVisibilityChecker,
} from './rehearsal';
import type {
  CitationRef,
  RehearsalCitationView,
  RehearsalResult,
  ReviewScope,
  Severity,
} from './types';

export interface AgentActionDeps {
  repos: Repositories;
  gateway: LlmGateway;
  visibilityChecker?: CitationVisibilityChecker;
  loadIssueContext?: (issueKey: string) => Promise<LoadedIssueContext | null>;
}

async function maskCitations(
  citations: CitationRef[],
  visibilityChecker?: CitationVisibilityChecker
): Promise<{ citations: RehearsalCitationView[]; restrictedSourceCount: number }> {
  if (!visibilityChecker) {
    return {
      citations: citations.map((c) => ({
        restricted: false,
        issueKey: c.issueKey,
        commentId: c.commentId,
        paraphrase: c.paraphrase,
      })),
      restrictedSourceCount: 0,
    };
  }

  let restrictedSourceCount = 0;
  const out: RehearsalCitationView[] = [];
  const cache = new Map<string, boolean>();

  for (const c of citations) {
    let visible = cache.get(c.issueKey);
    if (visible === undefined) {
      try {
        visible = await visibilityChecker(c.issueKey);
      } catch {
        visible = false; // Fail closed (P2)
      }
      cache.set(c.issueKey, visible);
    }
    if (visible) {
      out.push({
        restricted: false,
        issueKey: c.issueKey,
        commentId: c.commentId,
        paraphrase: c.paraphrase,
      });
    } else {
      restrictedSourceCount++;
      out.push({
        restricted: true,
        issueKey: null,
        commentId: null,
        paraphrase: null,
      });
    }
  }

  return { citations: out, restrictedSourceCount };
}

async function resolveScopeByQuery(
  repos: Repositories,
  query?: { scopeId?: string; reviewQueue?: string; projectKey?: string }
): Promise<ReviewScope | null> {
  const scopes = await repos.scopes.list();
  if (scopes.length === 0) return null;

  if (query?.scopeId) {
    const exact = scopes.find((s) => s.id === query.scopeId!.trim());
    if (exact) return exact;
  }

  if (query?.projectKey) {
    const pk = query.projectKey.trim().toUpperCase();
    const byProject = scopes.find((s) => s.projectKey.toUpperCase() === pk);
    if (byProject) return byProject;
  }

  if (query?.reviewQueue) {
    const q = query.reviewQueue.trim().toLowerCase();
    if (q) {
      const matched = scopes.find(
        (s) =>
          s.reviewQueueName.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.projectKey.toLowerCase() === q
      );
      return matched ?? null;
    }
  }

  // Only default to single scope when no conflicting queue query was passed
  return !query?.reviewQueue && !query?.projectKey && !query?.scopeId ? scopes[0] : null;
}

// --- Action 1: get_playbook ---

export interface GetPlaybookInput {
  reviewQueue?: string;
  projectKey?: string;
  scopeId?: string;
}

export interface PlaybookActionCategory {
  slug: string;
  label: string;
  severity: Severity;
  returnedCycleCount: number;
  totalReturnedCycles: number;
  countText: string;
  meetsSupportThreshold: boolean;
  fixHint: string;
  citations: RehearsalCitationView[];
  restrictedSourceCount: number;
}

export interface GetPlaybookActionOutput {
  ok: true;
  found: boolean;
  isSampleData?: boolean;
  label?: string;
  scopeId?: string;
  scopeName?: string;
  reviewQueue?: string;
  totalReturnedCycles?: number;
  supportThreshold?: number;
  categories?: PlaybookActionCategory[];
  refusalMessage?: string;
}

export async function actionGetPlaybook(
  deps: AgentActionDeps,
  input: GetPlaybookInput
): Promise<GetPlaybookActionOutput> {
  const scope = await resolveScopeByQuery(deps.repos, input);
  if (!scope) {
    return {
      ok: true,
      found: false,
      refusalMessage:
        'No playbook exists for that review queue yet. Configure a review scope in Dry Run Admin or load Sample data before asking for likely objections.',
    };
  }

  const playbook = await getPlaybookForScope(deps.repos, scope.id);
  if (!playbook || playbook.isEmpty) {
    return {
      ok: true,
      found: false,
      scopeId: scope.id,
      scopeName: scope.name,
      reviewQueue: scope.reviewQueueName,
      refusalMessage: `No recurring objections have been learned for "${scope.reviewQueueName}" yet. Run a history backfill or load Sample data first.`,
    };
  }

  const checker = scope.isSample ? undefined : deps.visibilityChecker;
  const categories: PlaybookActionCategory[] = [];
  for (const cat of playbook.categories) {
    if (cat.exampleCitations.length === 0) continue; // P1
    const masked = await maskCitations(cat.exampleCitations, checker);
    const denom = Math.max(playbook.totalReturnedCycles, cat.returnedCycleCount);
    categories.push({
      slug: cat.slug,
      label: cat.label,
      severity: cat.severity,
      returnedCycleCount: cat.returnedCycleCount,
      totalReturnedCycles: denom,
      countText: `Returned in ${cat.returnedCycleCount} of ${denom} similar requests`,
      meetsSupportThreshold: cat.meetsSupportThreshold,
      fixHint: cat.fixHint,
      citations: masked.citations,
      restrictedSourceCount: masked.restrictedSourceCount,
    });
  }

  return {
    ok: true,
    found: true,
    isSampleData: playbook.isSampleData,
    label: playbook.isSampleData ? 'Sample data' : 'Live history',
    scopeId: scope.id,
    scopeName: scope.name,
    reviewQueue: scope.reviewQueueName,
    totalReturnedCycles: playbook.totalReturnedCycles,
    supportThreshold: playbook.supportThreshold,
    categories,
  };
}

// --- Action 2: rehearse_issue ---

export interface RehearseIssueActionInput {
  issueKey?: string;
  reviewQueue?: string;
  scopeId?: string;
  draftSummary?: string;
  draftDescription?: string;
  linkedConfluenceText?: string;
}

export interface RehearseIssueActionOutput {
  ok: true;
  found: boolean;
  refusalMessage?: string;
  result?: RehearsalResult;
}

export async function actionRehearseIssue(
  deps: AgentActionDeps,
  input: RehearseIssueActionInput
): Promise<RehearseIssueActionOutput> {
  let summary = input.draftSummary?.trim() ?? '';
  let description = input.draftDescription?.trim() ?? '';
  let linkedConfluenceText: string | null = input.linkedConfluenceText?.trim() || null;
  let detectedProjectKey: string | undefined;

  if (input.issueKey && (!summary || !description) && deps.loadIssueContext) {
    const loaded = await deps.loadIssueContext(input.issueKey.trim());
    if (loaded) {
      summary = summary || loaded.summary;
      description = description || loaded.description;
      linkedConfluenceText = linkedConfluenceText || loaded.linkedConfluenceText;
      detectedProjectKey = loaded.projectKey;
    }
  }

  const scope = await resolveScopeByQuery(deps.repos, {
    scopeId: input.scopeId,
    reviewQueue: input.reviewQueue,
    projectKey: detectedProjectKey,
  });

  if (!scope) {
    return {
      ok: true,
      found: false,
      refusalMessage:
        'No matching review scope or playbook exists to rehearse this request. Configure a review scope in Dry Run Admin or load Sample data first.',
    };
  }

  if (!summary && !description) {
    return {
      ok: true,
      found: false,
      refusalMessage:
        'Provide a readable Jira issueKey or draftSummary/draftDescription so Dry Run can check your submission.',
    };
  }

  const result = await rehearseSubmission(
    deps.repos,
    deps.gateway,
    {
      scopeId: scope.id,
      issueKey: input.issueKey?.trim() || 'DRAFT-1',
      summary: summary || 'Untitled draft submission',
      description,
      linkedConfluenceText,
    },
    {
      visibilityChecker: scope.isSample ? undefined : deps.visibilityChecker,
    }
  );

  if (result.status === 'no_playbook') {
    return {
      ok: true,
      found: false,
      refusalMessage: `Not enough recurring review history exists for "${scope.reviewQueueName}" yet (requires at least ${result.supportThreshold} returned cycles per category).`,
      result,
    };
  }

  return {
    ok: true,
    found: true,
    result,
  };
}

// --- Action 3: explain_objection ---

export interface ExplainObjectionInput {
  categoryQuery: string;
  reviewQueue?: string;
  scopeId?: string;
}

export interface ExplainObjectionOutput {
  ok: true;
  found: boolean;
  isSampleData?: boolean;
  reviewQueue?: string;
  objection?: PlaybookActionCategory;
  refusalMessage?: string;
}

export async function actionExplainObjection(
  deps: AgentActionDeps,
  input: ExplainObjectionInput
): Promise<ExplainObjectionOutput> {
  const query = (input.categoryQuery ?? '').trim().toLowerCase();
  if (!query) {
    return {
      ok: true,
      found: false,
      refusalMessage: 'Please specify an objection category name or keyword to explain.',
    };
  }

  const playbookOut = await actionGetPlaybook(deps, {
    scopeId: input.scopeId,
    reviewQueue: input.reviewQueue,
  });

  if (!playbookOut.found || !playbookOut.categories) {
    return {
      ok: true,
      found: false,
      refusalMessage: playbookOut.refusalMessage,
    };
  }

  const queryTerms = query.split(/\s+/).filter((t) => t.length >= 2);
  const matched =
    playbookOut.categories.find(
      (c) => c.slug.toLowerCase() === query || c.label.toLowerCase().includes(query)
    ) ??
    playbookOut.categories.find((c) => {
      const hay = `${c.slug} ${c.label} ${c.fixHint}`.toLowerCase();
      return queryTerms.length > 0 && queryTerms.every((t) => hay.includes(t));
    });

  if (!matched) {
    return {
      ok: true,
      found: false,
      isSampleData: playbookOut.isSampleData,
      reviewQueue: playbookOut.reviewQueue,
      refusalMessage: `No learned objection category matched "${input.categoryQuery}" in ${playbookOut.reviewQueue}.`,
    };
  }

  return {
    ok: true,
    found: true,
    isSampleData: playbookOut.isSampleData,
    reviewQueue: playbookOut.reviewQueue,
    objection: matched,
  };
}

// --- Action 4: list_top_returns ---

export interface ListTopReturnsInput {
  reviewQueue?: string;
  scopeId?: string;
  limit?: number;
}

export interface ListTopReturnsOutput {
  ok: true;
  found: boolean;
  isSampleData: boolean;
  items: Array<
    PlaybookActionCategory & {
      scopeId: string;
      reviewQueue: string;
      isSampleData: boolean;
    }
  >;
  refusalMessage?: string;
}

export async function actionListTopReturns(
  deps: AgentActionDeps,
  input: ListTopReturnsInput = {}
): Promise<ListTopReturnsOutput> {
  const limit = Math.max(1, Math.min(20, Number(input.limit ?? 5) || 5));

  const targetScopes: ReviewScope[] = [];
  if (input.scopeId || input.reviewQueue) {
    const sc = await resolveScopeByQuery(deps.repos, input);
    if (sc) targetScopes.push(sc);
  } else {
    targetScopes.push(...(await deps.repos.scopes.list()));
  }

  if (targetScopes.length === 0) {
    return {
      ok: true,
      found: false,
      isSampleData: false,
      items: [],
      refusalMessage:
        'No review scopes or playbooks exist yet. Configure a scope in Dry Run Admin or load Sample data.',
    };
  }

  const allItems: ListTopReturnsOutput['items'] = [];
  for (const sc of targetScopes) {
    const pb = await actionGetPlaybook(deps, { scopeId: sc.id });
    if (!pb.found || !pb.categories) continue;
    for (const cat of pb.categories) {
      allItems.push({
        ...cat,
        scopeId: sc.id,
        reviewQueue: sc.reviewQueueName,
        isSampleData: Boolean(pb.isSampleData),
      });
    }
  }

  allItems.sort((a, b) => b.returnedCycleCount - a.returnedCycleCount);
  const top = allItems.slice(0, limit);

  if (top.length === 0) {
    return {
      ok: true,
      found: false,
      isSampleData: targetScopes.some((s) => s.isSample),
      items: [],
      refusalMessage: 'No recurring return objections have been extracted yet.',
    };
  }

  return {
    ok: true,
    found: true,
    isSampleData: top.every((i) => i.isSampleData),
    items: top,
  };
}

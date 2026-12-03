/**
 * Jira REST API v3 ingestion client with:
 *  - POST /rest/api/3/search/jql cursor pagination (nextPageToken)
 *  - Automatic sub-pagination when comments.total > 20 or changelog.total > 20 (DEC-003)
 *  - HTTP 429 / 5xx retry with Retry-After backoff
 *  - Hard request timeout so Forge functions never hang
 */

import type {
  JiraChangelogHistory,
  JiraCommentInput,
  JiraIssueHistoryInput,
} from './cycles';

export const SEARCH_JQL_SUBENTITY_CAP = 20;

export interface JiraSearchPageRequest {
  jql: string;
  maxResults: number;
  nextPageToken?: string | null;
}

export interface JiraSearchPageResponse {
  issues: JiraIssueHistoryInput[];
  nextPageToken: string | null;
  isLast: boolean;
  subPaginationCalls: number;
  rateLimitRetries: number;
}

export interface JiraIngestionClient {
  searchIssuesPage(req: JiraSearchPageRequest): Promise<JiraSearchPageResponse>;
  getIssueHistory(issueKey: string): Promise<JiraIssueHistoryInput | null>;
}

export function computeRetryDelayMs(retryAfterHeader: string | null, attempt: number): number {
  if (retryAfterHeader) {
    const seconds = Number(retryAfterHeader);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, 30_000);
    }
  }
  return Math.min(1000 * Math.pow(2, attempt), 30_000);
}

export function needsSubPagination(returnedCount: number, totalCount?: number): boolean {
  const total = totalCount ?? returnedCount;
  return total > returnedCount || total > SEARCH_JQL_SUBENTITY_CAP;
}

interface RawJiraComment {
  id: string;
  created: string;
  body: unknown;
  visibility?: unknown;
  author?: { accountId?: string };
}

interface RawJiraIssue {
  key: string;
  fields: {
    created: string;
    status?: { name?: string };
    reporter?: { accountId?: string };
    comment?: {
      total?: number;
      comments?: RawJiraComment[];
    };
  };
  changelog?: {
    total?: number;
    histories?: JiraChangelogHistory[];
  };
}

function mapRawComments(raw: RawJiraComment[] = []): JiraCommentInput[] {
  return raw.map((c) => ({
    id: String(c.id),
    created: c.created,
    body: c.body,
    visibility: c.visibility ?? null,
    authorAccountId: c.author?.accountId ?? null,
  }));
}

interface HttpResponseLike {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}

async function fetchWithRetryAndTimeout(
  fetcher: () => Promise<HttpResponseLike>,
  timeoutMs = 20_000,
  maxAttempts = 3
): Promise<{ response: HttpResponseLike; retries: number }> {
  let retries = 0;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const response = await Promise.race([
        fetcher(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Jira API timed out after ${timeoutMs}ms`)), timeoutMs);
        }),
      ]);

      if (response.status !== 429 && response.status < 500) {
        return { response, retries };
      }

      retries++;
      if (attempt < maxAttempts - 1) {
        const delayMs = computeRetryDelayMs(response.headers.get('retry-after'), attempt);
        await new Promise((r) => setTimeout(r, delayMs));
      } else {
        return { response, retries };
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  throw new Error('Unexpected Jira retry termination');
}

async function fetchAllComments(
  requestJira: (path: string) => Promise<HttpResponseLike>,
  issueKey: string
): Promise<{ comments: JiraCommentInput[]; calls: number; retries: number }> {
  const all: JiraCommentInput[] = [];
  let startAt = 0;
  let calls = 0;
  let retries = 0;

  while (true) {
    calls++;
    const res = await fetchWithRetryAndTimeout(() =>
      requestJira(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/comment?startAt=${startAt}&maxResults=100`)
    );
    retries += res.retries;
    if (!res.response.ok) break;
    const data = (await res.response.json()) as {
      comments?: RawJiraComment[];
      total?: number;
      maxResults?: number;
    };
    const batch = mapRawComments(data.comments ?? []);
    all.push(...batch);
    startAt += batch.length;
    if (batch.length === 0 || startAt >= (data.total ?? startAt)) break;
  }

  return { comments: all, calls, retries };
}

async function fetchAllChangelog(
  requestJira: (path: string) => Promise<HttpResponseLike>,
  issueKey: string
): Promise<{ histories: JiraChangelogHistory[]; calls: number; retries: number }> {
  const all: JiraChangelogHistory[] = [];
  let startAt = 0;
  let calls = 0;
  let retries = 0;

  while (true) {
    calls++;
    const res = await fetchWithRetryAndTimeout(() =>
      requestJira(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/changelog?startAt=${startAt}&maxResults=100`)
    );
    retries += res.retries;
    if (!res.response.ok) break;
    const data = (await res.response.json()) as {
      values?: JiraChangelogHistory[];
      total?: number;
      isLast?: boolean;
    };
    const batch = data.values ?? [];
    all.push(...batch);
    startAt += batch.length;
    if (data.isLast || batch.length === 0 || startAt >= (data.total ?? startAt)) break;
  }

  return { histories: all, calls, retries };
}

export const forgeJiraClient: JiraIngestionClient = {
  async searchIssuesPage(req: JiraSearchPageRequest): Promise<JiraSearchPageResponse> {
    const forgeApi = await import('@forge/api');
    const api = forgeApi.default;
    const { assumeTrustedRoute } = forgeApi;

    const getPath = (path: string) =>
      api.asApp().requestJira(assumeTrustedRoute(path), {
        headers: { Accept: 'application/json' },
      }) as unknown as Promise<HttpResponseLike>;

    const { response, retries } = await fetchWithRetryAndTimeout(() =>
      api.asApp().requestJira(assumeTrustedRoute('/rest/api/3/search/jql'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          jql: req.jql,
          maxResults: req.maxResults,
          ...(req.nextPageToken ? { nextPageToken: req.nextPageToken } : {}),
          fields: ['created', 'status', 'reporter', 'comment'],
          expand: 'changelog',
        }),
      }) as unknown as Promise<HttpResponseLike>
    );

    if (!response.ok) {
      throw new Error(`Jira search/jql failed with HTTP ${response.status}`);
    }

    const page = (await response.json()) as {
      issues?: RawJiraIssue[];
      nextPageToken?: string;
      isLast?: boolean;
    };

    let subPaginationCalls = 0;
    let rateLimitRetries = retries;
    const issues: JiraIssueHistoryInput[] = [];

    for (const raw of page.issues ?? []) {
      let comments = mapRawComments(raw.fields.comment?.comments ?? []);
      if (needsSubPagination(comments.length, raw.fields.comment?.total)) {
        const extra = await fetchAllComments(getPath, raw.key);
        comments = extra.comments;
        subPaginationCalls += extra.calls;
        rateLimitRetries += extra.retries;
      }

      let histories = raw.changelog?.histories ?? [];
      if (needsSubPagination(histories.length, raw.changelog?.total)) {
        const extra = await fetchAllChangelog(getPath, raw.key);
        histories = extra.histories;
        subPaginationCalls += extra.calls;
        rateLimitRetries += extra.retries;
      }

      issues.push({
        key: raw.key,
        createdAt: raw.fields.created,
        currentStatus: raw.fields.status?.name ?? '',
        reporterAccountId: raw.fields.reporter?.accountId ?? null,
        changelog: histories,
        comments,
      });
    }

    return {
      issues,
      nextPageToken: page.nextPageToken ?? null,
      isLast: Boolean(page.isLast) || !page.nextPageToken,
      subPaginationCalls,
      rateLimitRetries,
    };
  },

  async getIssueHistory(issueKey: string): Promise<JiraIssueHistoryInput | null> {
    const forgeApi = await import('@forge/api');
    const api = forgeApi.default;
    const { assumeTrustedRoute } = forgeApi;

    const getPath = (path: string) =>
      api.asApp().requestJira(assumeTrustedRoute(path), {
        headers: { Accept: 'application/json' },
      }) as unknown as Promise<HttpResponseLike>;

    const { response } = await fetchWithRetryAndTimeout(() =>
      getPath(
        `/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=created,status,reporter,comment&expand=changelog`
      )
    );

    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`Jira issue fetch failed with HTTP ${response.status}`);
    }

    const raw = (await response.json()) as RawJiraIssue;
    let comments = mapRawComments(raw.fields.comment?.comments ?? []);
    if (needsSubPagination(comments.length, raw.fields.comment?.total)) {
      const extra = await fetchAllComments(getPath, raw.key);
      comments = extra.comments;
    }

    let histories = raw.changelog?.histories ?? [];
    if (needsSubPagination(histories.length, raw.changelog?.total)) {
      const extra = await fetchAllChangelog(getPath, raw.key);
      histories = extra.histories;
    }

    return {
      key: raw.key,
      createdAt: raw.fields.created,
      currentStatus: raw.fields.status?.name ?? '',
      reporterAccountId: raw.fields.reporter?.accountId ?? null,
      changelog: histories,
      comments,
    };
  },
};

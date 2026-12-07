/**
 * Permission-aware Jira issue & linked-page context loader (Principles P2 & P6).
 *
 * Reads the currently viewed issue asUser() so Dry Run never exposes content
 * outside the viewing user's permissions. Linked Confluence remote-link summaries
 * degrade gracefully if unavailable or unlinked.
 */

import { extractPlainTextFromAdf } from './cycles';

export interface LoadedIssueContext {
  issueKey: string;
  projectKey: string;
  issueType: string;
  statusName: string;
  summary: string;
  description: string;
  linkedConfluenceText: string | null;
}

export async function loadIssueContextAsUser(issueKey: string): Promise<LoadedIssueContext | null> {
  const forgeApi = await import('@forge/api');
  const api = forgeApi.default;
  const { assumeTrustedRoute } = forgeApi;

  const res = await api
    .asUser()
    .requestJira(
      assumeTrustedRoute(
        `/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=summary,description,status,project,issuetype`
      ),
      { headers: { Accept: 'application/json' } }
    );

  if (!res.ok) return null;

  const data = (await res.json()) as {
    key: string;
    fields?: {
      summary?: string;
      description?: unknown;
      status?: { name?: string };
      project?: { key?: string };
      issuetype?: { name?: string };
    };
  };

  // Optional graceful read of Jira remote issue links pointing to Confluence (P6)
  let linkedConfluenceText: string | null = null;
  try {
    const linkRes = await api
      .asUser()
      .requestJira(
        assumeTrustedRoute(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/remotelink`),
        { headers: { Accept: 'application/json' } }
      );
    if (linkRes.ok) {
      const links = (await linkRes.json()) as Array<{
        application?: { type?: string };
        object?: { title?: string; summary?: string };
      }>;
      const confluenceSummaries = links
        .filter((l) => /confluence/i.test(l.application?.type ?? ''))
        .map((l) => [l.object?.title, l.object?.summary].filter(Boolean).join(': '))
        .filter(Boolean);
      if (confluenceSummaries.length > 0) {
        linkedConfluenceText = confluenceSummaries.join('\n');
      }
    }
  } catch {
    // Graceful degradation: remote links are optional
    linkedConfluenceText = null;
  }

  return {
    issueKey: data.key,
    projectKey: data.fields?.project?.key ?? '',
    issueType: data.fields?.issuetype?.name ?? '',
    statusName: data.fields?.status?.name ?? '',
    summary: data.fields?.summary ?? '',
    description: extractPlainTextFromAdf(data.fields?.description),
    linkedConfluenceText,
  };
}

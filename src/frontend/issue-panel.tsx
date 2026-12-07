import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  ButtonGroup,
  EmptyState,
  Heading,
  Inline,
  Label,
  List,
  ListItem,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { RehearsalResult, ReviewScope } from '../lib/types';
import {
  DEMO_UNFIXED_DRAFT,
  deriveIssuePanelState,
  formatCitationLine,
  formatRestrictedSourceSummary,
  formatRiskHeadline,
  severityLozengeAppearance,
  UI_COPY,
} from '../lib/ui-state';

interface PanelBootstrapResponse {
  ok: boolean;
  error?: string;
  issueKey?: string;
  issueSummary?: string;
  scopes?: ReviewScope[];
  defaultScopeId?: string | null;
  isCapped?: boolean;
  killSwitch?: boolean;
}

interface RehearseResponse {
  ok: boolean;
  error?: string;
  result?: RehearsalResult;
}

const cardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  padding: 'space.200',
  borderRadius: 'radius.medium',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
});

const snippetBoxStyle = xcss({
  backgroundColor: 'color.background.neutral',
  padding: 'space.100',
  borderRadius: 'radius.small',
});

const IssuePanelApp = () => {
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [issueKey, setIssueKey] = useState<string>('');
  const [scopes, setScopes] = useState<ReviewScope[]>([]);
  const [selectedScopeId, setSelectedScopeId] = useState<string>('');
  const [isCapped, setIsCapped] = useState(false);
  const [rehearsal, setRehearsal] = useState<RehearsalResult | null>(null);

  const runRehearsal = useCallback(
    async (scopeId: string, useDemoDraft = false) => {
      if (!scopeId) return;
      setChecking(true);
      setError(null);
      try {
        const res = (await invoke('panelRehearseCurrentIssue', {
          scopeId,
          ...(useDemoDraft ? { overrideDraft: DEMO_UNFIXED_DRAFT } : {}),
        })) as RehearseResponse;
        if (!res.ok || !res.result) {
          setError(res.error ?? UI_COPY.errorGeneric.description);
          return;
        }
        setRehearsal(res.result);
      } catch (err) {
        setError(err instanceof Error ? err.message : UI_COPY.errorGeneric.description);
      } finally {
        setChecking(false);
      }
    },
    []
  );

  const loadPanel = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = (await invoke('getIssuePanelBootstrap')) as PanelBootstrapResponse;
      if (!res.ok) {
        setError(res.error ?? UI_COPY.errorGeneric.description);
        return;
      }
      const fetchedScopes = res.scopes ?? [];
      setIssueKey(res.issueKey ?? '');
      setScopes(fetchedScopes);
      setIsCapped(Boolean(res.isCapped || res.killSwitch));

      const chosenScope = res.defaultScopeId ?? fetchedScopes[0]?.id ?? '';
      setSelectedScopeId(chosenScope);

      if (chosenScope) {
        await runRehearsal(chosenScope);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : UI_COPY.errorGeneric.description);
    } finally {
      setLoading(false);
    }
  }, [runRehearsal]);

  useEffect(() => {
    void loadPanel();
  }, [loadPanel]);

  const handleLoadSampleData = async () => {
    setSampleLoading(true);
    setError(null);
    try {
      const res = (await invoke('panelLoadSampleData')) as {
        ok: boolean;
        error?: string;
        scopeId?: string;
      };
      if (!res.ok) {
        setError(res.error ?? 'Could not load sample data.');
        return;
      }
      await loadPanel();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load sample data.');
    } finally {
      setSampleLoading(false);
    }
  };

  const viewState = deriveIssuePanelState({
    loading,
    error,
    scopeCount: scopes.length,
    rehearsal,
  });

  if (viewState === 'loading') {
    return (
      <Stack space="space.150" alignInline="center">
        <Spinner size="medium" label={UI_COPY.loadingPanel} />
        <Text>{UI_COPY.loadingPanel}</Text>
      </Stack>
    );
  }

  if (viewState === 'error') {
    return (
      <Stack space="space.150">
        <SectionMessage appearance="error" title={UI_COPY.errorGeneric.title}>
          <Text>{error ?? UI_COPY.errorGeneric.description}</Text>
        </SectionMessage>
        <Button appearance="primary" onClick={() => void loadPanel()}>
          Retry Check
        </Button>
      </Stack>
    );
  }

  if (viewState === 'first_run') {
    return (
      <EmptyState
        header={UI_COPY.firstRun.title}
        description={UI_COPY.firstRun.description}
        primaryAction={
          <Button
            appearance="primary"
            isDisabled={sampleLoading}
            onClick={() => void handleLoadSampleData()}
          >
            {sampleLoading ? 'Loading sample data…' : UI_COPY.firstRun.ctaSample}
          </Button>
        }
      />
    );
  }

  const selectedScope = scopes.find((s) => s.id === selectedScopeId) ?? scopes[0];
  const riskHeadline = rehearsal && rehearsal.status === 'ok' ? formatRiskHeadline(rehearsal) : null;

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        <Inline space="space.100" alignBlock="center">
          <Heading as="h3">Dry Run Pre-Submit Check</Heading>
          {rehearsal?.isSampleData && <Lozenge appearance="new">{UI_COPY.sampleDataBadge}</Lozenge>}
          {rehearsal?.cacheHit && <Lozenge appearance="default">Cached</Lozenge>}
          {rehearsal?.mode === 'deterministic_fallback' && (
            <Lozenge appearance="moved">Deterministic fallback</Lozenge>
          )}
        </Inline>
        <ButtonGroup label="Rehearsal actions">
          <Button
            appearance="primary"
            isDisabled={checking || !selectedScopeId}
            onClick={() => void runRehearsal(selectedScopeId)}
          >
            {checking ? 'Checking…' : 'Re-check Draft'}
          </Button>
          {selectedScope?.isSample && (
            <Button
              appearance="subtle"
              isDisabled={checking}
              onClick={() => void runRehearsal(selectedScopeId, true)}
            >
              Try Sample Brief
            </Button>
          )}
        </ButtonGroup>
      </Inline>

      {scopes.length > 1 && (
        <Box>
          <Label labelFor="panel-scope-select">Review Queue Scope</Label>
          <Select
            inputId="panel-scope-select"
            options={scopes.map((s) => ({
              label: s.isSample ? `${s.name} (Sample data)` : s.name,
              value: s.id,
            }))}
            value={
              selectedScope
                ? {
                    label: selectedScope.isSample
                      ? `${selectedScope.name} (Sample data)`
                      : selectedScope.name,
                    value: selectedScope.id,
                  }
                : undefined
            }
            onChange={(opt) => {
              if (opt && typeof opt === 'object' && 'value' in opt) {
                const nextId = String(opt.value);
                setSelectedScopeId(nextId);
                void runRehearsal(nextId);
              }
            }}
          />
        </Box>
      )}

      {(isCapped || rehearsal?.fallbackNotice) && (
        <SectionMessage
          appearance={isCapped ? 'warning' : 'information'}
          title={isCapped ? UI_COPY.cappedWarning.title : 'Check mode note'}
        >
          <Text>{rehearsal?.fallbackNotice ?? UI_COPY.cappedWarning.description}</Text>
        </SectionMessage>
      )}

      {checking && (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" label={UI_COPY.loadingRehearsal} />
          <Text>{UI_COPY.loadingRehearsal}</Text>
        </Inline>
      )}

      {!checking && viewState === 'no_playbook' && (
        <EmptyState
          header={UI_COPY.noPlaybook.title}
          description={UI_COPY.noPlaybook.description}
          primaryAction={
            <Button
              appearance="default"
              isDisabled={sampleLoading}
              onClick={() => void handleLoadSampleData()}
            >
              {sampleLoading ? 'Loading sample data…' : UI_COPY.firstRun.ctaSample}
            </Button>
          }
        />
      )}

      {!checking && riskHeadline && (
        <SectionMessage appearance={riskHeadline.appearance} title={riskHeadline.title}>
          <Text>{riskHeadline.summary}</Text>
        </SectionMessage>
      )}

      {!checking &&
        rehearsal?.status === 'ok' &&
        rehearsal.likelyObjections.map((item) => {
          const restrictedSummary = formatRestrictedSourceSummary(item.restrictedSourceCount);
          return (
            <Box key={item.categorySlug} xcss={cardStyle}>
              <Stack space="space.150">
                <Inline spread="space-between" alignBlock="center">
                  <Inline space="space.100" alignBlock="center">
                    <Heading as="h4">{item.label}</Heading>
                    <Lozenge appearance={severityLozengeAppearance(item.severity)}>
                      {item.severity}
                    </Lozenge>
                  </Inline>
                  <Badge appearance="important">{item.returnedCycleCount}</Badge>
                </Inline>

                <Text>{item.countText}</Text>

                <Text>
                  Suggested fix: {item.fixHint}
                </Text>

                {item.quotedSnippet && (
                  <Box xcss={snippetBoxStyle}>
                    <Text>Draft excerpt ({issueKey || rehearsal.issueKey}): “{item.quotedSnippet}”</Text>
                  </Box>
                )}

                <Stack space="space.050">
                  <Inline space="space.100" alignBlock="center">
                    <Text>Cited past reviews:</Text>
                    {restrictedSummary && (
                      <Lozenge appearance="default">{restrictedSummary}</Lozenge>
                    )}
                  </Inline>
                  <List type="unordered">
                    {item.citations.map((cit, idx) => (
                      <ListItem key={`${item.categorySlug}-${cit.commentId ?? 'restricted'}-${idx}`}>
                        {cit.restricted ? (
                          <Inline space="space.100" alignBlock="center">
                            <Lozenge appearance="default">{UI_COPY.restrictedSourceLabel}</Lozenge>
                            <Text>{formatCitationLine(cit)}</Text>
                          </Inline>
                        ) : (
                          formatCitationLine(cit)
                        )}
                      </ListItem>
                    ))}
                  </List>
                </Stack>
              </Stack>
            </Box>
          );
        })}
    </Stack>
  );
};

ForgeReconciler.render(<IssuePanelApp />);

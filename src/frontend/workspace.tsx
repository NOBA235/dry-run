import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { BacktestRun, PlaybookReadResult, ReviewScope } from '../lib/types';
import { UI_COPY } from '../lib/ui-state';
import { BacktestView } from './components/backtest-view';
import { OnboardingWizard } from './components/onboarding-wizard';
import { PlaybooksView } from './components/playbooks-view';

interface WorkspaceBootstrapResponse {
  ok: boolean;
  error?: string;
  scopes?: ReviewScope[];
  selectedScopeId?: string | null;
  playbook?: PlaybookReadResult | null;
  backtest?: BacktestRun | null;
  isCapped?: boolean;
}

const WorkspaceApp = () => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scopes, setScopes] = useState<ReviewScope[]>([]);
  const [selectedScopeId, setSelectedScopeId] = useState<string>('');
  const [playbook, setPlaybook] = useState<PlaybookReadResult | null>(null);
  const [backtest, setBacktest] = useState<BacktestRun | null>(null);
  const [isCapped, setIsCapped] = useState(false);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [selectedTab, setSelectedTab] = useState<number>(0);

  const loadWorkspace = useCallback(async (requestedScopeId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = (await invoke('getWorkspaceData', {
        ...(requestedScopeId ? { scopeId: requestedScopeId } : {}),
      })) as WorkspaceBootstrapResponse;
      if (!res.ok) {
        setError(res.error ?? 'Could not load Dry Run workspace.');
        return;
      }
      const nextScopes = res.scopes ?? [];
      setScopes(nextScopes);
      setSelectedScopeId(res.selectedScopeId ?? nextScopes[0]?.id ?? '');
      setPlaybook(res.playbook ?? null);
      setBacktest(res.backtest ?? null);
      setIsCapped(Boolean(res.isCapped));

      // Fresh empty site: open directly on the 3-step onboarding wizard
      if (nextScopes.length === 0) {
        setSelectedTab(2);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unexpected error loading Dry Run.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleLoadSampleData = async () => {
    setSampleLoading(true);
    setError(null);
    try {
      const res = (await invoke('workspaceLoadSampleData')) as {
        ok: boolean;
        error?: string;
        scopeId?: string;
      };
      if (!res.ok) {
        setError(res.error ?? 'Could not load sample data.');
        return;
      }
      await loadWorkspace(res.scopeId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load sample data.');
    } finally {
      setSampleLoading(false);
    }
  };

  if (loading) {
    return (
      <Stack space="space.200" alignInline="center">
        <Spinner size="large" label="Loading Dry Run Playbooks and Backtest" />
        <Text>Loading review playbooks and backtest metrics…</Text>
      </Stack>
    );
  }

  if (error) {
    return (
      <Stack space="space.200">
        <SectionMessage appearance="error" title="Could not load Dry Run">
          <Text>{error}</Text>
        </SectionMessage>
        <Button appearance="primary" onClick={() => void loadWorkspace(selectedScopeId)}>
          Retry
        </Button>
      </Stack>
    );
  }

  const activeScope = scopes.find((s) => s.id === selectedScopeId) ?? scopes[0];

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center">
        <Stack space="space.050">
          <Inline space="space.100" alignBlock="center">
            <Heading as="h1">Dry Run</Heading>
            {activeScope?.isSample && (
              <Lozenge appearance="new">{UI_COPY.sampleDataBadge}</Lozenge>
            )}
          </Inline>
          <Text>
            Rehearse any review before you submit it — backed by real citations from your team’s
            own review history.
          </Text>
        </Stack>

        {scopes.length > 0 && (
          <Box>
            <Label labelFor="workspace-scope-select">Active Review Scope</Label>
            <Select
              inputId="workspace-scope-select"
              options={scopes.map((s) => ({
                label: s.isSample ? `${s.name} (Sample data)` : s.name,
                value: s.id,
              }))}
              value={
                activeScope
                  ? {
                      label: activeScope.isSample
                        ? `${activeScope.name} (Sample data)`
                        : activeScope.name,
                      value: activeScope.id,
                    }
                  : undefined
              }
              onChange={(opt) => {
                if (opt && typeof opt === 'object' && 'value' in opt) {
                  const nextId = String(opt.value);
                  setSelectedScopeId(nextId);
                  void loadWorkspace(nextId);
                }
              }}
            />
          </Box>
        )}
      </Inline>

      {isCapped && (
        <SectionMessage appearance="warning" title={UI_COPY.cappedWarning.title}>
          <Text>{UI_COPY.cappedWarning.description}</Text>
        </SectionMessage>
      )}

      <Tabs
        id="dry-run-workspace-tabs"
        selected={selectedTab}
        onChange={(idx) => setSelectedTab(idx)}
      >
        <TabList>
          <Tab>Playbooks</Tab>
          <Tab>Backtest</Tab>
          <Tab>Quick Setup Wizard</Tab>
        </TabList>

        <TabPanel>
          <PlaybooksView
            playbook={playbook}
            onLoadSampleData={() => void handleLoadSampleData()}
            sampleLoading={sampleLoading}
          />
        </TabPanel>

        <TabPanel>
          <BacktestView
            backtest={backtest}
            onLoadSampleData={() => void handleLoadSampleData()}
            sampleLoading={sampleLoading}
          />
        </TabPanel>

        <TabPanel>
          <OnboardingWizard
            hasScopes={scopes.length > 0}
            activeScopeId={selectedScopeId}
            playbook={playbook}
            sampleLoading={sampleLoading}
            onLoadSampleData={handleLoadSampleData}
            onJumpToPlaybooks={() => setSelectedTab(0)}
            onJumpToBacktest={() => setSelectedTab(1)}
          />
        </TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(<WorkspaceApp />);

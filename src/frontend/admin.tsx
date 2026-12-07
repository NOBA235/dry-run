import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  DynamicTable,
  EmptyState,
  ErrorMessage,
  Heading,
  HelperMessage,
  Inline,
  Label,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  ProgressBar,
  RequiredAsterisk,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  Textfield,
  Toggle,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { PreviewFeatureStatus } from '../lib/graph-publisher';
import type { AppSettings, BackfillJob, ReviewScope, SpendSummary } from '../lib/types';

interface DashboardResponse {
  ok: boolean;
  error?: string;
  settings?: AppSettings;
  scopes?: ReviewScope[];
  spendSummary?: SpendSummary;
  backfillJobsByScope?: Record<string, BackfillJob | null>;
  cycleCountsByScope?: Record<string, number>;
  previewStatus?: PreviewFeatureStatus;
  supportedModels?: string[];
}

interface ScopeMutationResponse {
  ok: boolean;
  errors?: string[];
  scopes?: ReviewScope[];
  backfillJobsByScope?: Record<string, BackfillJob | null>;
  cycleCountsByScope?: Record<string, number>;
}

interface SettingsMutationResponse {
  ok: boolean;
  errors?: string[];
  settings?: AppSettings;
  spendSummary?: SpendSummary;
}

const cardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  padding: 'space.250',
  borderRadius: 'radius.medium',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
});

const emptyScopeForm = {
  id: '' as string,
  name: '',
  projectKey: '',
  issueTypesCsv: 'Task, Story',
  reviewQueueName: '',
  submittedStatus: 'In Review',
  returnedStatus: 'Changes Requested',
  approvedStatus: 'Approved',
};

const AdminApp = () => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [scopes, setScopes] = useState<ReviewScope[]>([]);
  const [spendSummary, setSpendSummary] = useState<SpendSummary | null>(null);
  const [backfillJobsByScope, setBackfillJobsByScope] = useState<Record<string, BackfillJob | null>>({});
  const [cycleCountsByScope, setCycleCountsByScope] = useState<Record<string, number>>({});
  const [previewStatus, setPreviewStatus] = useState<PreviewFeatureStatus | null>(null);
  const [supportedModels, setSupportedModels] = useState<string[]>(['claude-haiku-5-5']);
  const [backfillBusyScopeId, setBackfillBusyScopeId] = useState<string | null>(null);
  const [sampleLoading, setSampleLoading] = useState(false);

  // Scope form state
  const [scopeForm, setScopeForm] = useState(emptyScopeForm);
  const [scopeSaving, setScopeSaving] = useState(false);
  const [scopeErrors, setScopeErrors] = useState<string[]>([]);
  const [scopeNotice, setScopeNotice] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ReviewScope | null>(null);

  // Settings form state
  const [budgetCapStr, setBudgetCapStr] = useState('15.00');
  const [budgetPeriodEnd, setBudgetPeriodEnd] = useState('2027-02-03');
  const [defaultModel, setDefaultModel] = useState('claude-haiku-5-5');
  const [killSwitch, setKillSwitch] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsErrors, setSettingsErrors] = useState<string[]>([]);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = (await invoke('getAdminDashboard')) as DashboardResponse;
      if (!res.ok || !res.settings || !res.spendSummary) {
        setLoadError(res.error ?? 'Unable to load Dry Run administration settings.');
        return;
      }
      setSettings(res.settings);
      setScopes(res.scopes ?? []);
      setSpendSummary(res.spendSummary);
      setBackfillJobsByScope(res.backfillJobsByScope ?? {});
      setCycleCountsByScope(res.cycleCountsByScope ?? {});
      setPreviewStatus(res.previewStatus ?? null);
      setSupportedModels(res.supportedModels ?? ['claude-haiku-5-5']);

      setBudgetCapStr(res.settings.budgetCapUsd.toFixed(2));
      setBudgetPeriodEnd(res.settings.budgetPeriodEnd);
      setDefaultModel(res.settings.defaultModel);
      setKillSwitch(res.settings.killSwitch);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unexpected error loading admin page.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  // Poll live backfill progress while any job is queued or running
  useEffect(() => {
    const hasActiveJob = Object.values(backfillJobsByScope).some(
      (job) => job && (job.status === 'queued' || job.status === 'running')
    );
    if (!hasActiveJob) return;
    const timer = setInterval(() => {
      void loadDashboard();
    }, 4000);
    return () => clearInterval(timer);
  }, [backfillJobsByScope, loadDashboard]);

  const handleStartBackfill = async (scopeId: string) => {
    setBackfillBusyScopeId(scopeId);
    setScopeErrors([]);
    setScopeNotice(null);
    try {
      const res = (await invoke('startScopeBackfill', { scopeId })) as {
        ok: boolean;
        job?: BackfillJob;
        error?: string;
      };
      if (!res.ok || !res.job) {
        setScopeErrors([res.error ?? 'Could not start backfill.']);
        return;
      }
      setBackfillJobsByScope((prev) => ({ ...prev, [scopeId]: res.job! }));
      setScopeNotice('History backfill queued. Progress updates automatically below.');
    } finally {
      setBackfillBusyScopeId(null);
    }
  };

  const handleResumeBackfill = async (scopeId: string, jobId: string) => {
    setBackfillBusyScopeId(scopeId);
    setScopeErrors([]);
    setScopeNotice(null);
    try {
      const res = (await invoke('resumeScopeBackfill', { jobId })) as {
        ok: boolean;
        job?: BackfillJob;
        error?: string;
      };
      if (!res.ok || !res.job) {
        setScopeErrors([res.error ?? 'Could not resume backfill.']);
        return;
      }
      setBackfillJobsByScope((prev) => ({ ...prev, [scopeId]: res.job! }));
      setScopeNotice('Backfill resumed from last saved checkpoint.');
    } finally {
      setBackfillBusyScopeId(null);
    }
  };

  const handleLoadSampleData = async () => {
    setSampleLoading(true);
    setScopeErrors([]);
    setScopeNotice(null);
    try {
      const res = (await invoke('loadSampleData')) as {
        ok: boolean;
        error?: string;
        summary?: { cyclesUpserted: number; categoriesUpserted: number; checksUpserted: number };
        settings?: AppSettings;
        scopes?: ReviewScope[];
        backfillJobsByScope?: Record<string, BackfillJob | null>;
        cycleCountsByScope?: Record<string, number>;
      };
      if (!res.ok) {
        setScopeErrors([res.error ?? 'Could not load sample data.']);
        return;
      }
      if (res.settings) setSettings(res.settings);
      if (res.scopes) setScopes(res.scopes);
      if (res.backfillJobsByScope) setBackfillJobsByScope(res.backfillJobsByScope);
      if (res.cycleCountsByScope) setCycleCountsByScope(res.cycleCountsByScope);
      setScopeNotice(
        `Sample data loaded with 0 LLM calls (${res.summary?.cyclesUpserted ?? 30} cycles, ${res.summary?.categoriesUpserted ?? 5} playbook categories, ${res.summary?.checksUpserted ?? 3} precomputed rehearsals).`
      );
    } finally {
      setSampleLoading(false);
    }
  };

  const handleSaveScope = async () => {
    setScopeSaving(true);
    setScopeErrors([]);
    setScopeNotice(null);
    try {
      const issueTypes = scopeForm.issueTypesCsv
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const isEdit = Boolean(scopeForm.id);
      const res = (await invoke(isEdit ? 'updateScope' : 'createScope', {
        ...(isEdit ? { id: scopeForm.id } : {}),
        name: scopeForm.name,
        projectKey: scopeForm.projectKey,
        issueTypes,
        reviewQueueName: scopeForm.reviewQueueName,
        submittedStatus: scopeForm.submittedStatus,
        returnedStatus: scopeForm.returnedStatus,
        approvedStatus: scopeForm.approvedStatus,
      })) as ScopeMutationResponse;

      if (!res.ok) {
        setScopeErrors(res.errors ?? ['Could not save review scope.']);
        return;
      }
      setScopes(res.scopes ?? []);
      if (res.backfillJobsByScope) setBackfillJobsByScope(res.backfillJobsByScope);
      if (res.cycleCountsByScope) setCycleCountsByScope(res.cycleCountsByScope);
      setScopeForm(emptyScopeForm);
      setScopeNotice(isEdit ? 'Review scope updated.' : 'Review scope saved.');
    } catch (err) {
      setScopeErrors([err instanceof Error ? err.message : 'Failed to save review scope.']);
    } finally {
      setScopeSaving(false);
    }
  };

  const handleEditScope = (scope: ReviewScope) => {
    setScopeErrors([]);
    setScopeNotice(null);
    setScopeForm({
      id: scope.id,
      name: scope.name,
      projectKey: scope.projectKey,
      issueTypesCsv: scope.issueTypes.join(', '),
      reviewQueueName: scope.reviewQueueName,
      submittedStatus: scope.submittedStatus,
      returnedStatus: scope.returnedStatus,
      approvedStatus: scope.approvedStatus,
    });
  };

  const handleConfirmDeleteScope = async () => {
    if (!deleteTarget) return;
    setScopeSaving(true);
    try {
      const res = (await invoke('deleteScope', { id: deleteTarget.id })) as {
        ok: boolean;
        scopes?: ReviewScope[];
        error?: string;
      };
      if (res.ok) {
        setScopes(res.scopes ?? []);
        setScopeNotice(`Deleted scope "${deleteTarget.name}".`);
        if (scopeForm.id === deleteTarget.id) setScopeForm(emptyScopeForm);
      } else {
        setScopeErrors([res.error ?? 'Could not delete scope.']);
      }
    } finally {
      setDeleteTarget(null);
      setScopeSaving(false);
    }
  };

  const handleSaveSettings = async () => {
    setSettingsSaving(true);
    setSettingsErrors([]);
    setSettingsNotice(null);
    try {
      const res = (await invoke('updateSettings', {
        budgetCapUsd: Number(budgetCapStr),
        budgetPeriodEnd,
        defaultModel,
        killSwitch,
      })) as SettingsMutationResponse;

      if (!res.ok || !res.settings) {
        setSettingsErrors(res.errors ?? ['Could not update settings.']);
        return;
      }
      setSettings(res.settings);
      if (res.spendSummary) setSpendSummary(res.spendSummary);
      setSettingsNotice('Budget and cost-guard settings saved.');
    } catch (err) {
      setSettingsErrors([err instanceof Error ? err.message : 'Failed to save settings.']);
    } finally {
      setSettingsSaving(false);
    }
  };

  if (loading) {
    return (
      <Stack space="space.200" alignInline="center">
        <Spinner size="large" label="Loading Dry Run administration" />
        <Text>Loading review scopes and LLM budget ledger…</Text>
      </Stack>
    );
  }

  if (loadError) {
    return (
      <Stack space="space.200">
        <SectionMessage appearance="error" title="Could not load Dry Run Admin">
          <Text>{loadError}</Text>
        </SectionMessage>
        <Button appearance="primary" onClick={() => void loadDashboard()}>
          Retry
        </Button>
      </Stack>
    );
  }

  const budgetRatio =
    spendSummary && spendSummary.budgetCapUsd > 0
      ? Math.min(1, spendSummary.totalUsd / spendSummary.budgetCapUsd)
      : 1;

  const scopeHead = {
    cells: [
      { key: 'name', content: 'Review Scope' },
      { key: 'project', content: 'Project' },
      { key: 'statuses', content: 'Workflow Mapping' },
      { key: 'ingestion', content: 'History & Backfill' },
      { key: 'actions', content: 'Actions' },
    ],
  };

  const scopeRows = scopes.map((sc) => {
    const job = backfillJobsByScope[sc.id] ?? null;
    const cycleCount = cycleCountsByScope[sc.id] ?? 0;
    const busy = backfillBusyScopeId === sc.id;
    const jobActive = job?.status === 'queued' || job?.status === 'running';

    return {
      key: sc.id,
      cells: [
        {
          key: 'name',
          content: (
            <Stack space="space.050">
              <Inline space="space.100" alignBlock="center">
                <Text>{sc.name}</Text>
                {sc.isSample && <Lozenge appearance="new">Sample data</Lozenge>}
              </Inline>
              <Text>{sc.reviewQueueName}</Text>
            </Stack>
          ),
        },
        { key: 'project', content: <Lozenge>{sc.projectKey}</Lozenge> },
        {
          key: 'statuses',
          content: `${sc.submittedStatus} → ${sc.returnedStatus} / ${sc.approvedStatus}`,
        },
        {
          key: 'ingestion',
          content: (
            <Stack space="space.050">
              <Inline space="space.100" alignBlock="center">
                <Text>{cycleCount} cycles</Text>
                {job && (
                  <Lozenge
                    appearance={
                      job.status === 'completed'
                        ? 'success'
                        : job.status === 'failed'
                          ? 'removed'
                          : 'inprogress'
                    }
                  >
                    {job.status}
                  </Lozenge>
                )}
              </Inline>
              {job && (
                <Text>
                  {job.processedIssues} issues scanned · {job.restrictedCommentsSkipped} restricted
                  skipped
                </Text>
              )}
              {jobActive && <ProgressBar isIndeterminate ariaLabel={`Backfilling ${sc.name}`} />}
              {job?.lastError && <ErrorMessage>{job.lastError}</ErrorMessage>}
            </Stack>
          ),
        },
        {
          key: 'actions',
          content: (
            <ButtonGroup label={`Actions for ${sc.name}`}>
              {!sc.isSample && (
                <Button
                  appearance="subtle"
                  isDisabled={busy || jobActive}
                  onClick={() => void handleStartBackfill(sc.id)}
                >
                  {jobActive ? 'Backfilling…' : 'Start Backfill'}
                </Button>
              )}
              {!sc.isSample && job?.status === 'failed' && (
                <Button
                  appearance="subtle"
                  isDisabled={busy}
                  onClick={() => void handleResumeBackfill(sc.id, job.id)}
                >
                  Resume
                </Button>
              )}
              <Button appearance="subtle" onClick={() => handleEditScope(sc)}>
                Edit
              </Button>
              <Button appearance="subtle" onClick={() => setDeleteTarget(sc)}>
                Delete
              </Button>
            </ButtonGroup>
          ),
        },
      ],
    };
  });

  const spendHead = {
    cells: [
      { key: 'time', content: 'Timestamp' },
      { key: 'purpose', content: 'Purpose' },
      { key: 'model', content: 'Model' },
      { key: 'tokens', content: 'Tokens (In / Out)' },
      { key: 'cost', content: 'Est. Cost' },
      { key: 'status', content: 'Status' },
    ],
  };

  const spendRows = (spendSummary?.recentEntries ?? []).map((entry) => ({
    key: entry.id,
    cells: [
      { key: 'time', content: entry.createdAt.slice(0, 19).replace('T', ' ') },
      { key: 'purpose', content: entry.purpose },
      { key: 'model', content: entry.model },
      { key: 'tokens', content: `${entry.inputTokens} / ${entry.outputTokens}` },
      { key: 'cost', content: `$${entry.estimatedUsd.toFixed(5)}` },
      {
        key: 'status',
        content: (
          <Lozenge
            appearance={
              entry.status === 'completed'
                ? 'success'
                : entry.status === 'error'
                  ? 'removed'
                  : 'moved'
            }
          >
            {entry.status}
          </Lozenge>
        ),
      },
    ],
  }));

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center">
          <Heading as="h1">Dry Run Administration</Heading>
          <ButtonGroup label="Quick setup actions">
            <Button
              appearance="default"
              isDisabled={sampleLoading}
              onClick={() => void handleLoadSampleData()}
            >
              {sampleLoading ? 'Loading sample data…' : 'Load Sample Data (0 LLM Calls)'}
            </Button>
            <Button appearance="subtle" onClick={() => void loadDashboard()}>
              Refresh
            </Button>
          </ButtonGroup>
        </Inline>
        <Text>
          Configure aggregate review scopes, backfill historical Jira review cycles, and manage the
          Forge LLM cost guard. Dry Run analyses review queues only — never individual reviewers or
          submitters.
        </Text>
      </Stack>

      {spendSummary?.isCapped && (
        <SectionMessage
          appearance="warning"
          title={
            spendSummary.killSwitch
              ? 'LLM Kill Switch Enabled'
              : 'LLM Budget Cap Reached'
          }
        >
          <Text>
            Live Forge LLM calls are currently blocked. Dry Run automatically uses deterministic
            keyword matching until budget is available or the kill switch is turned off.
          </Text>
        </SectionMessage>
      )}

      <Tabs id="dry-run-admin-tabs">
        <TabList>
          <Tab>Review Scopes ({scopes.length})</Tab>
          <Tab>Budget &amp; Cost Guard</Tab>
          <Tab>Spend Ledger</Tab>
          <Tab>Agent &amp; Preview Integrations</Tab>
        </TabList>

        <TabPanel>
          <Stack space="space.300">
            <Box xcss={cardStyle}>
              <Stack space="space.200">
                <Heading as="h2">
                  {scopeForm.id ? 'Edit Review Scope' : 'Add Review Scope'}
                </Heading>

                {scopeNotice && (
                  <SectionMessage appearance="success" title={scopeNotice}>
                    <Text>Scope configuration is stored in Forge SQL.</Text>
                  </SectionMessage>
                )}

                {scopeErrors.length > 0 && (
                  <SectionMessage appearance="error" title="Please fix the following fields">
                    <Stack space="space.050">
                      {scopeErrors.map((err) => (
                        <ErrorMessage key={err}>{err}</ErrorMessage>
                      ))}
                    </Stack>
                  </SectionMessage>
                )}

                <Stack space="space.150">
                  <Box>
                    <Label labelFor="scope-name">
                      Scope Name <RequiredAsterisk />
                    </Label>
                    <Textfield
                      id="scope-name"
                      name="scopeName"
                      placeholder="e.g. Marketing -> Legal Campaign Review"
                      value={scopeForm.name}
                      onChange={(e) => setScopeForm((s) => ({ ...s, name: e.target.value }))}
                    />
                  </Box>

                  <Inline space="space.200">
                    <Box>
                      <Label labelFor="scope-project">
                        Jira Project Key <RequiredAsterisk />
                      </Label>
                      <Textfield
                        id="scope-project"
                        name="projectKey"
                        placeholder="e.g. MKT"
                        value={scopeForm.projectKey}
                        onChange={(e) => setScopeForm((s) => ({ ...s, projectKey: e.target.value }))}
                      />
                    </Box>

                    <Box>
                      <Label labelFor="scope-queue">
                        Review Queue Name <RequiredAsterisk />
                      </Label>
                      <Textfield
                        id="scope-queue"
                        name="reviewQueueName"
                        placeholder="e.g. Legal Review Queue"
                        value={scopeForm.reviewQueueName}
                        onChange={(e) =>
                          setScopeForm((s) => ({ ...s, reviewQueueName: e.target.value }))
                        }
                      />
                      <HelperMessage>Name the reviewing team or queue, never an individual.</HelperMessage>
                    </Box>
                  </Inline>

                  <Box>
                    <Label labelFor="scope-types">
                      Issue Types (comma-separated) <RequiredAsterisk />
                    </Label>
                    <Textfield
                      id="scope-types"
                      name="issueTypes"
                      placeholder="Task, Story, Campaign Brief"
                      value={scopeForm.issueTypesCsv}
                      onChange={(e) =>
                        setScopeForm((s) => ({ ...s, issueTypesCsv: e.target.value }))
                      }
                    />
                  </Box>

                  <Inline space="space.200">
                    <Box>
                      <Label labelFor="status-submitted">
                        Submitted Status <RequiredAsterisk />
                      </Label>
                      <Textfield
                        id="status-submitted"
                        name="submittedStatus"
                        value={scopeForm.submittedStatus}
                        onChange={(e) =>
                          setScopeForm((s) => ({ ...s, submittedStatus: e.target.value }))
                        }
                      />
                    </Box>

                    <Box>
                      <Label labelFor="status-returned">
                        Returned Status <RequiredAsterisk />
                      </Label>
                      <Textfield
                        id="status-returned"
                        name="returnedStatus"
                        value={scopeForm.returnedStatus}
                        onChange={(e) =>
                          setScopeForm((s) => ({ ...s, returnedStatus: e.target.value }))
                        }
                      />
                    </Box>

                    <Box>
                      <Label labelFor="status-approved">
                        Approved Status <RequiredAsterisk />
                      </Label>
                      <Textfield
                        id="status-approved"
                        name="approvedStatus"
                        value={scopeForm.approvedStatus}
                        onChange={(e) =>
                          setScopeForm((s) => ({ ...s, approvedStatus: e.target.value }))
                        }
                      />
                    </Box>
                  </Inline>

                  <ButtonGroup label="Scope form actions">
                    <Button
                      appearance="primary"
                      isDisabled={scopeSaving}
                      onClick={() => void handleSaveScope()}
                    >
                      {scopeSaving ? 'Saving…' : scopeForm.id ? 'Update Scope' : 'Save Scope'}
                    </Button>
                    {scopeForm.id && (
                      <Button
                        appearance="subtle"
                        isDisabled={scopeSaving}
                        onClick={() => {
                          setScopeForm(emptyScopeForm);
                          setScopeErrors([]);
                        }}
                      >
                        Cancel Edit
                      </Button>
                    )}
                  </ButtonGroup>
                </Stack>
              </Stack>
            </Box>

            {scopes.length === 0 ? (
              <EmptyState
                header="No review scopes configured yet"
                description="Add a review scope above so Dry Run knows which Jira project, issue types, and workflow statuses represent a review cycle."
              />
            ) : (
              <DynamicTable head={scopeHead} rows={scopeRows} />
            )}
          </Stack>
        </TabPanel>

        <TabPanel>
          <Box xcss={cardStyle}>
            <Stack space="space.200">
              <Heading as="h2">Forge LLM Budget &amp; Kill Switch</Heading>

              {settingsNotice && (
                <SectionMessage appearance="success" title={settingsNotice}>
                  <Text>All Forge LLM calls immediately enforce these guardrails.</Text>
                </SectionMessage>
              )}

              {settingsErrors.length > 0 && (
                <SectionMessage appearance="error" title="Invalid budget settings">
                  <Stack space="space.050">
                    {settingsErrors.map((err) => (
                      <ErrorMessage key={err}>{err}</ErrorMessage>
                    ))}
                  </Stack>
                </SectionMessage>
              )}

              <Stack space="space.100">
                <Inline spread="space-between" alignBlock="center">
                  <Text>
                    Current Spend: ${spendSummary?.totalUsd.toFixed(4) ?? '0.0000'} of $
                    {spendSummary?.budgetCapUsd.toFixed(2) ?? '15.00'}
                  </Text>
                  <Lozenge appearance={spendSummary?.isCapped ? 'moved' : 'success'}>
                    {spendSummary?.isCapped ? 'Fallback Active' : 'Within Budget'}
                  </Lozenge>
                </Inline>
                <ProgressBar
                  ariaLabel="Forge LLM budget consumption"
                  value={budgetRatio}
                  appearance={budgetRatio >= 0.9 ? 'default' : 'success'}
                />
              </Stack>

              <Inline space="space.200">
                <Box>
                  <Label labelFor="budget-cap">
                    Hard Budget Cap (USD) <RequiredAsterisk />
                  </Label>
                  <Textfield
                    id="budget-cap"
                    name="budgetCapUsd"
                    value={budgetCapStr}
                    onChange={(e) => setBudgetCapStr(e.target.value)}
                  />
                  <HelperMessage>Default: $15.00 hard cap through judging period.</HelperMessage>
                </Box>

                <Box>
                  <Label labelFor="budget-period">
                    Budget Period End <RequiredAsterisk />
                  </Label>
                  <Textfield
                    id="budget-period"
                    name="budgetPeriodEnd"
                    value={budgetPeriodEnd}
                    onChange={(e) => setBudgetPeriodEnd(e.target.value)}
                  />
                  <HelperMessage>ISO date (YYYY-MM-DD), default 2027-02-03.</HelperMessage>
                </Box>
              </Inline>

              <Box>
                <Label labelFor="default-model">Default Forge LLM Model</Label>
                <Select
                  inputId="default-model"
                  options={supportedModels.map((m) => ({ label: m, value: m }))}
                  value={{ label: defaultModel, value: defaultModel }}
                  onChange={(opt) => {
                    if (opt && typeof opt === 'object' && 'value' in opt) {
                      setDefaultModel(String(opt.value));
                    }
                  }}
                />
                <HelperMessage>
                  Defaults to the lowest-cost Claude Haiku model verified in Forge LLMs.
                </HelperMessage>
              </Box>

              <Inline space="space.150" alignBlock="center">
                <Toggle
                  id="llm-kill-switch"
                  label="Emergency LLM Kill Switch"
                  isChecked={killSwitch}
                  onChange={() => setKillSwitch((prev) => !prev)}
                />
                <Text>
                  Pause all live Forge LLM calls immediately (deterministic fallback stays active)
                </Text>
              </Inline>

              <Button
                appearance="primary"
                isDisabled={settingsSaving}
                onClick={() => void handleSaveSettings()}
              >
                {settingsSaving ? 'Saving…' : 'Save Budget Settings'}
              </Button>
            </Stack>
          </Box>
        </TabPanel>

        <TabPanel>
          <Stack space="space.200">
            <Inline space="space.300">
              <Text>Completed Calls: {spendSummary?.totalCalls ?? 0}</Text>
              <Text>Input Tokens: {spendSummary?.totalInputTokens ?? 0}</Text>
              <Text>Output Tokens: {spendSummary?.totalOutputTokens ?? 0}</Text>
              <Text>Remaining: ${spendSummary?.remainingUsd.toFixed(4) ?? '15.0000'}</Text>
            </Inline>

            {spendRows.length === 0 ? (
              <EmptyState
                header="No Forge LLM calls recorded yet"
                description="Every live extraction, canonicalization, or rehearsal call is logged here with token counts and estimated cost."
              />
            ) : (
              <DynamicTable head={spendHead} rows={spendRows} />
            )}
          </Stack>
        </TabPanel>

        <TabPanel>
          <Stack space="space.250">
            <Box xcss={cardStyle}>
              <Stack space="space.100">
                <Inline spread="space-between" alignBlock="center">
                  <Heading as="h2">Rovo Agent — Dry Run Coach</Heading>
                  <Lozenge appearance="success">Ready</Lozenge>
                </Inline>
                <Text>
                  Exposes {previewStatus?.rovoAgent.actionsCount ?? 4} cited actions (get-playbook,
                  rehearse-issue, explain-objection, list-top-returns) in Rovo Chat. Refuses cleanly
                  when no playbook exists.
                </Text>
              </Stack>
            </Box>

            <Box xcss={cardStyle}>
              <Stack space="space.100">
                <Inline spread="space-between" alignBlock="center">
                  <Heading as="h2">External MCP Tools (rovo:mcp)</Heading>
                  <Lozenge
                    appearance={
                      previewStatus?.rovoMcp.status === 'not_available' ? 'default' : 'moved'
                    }
                  >
                    {previewStatus?.rovoMcp.status === 'not_available'
                      ? 'Not available'
                      : 'Preview · Admin toggle required'}
                  </Lozenge>
                </Inline>
                <Text>
                  {previewStatus?.rovoMcp.setupNote ??
                    'Preview feature: enable in Atlassian Admin → Connected apps → Tools.'}
                </Text>
                <Text>
                  Endpoint format: {previewStatus?.rovoMcp.endpointTemplate ?? 'https://mcp.atlassian.com/forge/<appId>'}
                </Text>
              </Stack>
            </Box>

            <Box xcss={cardStyle}>
              <Stack space="space.100">
                <Inline spread="space-between" alignBlock="center">
                  <Heading as="h2">Teamwork Graph Connector (graph:connector)</Heading>
                  <Lozenge
                    appearance={
                      previewStatus?.teamworkGraphConnector.status === 'not_available'
                        ? 'default'
                        : 'inprogress'
                    }
                  >
                    {previewStatus?.teamworkGraphConnector.status === 'not_available'
                      ? 'Not available'
                      : `${previewStatus?.teamworkGraphConnector.publishableCategoriesCount ?? 0} categories publishable`}
                  </Lozenge>
                </Inline>
                <Text>
                  {previewStatus?.teamworkGraphConnector.setupNote ??
                    'Publishes aggregate playbook categories (zero raw comment text) into Rovo Search.'}
                </Text>
              </Stack>
            </Box>
          </Stack>
        </TabPanel>
      </Tabs>

      <ModalTransition>
        {deleteTarget && (
          <Modal onClose={() => setDeleteTarget(null)}>
            <ModalHeader>
              <ModalTitle appearance="warning">Delete review scope?</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Text>
                Are you sure you want to remove "{deleteTarget.name}" ({deleteTarget.projectKey})?
              </Text>
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
              <Button
                appearance="warning"
                isDisabled={scopeSaving}
                onClick={() => void handleConfirmDeleteScope()}
              >
                Delete Scope
              </Button>
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </Stack>
  );
};

ForgeReconciler.render(<AdminApp />);

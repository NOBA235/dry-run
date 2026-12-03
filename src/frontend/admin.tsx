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
import type { AppSettings, ReviewScope, SpendSummary } from '../lib/types';

interface DashboardResponse {
  ok: boolean;
  error?: string;
  settings?: AppSettings;
  scopes?: ReviewScope[];
  spendSummary?: SpendSummary;
  supportedModels?: string[];
}

interface ScopeMutationResponse {
  ok: boolean;
  errors?: string[];
  scopes?: ReviewScope[];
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
  const [supportedModels, setSupportedModels] = useState<string[]>(['claude-haiku-5-5']);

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
      { key: 'queue', content: 'Review Queue' },
      { key: 'statuses', content: 'Workflow Mapping' },
      { key: 'actions', content: 'Actions' },
    ],
  };

  const scopeRows = scopes.map((sc) => ({
    key: sc.id,
    cells: [
      {
        key: 'name',
        content: (
          <Inline space="space.100" alignBlock="center">
            <Text>{sc.name}</Text>
            {sc.isSample && <Lozenge appearance="new">Sample data</Lozenge>}
          </Inline>
        ),
      },
      { key: 'project', content: <Lozenge>{sc.projectKey}</Lozenge> },
      { key: 'queue', content: sc.reviewQueueName },
      {
        key: 'statuses',
        content: `${sc.submittedStatus} → ${sc.returnedStatus} / ${sc.approvedStatus}`,
      },
      {
        key: 'actions',
        content: (
          <ButtonGroup label={`Actions for ${sc.name}`}>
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
  }));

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
        <Heading as="h1">Dry Run Administration</Heading>
        <Text>
          Configure aggregate review scopes and manage the Forge LLM cost guard. Dry Run analyses
          review queues only — never individual reviewers or submitters.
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

import React, { useState } from 'react';
import {
  Box,
  Button,
  ButtonGroup,
  Heading,
  Inline,
  Label,
  List,
  ListItem,
  Lozenge,
  ProgressTracker,
  SectionMessage,
  Stack,
  Text,
  TextArea,
  Textfield,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { PlaybookReadResult, RehearsalResult } from '../../lib/types';
import {
  DEMO_FIXED_DRAFT,
  DEMO_UNFIXED_DRAFT,
  formatCitationLine,
  formatRiskHeadline,
  severityLozengeAppearance,
  UI_COPY,
} from '../../lib/ui-state';

interface OnboardingWizardProps {
  hasScopes: boolean;
  activeScopeId: string;
  playbook: PlaybookReadResult | null;
  sampleLoading: boolean;
  onLoadSampleData: () => Promise<void>;
  onJumpToPlaybooks: () => void;
  onJumpToBacktest: () => void;
}

const cardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  padding: 'space.250',
  borderRadius: 'radius.medium',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
});

export const OnboardingWizard = ({
  hasScopes,
  activeScopeId,
  playbook,
  sampleLoading,
  onLoadSampleData,
  onJumpToPlaybooks,
  onJumpToBacktest,
}: OnboardingWizardProps) => {
  const [step, setStep] = useState<1 | 2 | 3>(hasScopes ? 2 : 1);
  const [draftSummary, setDraftSummary] = useState(DEMO_UNFIXED_DRAFT.summary);
  const [draftDescription, setDraftDescription] = useState(DEMO_UNFIXED_DRAFT.description);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [rehearsal, setRehearsal] = useState<RehearsalResult | null>(null);

  const trackerItems = [
    {
      id: 'step-1',
      label: '1. Load data or scope',
      percentageComplete: step > 1 ? 100 : 0,
      status: (step === 1 ? 'current' : 'visited') as 'current' | 'visited' | 'unvisited',
    },
    {
      id: 'step-2',
      label: '2. Review learned playbook',
      percentageComplete: step > 2 ? 100 : 0,
      status: (step === 2 ? 'current' : step > 2 ? 'visited' : 'unvisited') as
        | 'current'
        | 'visited'
        | 'unvisited',
    },
    {
      id: 'step-3',
      label: '3. Rehearse a draft',
      percentageComplete: rehearsal ? 100 : 0,
      status: (step === 3 ? 'current' : 'unvisited') as 'current' | 'visited' | 'unvisited',
    },
  ];

  const handleStep1LoadSample = async () => {
    await onLoadSampleData();
    setStep(2);
  };

  const runDemoRehearsal = async (summary: string, description: string) => {
    if (!activeScopeId) return;
    setChecking(true);
    setCheckError(null);
    try {
      const res = (await invoke('workspaceRehearseDraft', {
        scopeId: activeScopeId,
        issueKey: DEMO_UNFIXED_DRAFT.issueKey,
        summary,
        description,
      })) as { ok: boolean; error?: string; result?: RehearsalResult };

      if (!res.ok || !res.result) {
        setCheckError(res.error ?? 'Could not run rehearsal check.');
        return;
      }
      setRehearsal(res.result);
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : 'Could not run rehearsal check.');
    } finally {
      setChecking(false);
    }
  };

  const handleApplyFixesAndRecheck = async () => {
    setDraftSummary(DEMO_FIXED_DRAFT.summary);
    setDraftDescription(DEMO_FIXED_DRAFT.description);
    await runDemoRehearsal(DEMO_FIXED_DRAFT.summary, DEMO_FIXED_DRAFT.description);
  };

  const headline = rehearsal && rehearsal.status === 'ok' ? formatRiskHeadline(rehearsal) : null;

  return (
    <Stack space="space.300">
      <Box xcss={cardStyle}>
        <Stack space="space.200">
          <Heading as="h2">Get Started with Dry Run in Under 2 Minutes</Heading>
          <ProgressTracker label="Dry Run onboarding steps" items={trackerItems} />
        </Stack>
      </Box>

      {step === 1 && (
        <Box xcss={cardStyle}>
          <Stack space="space.200">
            <Heading as="h3">Step 1: Choose how to populate your first playbook</Heading>
            <Text>
              Evaluating on an empty Jira site? Load our realistic Marketing → Legal sample dataset
              with one click. It uses zero Forge LLM calls and includes 30 review cycles, 5 cited
              objection categories, and a chronological backtest.
            </Text>
            <ButtonGroup label="Step 1 onboarding choices">
              <Button
                appearance="primary"
                isDisabled={sampleLoading}
                onClick={() => void handleStep1LoadSample()}
              >
                {sampleLoading ? 'Loading sample data…' : UI_COPY.firstRun.ctaSample}
              </Button>
              {hasScopes && (
                <Button appearance="subtle" onClick={() => setStep(2)}>
                  Use Existing Scope
                </Button>
              )}
            </ButtonGroup>
          </Stack>
        </Box>
      )}

      {step === 2 && (
        <Box xcss={cardStyle}>
          <Stack space="space.200">
            <Inline space="space.100" alignBlock="center">
              <Heading as="h3">Step 2: See what this reviewing team actually sends back</Heading>
              {playbook?.isSampleData && (
                <Lozenge appearance="new">{UI_COPY.sampleDataBadge}</Lozenge>
              )}
            </Inline>

            {playbook && !playbook.isEmpty ? (
              <Stack space="space.150">
                <Text>
                  Dry Run found {playbook.categories.length} recurring objection categories across{' '}
                  {playbook.totalReturnedCycles} returned cycles for {playbook.scope.reviewQueueName}
                  :
                </Text>
                <List type="unordered">
                  {playbook.categories.slice(0, 5).map((cat) => (
                    <ListItem key={cat.id}>
                      {cat.label} — returned in {cat.returnedCycleCount} of{' '}
                      {playbook.totalReturnedCycles} cycles (e.g.{' '}
                      {cat.exampleCitations[0]?.issueKey}#{cat.exampleCitations[0]?.commentId})
                    </ListItem>
                  ))}
                </List>
                <ButtonGroup label="Step 2 navigation">
                  <Button appearance="primary" onClick={() => setStep(3)}>
                    Next: Rehearse a Draft
                  </Button>
                  <Button appearance="subtle" onClick={onJumpToPlaybooks}>
                    Open Full Playbook
                  </Button>
                  <Button appearance="subtle" onClick={onJumpToBacktest}>
                    Inspect Backtest
                  </Button>
                </ButtonGroup>
              </Stack>
            ) : (
              <Stack space="space.150">
                <Text>{UI_COPY.noPlaybook.description}</Text>
                <Button
                  appearance="primary"
                  isDisabled={sampleLoading}
                  onClick={() => void handleStep1LoadSample()}
                >
                  {sampleLoading ? 'Loading sample data…' : UI_COPY.firstRun.ctaSample}
                </Button>
              </Stack>
            )}
          </Stack>
        </Box>
      )}

      {step === 3 && (
        <Box xcss={cardStyle}>
          <Stack space="space.200">
            <Inline space="space.100" alignBlock="center">
              <Heading as="h3">Step 3: Rehearse a submission before sending it to review</Heading>
              {playbook?.isSampleData && (
                <Lozenge appearance="new">{UI_COPY.sampleDataBadge} · 0 LLM Calls</Lozenge>
              )}
            </Inline>

            <Box>
              <Label labelFor="wizard-summary">Draft Issue Summary</Label>
              <Textfield
                id="wizard-summary"
                name="wizardSummary"
                value={draftSummary}
                onChange={(e) => setDraftSummary(e.target.value)}
              />
            </Box>

            <Box>
              <Label labelFor="wizard-description">Draft Issue Description</Label>
              <TextArea
                id="wizard-description"
                name="wizardDescription"
                value={draftDescription}
                onChange={(e) => setDraftDescription(e.target.value)}
              />
            </Box>

            <ButtonGroup label="Step 3 rehearsal actions">
              <Button
                appearance="primary"
                isDisabled={checking || !activeScopeId}
                onClick={() => void runDemoRehearsal(draftSummary, draftDescription)}
              >
                {checking ? 'Checking draft…' : 'Run Dry Run Rehearsal'}
              </Button>
              <Button
                appearance="default"
                isDisabled={checking || !activeScopeId}
                onClick={() => void handleApplyFixesAndRecheck()}
              >
                Apply Suggested Fixes &amp; Re-check
              </Button>
              <Button appearance="subtle" onClick={() => setStep(2)}>
                Back
              </Button>
            </ButtonGroup>

            {checkError && (
              <SectionMessage appearance="error" title="Rehearsal error">
                <Text>{checkError}</Text>
              </SectionMessage>
            )}

            {headline && (
              <SectionMessage appearance={headline.appearance} title={headline.title}>
                <Text>{headline.summary}</Text>
              </SectionMessage>
            )}

            {rehearsal?.status === 'ok' &&
              rehearsal.likelyObjections.map((item) => (
                <Box key={item.categorySlug} xcss={cardStyle}>
                  <Stack space="space.100">
                    <Inline space="space.100" alignBlock="center">
                      <Heading as="h4">{item.label}</Heading>
                      <Lozenge appearance={severityLozengeAppearance(item.severity)}>
                        {item.severity}
                      </Lozenge>
                      <Text>{item.countText}</Text>
                    </Inline>
                    <Text>Suggested fix: {item.fixHint}</Text>
                    <List type="unordered">
                      {item.citations.map((cit, idx) => (
                        <ListItem key={`${item.categorySlug}-${idx}`}>
                          {formatCitationLine(cit)}
                        </ListItem>
                      ))}
                    </List>
                  </Stack>
                </Box>
              ))}
          </Stack>
        </Box>
      )}
    </Stack>
  );
};

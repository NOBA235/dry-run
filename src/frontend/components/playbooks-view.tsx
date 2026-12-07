import React, { useState } from 'react';
import {
  Box,
  Button,
  DynamicTable,
  EmptyState,
  Heading,
  HorizontalBarChart,
  Inline,
  List,
  ListItem,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  Stack,
  Text,
  xcss,
} from '@forge/react';
import type { PlaybookCategoryView, PlaybookReadResult } from '../../lib/types';
import {
  buildPlaybookChartData,
  severityLozengeAppearance,
  UI_COPY,
} from '../../lib/ui-state';

interface PlaybooksViewProps {
  playbook: PlaybookReadResult | null;
  onLoadSampleData: () => void;
  sampleLoading: boolean;
}

const cardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  padding: 'space.250',
  borderRadius: 'radius.medium',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
});

export const PlaybooksView = ({
  playbook,
  onLoadSampleData,
  sampleLoading,
}: PlaybooksViewProps) => {
  const [inspectCategory, setInspectCategory] = useState<PlaybookCategoryView | null>(null);

  if (!playbook || playbook.isEmpty) {
    return (
      <EmptyState
        header={UI_COPY.emptyPlaybooks.title}
        description={UI_COPY.emptyPlaybooks.description}
        primaryAction={
          <Button appearance="primary" isDisabled={sampleLoading} onClick={onLoadSampleData}>
            {sampleLoading ? 'Loading sample data…' : UI_COPY.firstRun.ctaSample}
          </Button>
        }
      />
    );
  }

  const chartData = buildPlaybookChartData(playbook);
  const activeCount = playbook.categories.filter((c) => c.meetsSupportThreshold).length;

  const head = {
    cells: [
      { key: 'category', content: 'Likely Objection Category' },
      { key: 'frequency', content: 'Returned Cycles' },
      { key: 'severity', content: 'Severity' },
      { key: 'fixHint', content: 'How to Fix Before Submitting' },
      { key: 'citations', content: 'Evidence' },
    ],
  };

  const rows = playbook.categories.map((cat) => ({
    key: cat.id,
    cells: [
      {
        key: 'category',
        content: (
          <Stack space="space.050">
            <Text>{cat.label}</Text>
            {!cat.meetsSupportThreshold && (
              <Lozenge appearance="default">
                Below threshold (&lt; {playbook.supportThreshold} cycles)
              </Lozenge>
            )}
          </Stack>
        ),
      },
      {
        key: 'frequency',
        content: `${cat.returnedCycleCount} of ${playbook.totalReturnedCycles} (${cat.returnRatePct}%)`,
      },
      {
        key: 'severity',
        content: (
          <Lozenge appearance={severityLozengeAppearance(cat.severity)}>{cat.severity}</Lozenge>
        ),
      },
      { key: 'fixHint', content: cat.fixHint },
      {
        key: 'citations',
        content: (
          <Button appearance="subtle" onClick={() => setInspectCategory(cat)}>
            View {cat.exampleCitations.length}{' '}
            {cat.exampleCitations.length === 1 ? 'citation' : 'citations'}
          </Button>
        ),
      },
    ],
  }));

  return (
    <Stack space="space.300">
      <Box xcss={cardStyle}>
        <Stack space="space.150">
          <Inline spread="space-between" alignBlock="center">
            <Inline space="space.100" alignBlock="center">
              <Heading as="h2">{playbook.scope.reviewQueueName} Playbook</Heading>
              {playbook.isSampleData && (
                <Lozenge appearance="new">{UI_COPY.sampleDataBadge}</Lozenge>
              )}
            </Inline>
            <Text>
              {activeCount} active categories (threshold ≥ {playbook.supportThreshold} returned
              cycles) · {playbook.totalReturnedCycles} total returned cycles
            </Text>
          </Inline>
          <Text>
            Every category below is learned from this reviewing queue’s own past return history and
            backed by real review citations.
          </Text>
        </Stack>
      </Box>

      {chartData.length > 0 && (
        <Box xcss={cardStyle}>
          <HorizontalBarChart
            title="Most Frequent Review Objections"
            subtitle={`Returned cycles per category (${playbook.scope.reviewQueueName})`}
            data={chartData}
            xAccessor="category"
            yAccessor="returnedCycles"
            height={280}
          />
        </Box>
      )}

      <DynamicTable head={head} rows={rows} />

      <ModalTransition>
        {inspectCategory && (
          <Modal onClose={() => setInspectCategory(null)}>
            <ModalHeader>
              <ModalTitle>{inspectCategory.label}</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Stack space="space.150">
                <Text>
                  Returned in {inspectCategory.returnedCycleCount} of{' '}
                  {playbook.totalReturnedCycles} returned requests ({inspectCategory.returnRatePct}
                  %).
                </Text>
                <Text>Suggested fix: {inspectCategory.fixHint}</Text>
                <Heading as="h4">Verified Past Review Citations</Heading>
                <List type="unordered">
                  {inspectCategory.exampleCitations.map((cit, idx) => (
                    <ListItem key={`${cit.issueKey}-${cit.commentId}-${idx}`}>
                      {cit.issueKey}#{cit.commentId}: {cit.paraphrase}
                    </ListItem>
                  ))}
                </List>
              </Stack>
            </ModalBody>
            <ModalFooter>
              <Button appearance="primary" onClick={() => setInspectCategory(null)}>
                Close
              </Button>
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </Stack>
  );
};

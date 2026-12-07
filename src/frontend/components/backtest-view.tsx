import React from 'react';
import {
  BarChart,
  Box,
  Button,
  EmptyState,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
  xcss,
} from '@forge/react';
import type { BacktestRun } from '../../lib/types';
import { buildBacktestChartData, buildBacktestHeadline, UI_COPY } from '../../lib/ui-state';

interface BacktestViewProps {
  backtest: BacktestRun | null;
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

const metricTileStyle = xcss({
  backgroundColor: 'color.background.neutral',
  padding: 'space.200',
  borderRadius: 'radius.medium',
});

export const BacktestView = ({
  backtest,
  onLoadSampleData,
  sampleLoading,
}: BacktestViewProps) => {
  if (!backtest) {
    return (
      <EmptyState
        header={UI_COPY.emptyBacktest.title}
        description={UI_COPY.emptyBacktest.description}
        primaryAction={
          <Button appearance="primary" isDisabled={sampleLoading} onClick={onLoadSampleData}>
            {sampleLoading ? 'Loading sample data…' : UI_COPY.firstRun.ctaSample}
          </Button>
        }
      />
    );
  }

  const summary = buildBacktestHeadline(backtest);
  const chartData = buildBacktestChartData(backtest);

  return (
    <Stack space="space.300">
      <Box xcss={cardStyle}>
        <Stack space="space.200">
          <Inline spread="space-between" alignBlock="center">
            <Inline space="space.100" alignBlock="center">
              <Heading as="h2">{summary.headline}</Heading>
              {backtest.isSample && (
                <Lozenge appearance="new">{UI_COPY.sampleDataBadge}</Lozenge>
              )}
              {backtest.isApproximate && (
                <Lozenge appearance="moved">Approximate</Lozenge>
              )}
            </Inline>
            <Text>Chronological 80 / 20 split</Text>
          </Inline>

          <Text>{summary.plainExplanation}</Text>

          <Inline space="space.200">
            <Box xcss={metricTileStyle}>
              <Stack space="space.050">
                <Text>Recall (caught real objections)</Text>
                <Heading as="h3">{summary.recallPct}%</Heading>
              </Stack>
            </Box>
            <Box xcss={metricTileStyle}>
              <Stack space="space.050">
                <Text>Precision (flags that were real)</Text>
                <Heading as="h3">{summary.precisionPct}%</Heading>
              </Stack>
            </Box>
            <Box xcss={metricTileStyle}>
              <Stack space="space.050">
                <Text>F1 Balance</Text>
                <Heading as="h3">{summary.f1Pct}%</Heading>
              </Stack>
            </Box>
            <Box xcss={metricTileStyle}>
              <Stack space="space.050">
                <Text>Counts (TP / FP / FN)</Text>
                <Heading as="h3">
                  {backtest.truePositives} / {backtest.falsePositives} / {backtest.falseNegatives}
                </Heading>
              </Stack>
            </Box>
          </Inline>
        </Stack>
      </Box>

      {backtest.isApproximate && (
        <SectionMessage appearance="information" title="Why this backtest is marked approximate">
          <Text>
            {backtest.approximateReason ??
              'Submission text was reconstructed from issue snapshots rather than exact historical field diffs.'}
          </Text>
        </SectionMessage>
      )}

      <Box xcss={cardStyle}>
        <BarChart
          title="Held-Out Backtest Performance (%)"
          subtitle={`Learned from oldest ${backtest.learnCycles} cycles, tested on newest ${backtest.testCycles} cycles`}
          data={chartData}
          xAccessor="metric"
          yAccessor="percentage"
          height={280}
        />
      </Box>
    </Stack>
  );
};

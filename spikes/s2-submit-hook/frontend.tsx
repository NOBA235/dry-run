import React, { useState } from 'react';
import ForgeReconciler, {
  Button,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

interface SpikeRehearsalResult {
  status: 'ok' | 'error';
  message?: string;
  issueKey?: string;
  likelyObjections?: Array<{
    category: string;
    countText: string;
    fixHint: string;
    citations: Array<{ issueKey: string; commentId: string }>;
  }>;
}

const Panel = () => {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SpikeRehearsalResult | null>(null);

  const runCheck = async () => {
    setLoading(true);
    try {
      const res = (await invoke('rehearseIssue')) as SpikeRehearsalResult;
      setResult(res);
    } catch (err) {
      setResult({ status: 'error', message: err instanceof Error ? err.message : String(err) });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Stack space="space.150">
      <Inline spread="space-between" alignBlock="center">
        <Heading as="h3">Dry Run Pre-Submit Check (S2 Spike)</Heading>
        <Button appearance="primary" isDisabled={loading} onClick={runCheck}>
          {loading ? 'Checking…' : 'Run Dry Run'}
        </Button>
      </Inline>

      {result?.status === 'error' && (
        <SectionMessage appearance="error" title="Could not run check">
          <Text>{result.message}</Text>
        </SectionMessage>
      )}

      {result?.status === 'ok' &&
        result.likelyObjections?.map((item) => (
          <SectionMessage key={item.category} appearance="warning" title={item.category}>
            <Stack space="space.100">
              <Inline space="space.100">
                <Lozenge appearance="moved">Likely objection</Lozenge>
                <Text>{item.countText}</Text>
              </Inline>
              <Text>Suggested fix: {item.fixHint}</Text>
              <Text>
                Citations: {item.citations.map((c) => `${c.issueKey}#${c.commentId}`).join(', ')}
              </Text>
            </Stack>
          </SectionMessage>
        ))}
    </Stack>
  );
};

ForgeReconciler.render(<Panel />);

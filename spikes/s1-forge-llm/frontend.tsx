import React, { useState } from 'react';
import ForgeReconciler, { Button, CodeBlock, Heading, SectionMessage, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';

const App = () => {
  const [loading, setLoading] = useState(false);
  const [output, setOutput] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: 'listModels' | 'runBenchmark') => {
    setLoading(true);
    setError(null);
    try {
      const res = await invoke(fn);
      setOutput(JSON.stringify(res, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Stack space="space.200">
      <Heading as="h2">S1 Spike: Forge LLMs (Haiku vs Sonnet)</Heading>
      <Text>
        Calls Atlassian-hosted Claude models on 20 realistic review comments with a $1 spike spend cap.
      </Text>
      <Stack space="space.100">
        <Button appearance="primary" isDisabled={loading} onClick={() => run('runBenchmark')}>
          Run 20-Comment Benchmark
        </Button>
        <Button isDisabled={loading} onClick={() => run('listModels')}>
          List Available Forge LLM Models &amp; Credits
        </Button>
      </Stack>
      {error && (
        <SectionMessage appearance="error" title="Spike Error">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {output && <CodeBlock language="json" text={output} />}
    </Stack>
  );
};

ForgeReconciler.render(<App />);

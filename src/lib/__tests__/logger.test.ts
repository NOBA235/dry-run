import { describe, expect, it } from 'vitest';
import { createLogger, sanitizeString } from '../logger';

describe('Safe structured logger', () => {
  it('redacts forbidden comment text, PII, and credential fields', () => {
    const lines: string[] = [];
    const logger = createLogger('test-component', {
      log: (l) => lines.push(l),
      warn: (l) => lines.push(l),
      error: (l) => lines.push(l),
    });

    logger.info('sync_cycle', {
      scopeId: 'scope_123',
      commentBody: 'Confidential review feedback that must never appear in logs',
      author: 'Jane Doe',
      email: 'jane@example.com',
      accountId: '557058:abc',
      prompt: 'System prompt text',
      inputTokens: 1200,
      outputTokens: 350,
      nested: { token: 'super-secret-value', count: 4 },
    });

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]);
    expect(parsed.meta.scopeId).toBe('scope_123');
    expect(parsed.meta.inputTokens).toBe(1200);
    expect(parsed.meta.outputTokens).toBe(350);
    expect(parsed.meta.commentBody).toBe('[REDACTED]');
    expect(parsed.meta.author).toBe('[REDACTED]');
    expect(parsed.meta.email).toBe('[REDACTED]');
    expect(parsed.meta.accountId).toBe('[REDACTED]');
    expect(parsed.meta.prompt).toBe('[REDACTED]');
    expect(parsed.meta.nested.token).toBe('[REDACTED]');
    expect(parsed.meta.nested.count).toBe(4);
    expect(lines[0]).not.toContain('Confidential');
    expect(lines[0]).not.toContain('jane@example.com');
    expect(lines[0]).not.toContain('super-secret-value');
  });

  it('scrubs inline email addresses and Bearer tokens from free-form messages', () => {
    const cleaned = sanitizeString('Auth failed for user alice@corp.io with Bearer eyJhbGciOiJIUzI1NiJ9');
    expect(cleaned).not.toContain('alice@corp.io');
    expect(cleaned).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(cleaned).toContain('[REDACTED_EMAIL]');
    expect(cleaned).toContain('[REDACTED_CREDENTIAL]');
  });
});

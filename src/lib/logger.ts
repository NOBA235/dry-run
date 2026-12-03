/**
 * Safe structured logger for Dry Run.
 *
 * Enforces privacy invariants: NEVER logs raw Jira comment text, descriptions,
 * personal names/emails/accountIds, or credentials/tokens.
 */

export type LogLevel = 'info' | 'warn' | 'error';

const SAFE_TELEMETRY_KEYS = new Set([
  'inputTokens',
  'outputTokens',
  'totalTokens',
  'restrictedCommentsSkipped',
  'eligibleCommentsFound',
]);

const FORBIDDEN_KEY_PATTERN =
  /(comment|body|description|rawtext|content|prompt|messages|email|displayname|author|accountid|assignee|reporter|user|token|secret|password|authorization|cookie)/i;

const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const BEARER_PATTERN = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi;

const MAX_STRING_LEN = 240;

export function sanitizeString(value: string): string {
  const scrubbed = value
    .replace(EMAIL_PATTERN, '[REDACTED_EMAIL]')
    .replace(BEARER_PATTERN, '$1 [REDACTED_CREDENTIAL]');
  if (scrubbed.length <= MAX_STRING_LEN) return scrubbed;
  return `${scrubbed.slice(0, MAX_STRING_LEN)}…[truncated]`;
}

export function sanitizeMeta(input: unknown, depth = 0): unknown {
  if (input === null || input === undefined) return input;
  if (depth > 4) return '[MAX_DEPTH]';

  if (typeof input === 'string') return sanitizeString(input);
  if (typeof input === 'number' || typeof input === 'boolean') return input;

  if (input instanceof Error) {
    return {
      name: input.name,
      message: sanitizeString(input.message),
    };
  }

  if (Array.isArray(input)) {
    return input.slice(0, 20).map((item) => sanitizeMeta(item, depth + 1));
  }

  if (typeof input === 'object') {
    const safeObj: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
      if (!SAFE_TELEMETRY_KEYS.has(key) && FORBIDDEN_KEY_PATTERN.test(key)) {
        safeObj[key] = '[REDACTED]';
      } else {
        safeObj[key] = sanitizeMeta(val, depth + 1);
      }
    }
    return safeObj;
  }

  return String(input);
}

export interface LoggerSink {
  log: (line: string) => void;
  warn: (line: string) => void;
  error: (line: string) => void;
}

const defaultSink: LoggerSink = {
  log: (line) => console.log(line),
  warn: (line) => console.warn(line),
  error: (line) => console.error(line),
};

export function createLogger(component: string, sink: LoggerSink = defaultSink) {
  const emit = (level: LogLevel, event: string, meta?: Record<string, unknown>) => {
    const payload = {
      ts: new Date().toISOString(),
      level,
      component,
      event: sanitizeString(event),
      ...(meta ? { meta: sanitizeMeta(meta) } : {}),
    };
    const serialized = JSON.stringify(payload);
    if (level === 'error') sink.error(serialized);
    else if (level === 'warn') sink.warn(serialized);
    else sink.log(serialized);
  };

  return {
    info: (event: string, meta?: Record<string, unknown>) => emit('info', event, meta),
    warn: (event: string, meta?: Record<string, unknown>) => emit('warn', event, meta),
    error: (event: string, meta?: Record<string, unknown>) => emit('error', event, meta),
  };
}

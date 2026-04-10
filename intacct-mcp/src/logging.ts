import { appendFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';

const LOG_LEVELS = { debug: 0, info: 1, warn: 2, error: 3 } as const;
type LogLevel = keyof typeof LOG_LEVELS;

const currentLevel: LogLevel = (process.env.LOG_LEVEL as LogLevel) || 'info';

function shouldLog(level: LogLevel): boolean {
  return LOG_LEVELS[level] >= LOG_LEVELS[currentLevel];
}

export function log(level: LogLevel, message: string, data?: Record<string, unknown>): void {
  if (!shouldLog(level)) return;
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...data,
  };
  process.stderr.write(JSON.stringify(entry) + '\n');
}

const CALLS_LOG_PATH = join(process.cwd(), 'logs', 'intacct-calls.jsonl');

function ensureLogDir(): void {
  const dir = dirname(CALLS_LOG_PATH);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

export function logApiCall(entry: {
  function: string;
  object?: string;
  timestamp: string;
  durationMs: number;
  status: 'success' | 'failure';
  errorMessage?: string;
}): void {
  ensureLogDir();
  // Never log credentials or full response bodies containing PHI/PII
  const safe = {
    function: entry.function,
    object: entry.object,
    timestamp: entry.timestamp,
    durationMs: entry.durationMs,
    status: entry.status,
    errorMessage: entry.errorMessage,
  };
  try {
    appendFileSync(CALLS_LOG_PATH, JSON.stringify(safe) + '\n');
  } catch {
    // If we can't write the log file, don't crash the server
    log('warn', 'Failed to write API call log');
  }
}

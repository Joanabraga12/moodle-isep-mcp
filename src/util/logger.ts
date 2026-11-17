import { redact } from './redact.js';

/**
 * Logger that writes ONLY to stderr.
 *
 * With the stdio transport, stdout is the MCP protocol channel: a single stray
 * `console.log` corrupts the JSON-RPC stream and breaks the connection to Claude.
 * ESLint forbids console.log in this repo for the same reason.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

let minLevel: LogLevel = 'info';
let sink: (line: string) => void = (line) => {
  process.stderr.write(line + '\n');
};

export function setLogLevel(level: LogLevel): void {
  minLevel = level;
}

/** Test helper: capture log lines instead of writing to stderr. */
export function setLogSink(fn: (line: string) => void): void {
  sink = fn;
}

function write(level: LogLevel, message: string, data?: Record<string, unknown>): void {
  if (ORDER[level] < ORDER[minLevel]) return;
  const suffix = data === undefined ? '' : ' ' + JSON.stringify(data);
  sink(redact(`${new Date().toISOString()} [${level}] ${message}${suffix}`));
}

export const logger = {
  debug: (msg: string, data?: Record<string, unknown>) => write('debug', msg, data),
  info: (msg: string, data?: Record<string, unknown>) => write('info', msg, data),
  warn: (msg: string, data?: Record<string, unknown>) => write('warn', msg, data),
  error: (msg: string, data?: Record<string, unknown>) => write('error', msg, data),
};

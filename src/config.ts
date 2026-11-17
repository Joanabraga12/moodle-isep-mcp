import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { z } from 'zod';
import { registerSecret } from './util/redact.js';

const expandHome = (p: string): string =>
  p === '~' || p.startsWith('~/') ? resolve(homedir(), p.slice(2)) : resolve(p);

const ConfigSchema = z.object({
  MOODLE_URL: z
    .url({ protocol: /^https$/, error: 'is missing or not an https:// URL' })
    .transform((u) => u.replace(/\/+$/, '')),
  MOODLE_TOKEN: z
    .string({ error: 'is missing — run `npm run get-token`' })
    .trim()
    .min(1, 'is missing — run `npm run get-token`')
    .regex(/^[A-Za-z0-9]+$/, 'has an unexpected format — run `npm run get-token`'),
  MOODLE_DOWNLOAD_DIR: z.string().trim().min(1).default('~/MoodleISEP').transform(expandHome),
  MOODLE_RATE_LIMIT_RPS: z.coerce.number().positive().max(20).default(2),
  MOODLE_CACHE_TTL_S: z.coerce.number().int().nonnegative().default(300),
  MOODLE_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  MOODLE_MAX_FILE_MB: z.coerce.number().positive().default(200),
});

export interface Config {
  moodleUrl: string;
  token: string;
  downloadDir: string;
  rateLimitRps: number;
  cacheTtlMs: number;
  timeoutMs: number;
  maxFileBytes: number;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

/**
 * Validates configuration from environment variables. Throws a ConfigError
 * listing every problem; never includes the token value in the message.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Treat empty strings as "not set" so defaults apply.
  const cleaned = Object.fromEntries(
    Object.entries(env).filter(([k, v]) => k.startsWith('MOODLE_') && v !== ''),
  );
  const parsed = ConfigSchema.safeParse(cleaned);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new ConfigError(`Invalid configuration (check your .env):\n${problems}`);
  }
  const c = parsed.data;
  registerSecret(c.MOODLE_TOKEN);
  return {
    moodleUrl: c.MOODLE_URL,
    token: c.MOODLE_TOKEN,
    downloadDir: c.MOODLE_DOWNLOAD_DIR,
    rateLimitRps: c.MOODLE_RATE_LIMIT_RPS,
    cacheTtlMs: c.MOODLE_CACHE_TTL_S * 1000,
    timeoutMs: c.MOODLE_TIMEOUT_MS,
    maxFileBytes: Math.floor(c.MOODLE_MAX_FILE_MB * 1024 * 1024),
  };
}

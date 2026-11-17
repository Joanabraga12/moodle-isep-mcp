import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.js';
import { clearSecrets, redact } from '../src/util/redact.js';

const TOKEN = 'abcdef0123456789abcdef0123456789';
const base = { MOODLE_URL: 'https://moodle.example.test/', MOODLE_TOKEN: TOKEN };

describe('loadConfig', () => {
  afterEach(() => clearSecrets());

  it('applies defaults and normalises values', () => {
    const c = loadConfig(base);
    expect(c.moodleUrl).toBe('https://moodle.example.test');
    expect(c.downloadDir).toBe(join(homedir(), 'MoodleISEP'));
    expect(c.rateLimitRps).toBe(2);
    expect(c.cacheTtlMs).toBe(300_000);
    expect(c.timeoutMs).toBe(15_000);
    expect(c.maxFileBytes).toBe(200 * 1024 * 1024);
  });

  it('treats empty optional values as unset', () => {
    expect(loadConfig({ ...base, MOODLE_RATE_LIMIT_RPS: '' }).rateLimitRps).toBe(2);
  });

  it('registers the token for redaction', () => {
    loadConfig(base);
    expect(redact(`x ${TOKEN} y`)).toBe('x *** y');
  });

  it('fails clearly when the token is missing', () => {
    expect(() => loadConfig({ MOODLE_URL: base.MOODLE_URL })).toThrow(ConfigError);
    expect(() => loadConfig({ MOODLE_URL: base.MOODLE_URL })).toThrow(/MOODLE_TOKEN/);
  });

  it('rejects non-https URLs', () => {
    expect(() => loadConfig({ ...base, MOODLE_URL: 'http://moodle.example.test' })).toThrow(
      /MOODLE_URL/,
    );
  });

  it('never echoes a malformed token in the error', () => {
    const bad = 'not a token; with spaces';
    try {
      loadConfig({ ...base, MOODLE_TOKEN: bad });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain(bad);
    }
  });
});

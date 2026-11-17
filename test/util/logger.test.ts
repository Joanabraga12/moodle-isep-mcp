import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { logger, setLogLevel, setLogSink } from '../../src/util/logger.js';
import { clearSecrets, registerSecret } from '../../src/util/redact.js';

const TOKEN = 'abcdef0123456789abcdef0123456789';

describe('logger', () => {
  let lines: string[];

  beforeEach(() => {
    lines = [];
    setLogSink((l) => lines.push(l));
    setLogLevel('info');
  });

  afterEach(() => clearSecrets());

  it('redacts the token from messages and data', () => {
    registerSecret(TOKEN);
    logger.error(`request failed ${TOKEN}`, { url: `https://x.test/a?token=${TOKEN}` });
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain(TOKEN);
    expect(lines[0]).toContain('request failed ***');
  });

  it('respects the minimum level', () => {
    logger.debug('hidden');
    logger.info('shown');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('[info] shown');
  });
});

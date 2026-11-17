import { describe, expect, it } from 'vitest';
import {
  TokenRequestError,
  readEnvVar,
  requestToken,
  upsertEnvVar,
} from '../../scripts/get-token.js';
import { json, mockFetch } from '../helpers/mockFetch.js';

const BASE = 'https://moodle.example.test';

describe('requestToken', () => {
  it('posts to login/token.php with the mobile service and returns only the token', async () => {
    const { fetch, requests } = mockFetch([
      () => json({ token: 'abcdef0123456789abcdef0123456789', privatetoken: 'PRIVATE' }),
    ]);
    const token = await requestToken(BASE, '1000001', 'segredo', fetch);
    expect(token).toBe('abcdef0123456789abcdef0123456789');
    const req = requests[0]!;
    expect(req.url).toBe(`${BASE}/login/token.php`);
    expect(req.method).toBe('POST');
    expect(req.body.get('service')).toBe('moodle_mobile_app');
    expect(req.url).not.toContain('segredo');
  });

  it('explains invalidlogin (student number, not email)', async () => {
    const { fetch } = mockFetch([
      () => json({ error: 'Invalid login', errorcode: 'invalidlogin' }),
    ]);
    await expect(requestToken(BASE, 'x@isep.ipp.pt', 'p', fetch)).rejects.toThrow(
      /número de aluno/,
    );
  });

  it('reports other errors without echoing credentials', async () => {
    const { fetch } = mockFetch([() => json({ errorcode: 'servicenotavailable' })]);
    const err = await requestToken(BASE, '1000001', 'segredo', fetch).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TokenRequestError);
    expect((err as Error).message).toContain('servicenotavailable');
    expect((err as Error).message).not.toContain('segredo');
  });

  it('handles network failures', async () => {
    const { fetch } = mockFetch([], () => {
      throw new TypeError('fetch failed');
    });
    await expect(requestToken(BASE, '1', 'p', fetch)).rejects.toThrow(/contactar o Moodle/);
  });

  it('refuses plain http', async () => {
    const { fetch } = mockFetch();
    await expect(requestToken('http://moodle.example.test', '1', 'p', fetch)).rejects.toThrow(
      /https/,
    );
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('.env helpers', () => {
  it('replaces an existing value and keeps other lines', () => {
    const before = '# c\nMOODLE_URL=https://a.test\nMOODLE_TOKEN=\nMOODLE_RATE_LIMIT_RPS=2\n';
    expect(upsertEnvVar(before, 'MOODLE_TOKEN', 'abc')).toBe(
      '# c\nMOODLE_URL=https://a.test\nMOODLE_TOKEN=abc\nMOODLE_RATE_LIMIT_RPS=2\n',
    );
  });

  it('appends when missing', () => {
    expect(upsertEnvVar('A=1', 'MOODLE_TOKEN', 'abc')).toBe('A=1\nMOODLE_TOKEN=abc\n');
    expect(upsertEnvVar('', 'MOODLE_TOKEN', 'abc')).toBe('MOODLE_TOKEN=abc\n');
  });

  it('reads values, treating empty as unset', () => {
    expect(readEnvVar('MOODLE_URL=https://a.test\n', 'MOODLE_URL')).toBe('https://a.test');
    expect(readEnvVar('MOODLE_TOKEN=\n', 'MOODLE_TOKEN')).toBeUndefined();
  });
});

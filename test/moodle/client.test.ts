import { z } from 'zod';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALLOWED_FUNCTIONS, MoodleClient, encodeParams } from '../../src/moodle/client.js';
import {
  FunctionNotAllowedError,
  MoodleApiError,
  MoodleUnavailableError,
  TokenInvalidError,
} from '../../src/moodle/errors.js';
import { SiteInfo } from '../../src/moodle/schemas.js';
import { setLogSink } from '../../src/util/logger.js';
import { clearSecrets, registerSecret } from '../../src/util/redact.js';
import { json, mockFetch } from '../helpers/mockFetch.js';

const TOKEN = 'abcdef0123456789abcdef0123456789';
const BASE = 'https://moodle.example.test';
const siteInfo = { userid: 42, sitename: 'Moodle Fictício', username: '1000001', functions: [] };

function makeClient(
  fetchFn: typeof fetch,
  extra: Partial<ConstructorParameters<typeof MoodleClient>[0]> = {},
) {
  return new MoodleClient({
    baseUrl: BASE,
    token: TOKEN,
    timeoutMs: 1000,
    fetch: fetchFn,
    sleep: () => Promise.resolve(),
    ...extra,
  });
}

async function rejection(p: Promise<unknown>): Promise<Error> {
  try {
    await p;
  } catch (e) {
    return e as Error;
  }
  throw new Error('expected the promise to reject');
}

describe('encodeParams', () => {
  it('encodes arrays and nested objects Moodle-style', () => {
    const form = encodeParams({ courseids: [123, 456], options: [{ name: 'x', value: true }] });
    expect(form.toString()).toBe(
      'courseids%5B0%5D=123&courseids%5B1%5D=456&options%5B0%5D%5Bname%5D=x&options%5B0%5D%5Bvalue%5D=1',
    );
  });
});

describe('MoodleClient.call', () => {
  const logs: string[] = [];
  beforeEach(() => {
    logs.length = 0;
    setLogSink((l) => logs.push(l));
    registerSecret(TOKEN);
  });
  afterEach(() => clearSecrets());

  it('POSTs to the REST endpoint with the token in the body, not the URL', async () => {
    const { fetch, requests } = mockFetch([() => json(siteInfo)]);
    const info = await makeClient(fetch).call('core_webservice_get_site_info', {}, SiteInfo);

    expect(info.userid).toBe(42);
    expect(requests).toHaveLength(1);
    const req = requests[0]!;
    expect(req.method).toBe('POST');
    expect(req.url).toBe(`${BASE}/webservice/rest/server.php`);
    expect(req.url).not.toContain(TOKEN);
    expect(req.body.get('wstoken')).toBe(TOKEN);
    expect(req.body.get('wsfunction')).toBe('core_webservice_get_site_info');
    expect(req.body.get('moodlewsrestformat')).toBe('json');
  });

  it('rejects a function outside the allowlist without making a request', async () => {
    const { fetch } = mockFetch();
    const client = makeClient(fetch);
    for (const fn of [
      'mod_assign_save_submission',
      'tool_mobile_get_autologin_key',
      'core_user_update_users',
      // forum writes and view-logging functions stay blocked
      'mod_forum_add_discussion',
      'mod_forum_add_discussion_post',
      'mod_forum_delete_post',
      'mod_forum_view_forum',
      'mod_forum_view_forum_discussion',
    ]) {
      await expect(client.call(fn, {}, z.unknown())).rejects.toBeInstanceOf(
        FunctionNotAllowedError,
      );
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('allowlist contains only the read-only functions from the spec', () => {
    expect([...ALLOWED_FUNCTIONS].sort()).toEqual([
      'core_calendar_get_action_events_by_timesort',
      'core_course_get_contents',
      'core_enrol_get_users_courses',
      'core_webservice_get_site_info',
      'mod_assign_get_assignments',
      'mod_forum_get_discussion_posts',
      'mod_forum_get_forum_discussions',
      'mod_forum_get_forums_by_courses',
    ]);
  });

  it('converts an HTTP 200 invalidtoken payload into TokenInvalidError', async () => {
    const { fetch } = mockFetch([
      () =>
        json({
          exception: 'moodle_exception',
          errorcode: 'invalidtoken',
          message: 'Invalid token',
        }),
    ]);
    const p = makeClient(fetch).call('core_webservice_get_site_info', {}, SiteInfo);
    await expect(p).rejects.toBeInstanceOf(TokenInvalidError);
    await expect(p).rejects.toThrow(/npm run get-token/);
  });

  it('converts other Moodle errors into MoodleApiError and does not retry them', async () => {
    const { fetch } = mockFetch([
      () => json({ exception: 'x', errorcode: 'nopermissions', message: 'No permission' }),
    ]);
    const p = makeClient(fetch).call('core_course_get_contents', { courseid: 1 }, z.unknown());
    await expect(p).rejects.toMatchObject({ name: 'MoodleApiError', code: 'nopermissions' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('redacts the token if Moodle echoes it in an error message', async () => {
    const { fetch } = mockFetch([
      () => json({ exception: 'x', errorcode: 'weird', message: `bad token ${TOKEN}` }),
    ]);
    const err = await rejection(
      makeClient(fetch).call('core_webservice_get_site_info', {}, SiteInfo),
    );
    expect(err.message).not.toContain(TOKEN);
    expect(err.message).toContain('***');
  });

  it('retries HTTP 5xx with exponential backoff, then succeeds', async () => {
    const sleep = vi.fn(() => Promise.resolve());
    const { fetch } = mockFetch([() => json({}, 503), () => json({}, 502), () => json(siteInfo)]);
    const info = await makeClient(fetch, { sleep }).call(
      'core_webservice_get_site_info',
      {},
      SiteInfo,
    );
    expect(info.userid).toBe(42);
    expect(sleep.mock.calls).toEqual([[500], [1000]]);
  });

  it('gives up after 2 retries on network errors with MoodleUnavailableError', async () => {
    const { fetch } = mockFetch([], () => {
      throw new TypeError(`fetch failed for ${BASE}?wstoken=${TOKEN}`);
    });
    const err = await rejection(
      makeClient(fetch).call('core_webservice_get_site_info', {}, SiteInfo),
    );
    expect(err).toBeInstanceOf(MoodleUnavailableError);
    expect(err.message).not.toContain(TOKEN);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(logs.join('\n')).not.toContain(TOKEN);
  });

  it('reports timeouts as unavailable', async () => {
    const { fetch } = mockFetch([], () => {
      throw new DOMException('timed out', 'TimeoutError');
    });
    await expect(
      makeClient(fetch, { maxRetries: 0 }).call('core_webservice_get_site_info', {}, SiteInfo),
    ).rejects.toThrow(/timeout/);
  });

  it('fails clearly when a required field is missing', async () => {
    const { fetch } = mockFetch([() => json({ sitename: 'x', username: 'y' })]);
    await expect(
      makeClient(fetch).call('core_webservice_get_site_info', {}, SiteInfo),
    ).rejects.toThrow(/userid/);
  });

  it('ignores unknown fields', async () => {
    const { fetch } = mockFetch([() => json({ ...siteInfo, brandnewfield: 1 })]);
    const info = await makeClient(fetch).call('core_webservice_get_site_info', {}, SiteInfo);
    expect(info).not.toHaveProperty('brandnewfield');
  });

  it('rejects non-JSON responses', async () => {
    const { fetch } = mockFetch([() => new Response('<html>', { status: 200 })]);
    await expect(
      makeClient(fetch).call('core_webservice_get_site_info', {}, SiteInfo),
    ).rejects.toBeInstanceOf(MoodleApiError);
  });

  it('waits on the rate limiter before every attempt', async () => {
    const acquire = vi.fn(() => Promise.resolve());
    const { fetch } = mockFetch([() => json({}, 500), () => json(siteInfo)]);
    await makeClient(fetch, { rateLimiter: { acquire } }).call(
      'core_webservice_get_site_info',
      {},
      SiteInfo,
    );
    expect(acquire).toHaveBeenCalledTimes(2);
  });
});

describe('MoodleClient.fetchFile', () => {
  const fileUrl = `${BASE}/webservice/pluginfile.php/99/mod_resource/content/1/aula01.pdf?forcedownload=1`;

  it('appends the token and returns the response', async () => {
    const { fetch, requests } = mockFetch([
      () => new Response('PDF', { headers: { 'content-type': 'application/pdf' } }),
    ]);
    const res = await makeClient(fetch).fetchFile(fileUrl);
    expect(await res.text()).toBe('PDF');
    const url = new URL(requests[0]!.url);
    expect(url.searchParams.get('token')).toBe(TOKEN);
    expect(url.searchParams.get('forcedownload')).toBe('1');
  });

  it('refuses URLs on another host or path, without sending the token', async () => {
    const { fetch } = mockFetch();
    const client = makeClient(fetch);
    for (const bad of [
      'https://evil.example.test/webservice/pluginfile.php/1/a.pdf',
      `${BASE}/pluginfile.php/1/a.pdf`,
      `${BASE}/webservice/rest/server.php`,
      'not a url',
    ]) {
      await expect(client.fetchFile(bad)).rejects.toBeInstanceOf(MoodleApiError);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('returns real .json materials instead of treating them as errors', async () => {
    const material = JSON.stringify({ flight: 'TP123', waypoints: [1, 2, 3] });
    const big = JSON.stringify({ data: 'x'.repeat(200_000) });
    const { fetch } = mockFetch([() => json(JSON.parse(material)), () => json(JSON.parse(big))]);
    const client = makeClient(fetch);
    expect(await (await client.fetchFile(fileUrl)).text()).toBe(material);
    expect(await (await client.fetchFile(fileUrl)).text()).toBe(big);
  });

  it('detects Moodle JSON errors returned by pluginfile.php', async () => {
    const { fetch } = mockFetch([
      () => json({ exception: 'x', errorcode: 'invalidtoken', message: 'Invalid token' }),
    ]);
    await expect(makeClient(fetch).fetchFile(fileUrl)).rejects.toBeInstanceOf(TokenInvalidError);
  });

  it('reports other JSON errors and HTTP errors', async () => {
    const { fetch } = mockFetch([
      () => json({ exception: 'x', errorcode: 'filenotfound', message: '' }),
      () => new Response('nope', { status: 404 }),
    ]);
    const client = makeClient(fetch);
    await expect(client.fetchFile(fileUrl)).rejects.toMatchObject({ code: 'filenotfound' });
    await expect(client.fetchFile(fileUrl)).rejects.toMatchObject({ code: 'http404' });
  });
});

import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MoodleClient } from '../../src/moodle/client.js';
import { TokenInvalidError } from '../../src/moodle/errors.js';
import { FileTooLargeError, downloadFile, mapLimit } from '../../src/sync/downloader.js';
import { json, mockFetch } from '../helpers/mockFetch.js';

const BASE = 'https://moodle.example.test';
const URL_OK = `${BASE}/webservice/pluginfile.php/500/mod_resource/content/1/a.pdf`;

const client = (fetchFn: typeof fetch) =>
  new MoodleClient({
    baseUrl: BASE,
    token: 'abcdef0123456789abcdef0123456789',
    timeoutMs: 1000,
    fetch: fetchFn,
    sleep: () => Promise.resolve(),
  });

/** A response whose body errors after sending some bytes (simulates a dropped connection). */
function brokenResponse(): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('partial'));
      controller.error(new Error('connection reset'));
    },
  });
  return new Response(body, { headers: { 'content-type': 'application/pdf' } });
}

describe('downloadFile', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'moodle-dl-'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('writes the file, creating folders, and sets mtime to timemodified', async () => {
    const { fetch } = mockFetch([
      () => new Response('PDF-DATA', { headers: { 'content-type': 'application/pdf' } }),
    ]);
    const dest = join(dir, 'ARQCP', '01 - Intro', 'a.pdf');
    const bytes = await downloadFile(client(fetch), URL_OK, dest, {
      maxBytes: 1000,
      timemodified: 1_700_000_000,
    });
    expect(bytes).toBe(8);
    expect(await readFile(dest, 'utf8')).toBe('PDF-DATA');
    expect(Math.floor((await stat(dest)).mtimeMs / 1000)).toBe(1_700_000_000);
    expect(await readdir(join(dir, 'ARQCP', '01 - Intro'))).toEqual(['a.pdf']);
  });

  it('leaves no partial file when the connection drops', async () => {
    const { fetch } = mockFetch([() => brokenResponse()]);
    const dest = join(dir, 'a.pdf');
    await expect(downloadFile(client(fetch), URL_OK, dest, { maxBytes: 1000 })).rejects.toThrow(
      'connection reset',
    );
    expect(await readdir(dir)).toEqual([]);
  });

  it('keeps the previous version intact if an update fails', async () => {
    const dest = join(dir, 'a.pdf');
    await writeFile(dest, 'OLD');
    const { fetch } = mockFetch([() => brokenResponse()]);
    await expect(downloadFile(client(fetch), URL_OK, dest, { maxBytes: 1000 })).rejects.toThrow();
    expect(await readFile(dest, 'utf8')).toBe('OLD');
    expect(await readdir(dir)).toEqual(['a.pdf']);
  });

  it('aborts when the stream exceeds the size limit', async () => {
    const { fetch } = mockFetch([
      () => new Response('x'.repeat(50), { headers: { 'content-type': 'application/pdf' } }),
    ]);
    await expect(
      downloadFile(client(fetch), URL_OK, join(dir, 'big.pdf'), { maxBytes: 10 }),
    ).rejects.toBeInstanceOf(FileTooLargeError);
    expect(await readdir(dir)).toEqual([]);
  });

  it('propagates Moodle errors from pluginfile.php without writing anything', async () => {
    const { fetch } = mockFetch([
      () => json({ exception: 'x', errorcode: 'invalidtoken', message: 'Invalid token' }),
    ]);
    await expect(
      downloadFile(client(fetch), URL_OK, join(dir, 'a.pdf'), { maxBytes: 1000 }),
    ).rejects.toBeInstanceOf(TokenInvalidError);
    expect(await readdir(dir)).toEqual([]);
  });

  it('rejects a response without a body', async () => {
    const { fetch } = mockFetch([
      () => new Response(null, { headers: { 'content-type': 'application/pdf' } }),
    ]);
    await expect(
      downloadFile(client(fetch), URL_OK, join(dir, 'a.pdf'), { maxBytes: 1000 }),
    ).rejects.toThrow(/sem conteúdo/);
  });
});

describe('mapLimit', () => {
  it('never runs more than `limit` tasks at once and keeps order', async () => {
    let running = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5], 2, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return n * 10;
    });
    expect(out).toEqual([10, 20, 30, 40, 50]);
    expect(peak).toBe(2);
  });

  it('handles an empty list', async () => {
    expect(await mapLimit([], 2, () => Promise.resolve(1))).toEqual([]);
  });
});

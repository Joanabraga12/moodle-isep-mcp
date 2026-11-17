import { createWriteStream } from 'node:fs';
import { mkdir, rename, unlink, utimes } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable, Transform } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';
import type { MoodleClient } from '../moodle/client.js';
import { MoodleError } from '../moodle/errors.js';
import { tempPathFor } from '../util/atomicWrite.js';

export class FileTooLargeError extends MoodleError {
  override name = 'FileTooLargeError';
  constructor(limitBytes: number) {
    super(`Ficheiro maior do que o limite de ${limitBytes} bytes.`, 'filetoolarge');
  }
}

/** Fails the stream as soon as more than `max` bytes have gone through. */
function byteLimit(max: number): Transform {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      seen += chunk.length;
      if (seen > max) cb(new FileTooLargeError(max));
      else cb(null, chunk);
    },
  });
}

export interface DownloadOptions {
  maxBytes: number;
  /** Unix seconds; sets the local mtime to Moodle's timemodified. */
  timemodified?: number;
}

/**
 * Streams a Moodle file to `dest` atomically: data goes to a temp file in the
 * same directory and is renamed into place only when complete. A failed or
 * interrupted download never leaves a half-written file at `dest`.
 * All network access goes through MoodleClient.fetchFile (allowlisted host,
 * rate limit, token handling).
 */
export async function downloadFile(
  client: MoodleClient,
  fileurl: string,
  dest: string,
  opts: DownloadOptions,
): Promise<number> {
  const res = await client.fetchFile(fileurl);
  if (!res.body) throw new MoodleError('Resposta sem conteúdo.', 'emptybody');
  // Only create folders once Moodle actually answered with a file.
  await mkdir(dirname(dest), { recursive: true });

  const tmp = tempPathFor(dest);
  let bytes = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      bytes += chunk.length;
      cb(null, chunk);
    },
  });
  try {
    await pipeline(
      Readable.fromWeb(res.body as unknown as NodeReadableStream),
      byteLimit(opts.maxBytes),
      counter,
      createWriteStream(tmp, { flags: 'wx' }),
    );
    if (opts.timemodified) {
      const t = new Date(opts.timemodified * 1000);
      await utimes(tmp, t, t);
    }
    await rename(tmp, dest);
    return bytes;
  } catch (e) {
    await unlink(tmp).catch(() => undefined);
    throw e;
  }
}

/** Runs `fn` over `items` with at most `limit` in flight; keeps result order. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i] as T, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

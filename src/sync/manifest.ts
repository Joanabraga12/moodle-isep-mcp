import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { writeFileAtomic } from '../util/atomicWrite.js';

export const MANIFEST_FILE = '.moodle-sync.json';

/*
 * Local sync state. Keyed by courseid:contextid:filepath:filename, never by the
 * file URL (which would carry the token once a download is made).
 */

const Entry = z.object({
  courseid: z.number().int(),
  contextid: z.union([z.number().int(), z.string()]),
  filepath: z.string(),
  filename: z.string(),
  timemodified: z.number().int(),
  filesize: z.number().int(),
  /** Relative to the sync root, with "/" separators. */
  localPath: z.string(),
  syncedAt: z.string(),
  status: z.literal('removido_no_moodle').optional(),
});
export type ManifestEntry = z.infer<typeof Entry>;

const ManifestSchema = z.object({
  version: z.literal(1),
  files: z.record(z.string(), Entry),
});
export type Manifest = z.infer<typeof ManifestSchema>;

export class ManifestError extends Error {
  override name = 'ManifestError';
}

export const emptyManifest = (): Manifest => ({ version: 1, files: {} });

export function manifestKey(
  courseid: number,
  contextid: number | string,
  filepath: string,
  filename: string,
): string {
  return `${courseid}:${contextid}:${filepath}:${filename}`;
}

/** Loads the manifest; a missing file is an empty manifest. A corrupt one is an error (never silently reset). */
export async function loadManifest(root: string): Promise<Manifest> {
  const path = join(root, MANIFEST_FILE);
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return emptyManifest();
    throw e;
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ManifestError(
      `${MANIFEST_FILE} está corrompido (JSON inválido). Remove-o para recomeçar.`,
    );
  }
  const parsed = ManifestSchema.safeParse(json);
  if (!parsed.success) {
    throw new ManifestError(`${MANIFEST_FILE} tem um formato inesperado. Remove-o para recomeçar.`);
  }
  return parsed.data;
}

export async function saveManifest(root: string, manifest: Manifest): Promise<void> {
  await writeFileAtomic(join(root, MANIFEST_FILE), JSON.stringify(manifest, null, 2) + '\n');
}

export type SyncAction = 'novo' | 'atualizado' | null;

/**
 * Decides whether a remote file must be downloaded:
 * not in the manifest or missing locally → 'novo'; timemodified changed → 'atualizado'.
 */
export function decide(
  entry: ManifestEntry | undefined,
  remoteTimemodified: number,
  localExists: boolean,
): SyncAction {
  if (!entry || !localExists) return 'novo';
  if (entry.timemodified !== remoteTimemodified) return 'atualizado';
  return null;
}

/**
 * Marks entries of `courseid` that were not seen in this sync as removed on
 * Moodle. Files are never deleted. Returns the local paths now marked.
 */
export function markRemoved(manifest: Manifest, courseid: number, seen: Set<string>): string[] {
  const removed: string[] = [];
  for (const [key, entry] of Object.entries(manifest.files)) {
    if (entry.courseid !== courseid || seen.has(key)) continue;
    entry.status = 'removido_no_moodle';
    removed.push(entry.localPath);
  }
  return removed.sort();
}

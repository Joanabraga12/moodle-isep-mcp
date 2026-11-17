import { mkdir, stat } from 'node:fs/promises';
import type { MoodleClient } from '../moodle/client.js';
import type { CourseSummary } from '../moodle/courses.js';
import { TokenInvalidError } from '../moodle/errors.js';
import { type MaterialFile, type MaterialModule, fetchMaterials } from '../moodle/materials.js';
import { formatBytes } from '../util/format.js';
import { logger } from '../util/logger.js';
import { redactError } from '../util/redact.js';
import { FileTooLargeError, downloadFile, mapLimit } from './downloader.js';
import {
  type Manifest,
  type ManifestEntry,
  decide,
  loadManifest,
  manifestKey,
  markRemoved,
  saveManifest,
} from './manifest.js';
import {
  courseFolderName,
  filepathSegments,
  safeJoin,
  sanitizeSegment,
  sectionFolderName,
  withSuffix,
} from './paths.js';

export const MAX_CONCURRENT_DOWNLOADS = 2;

export interface SyncOptions {
  root: string;
  maxFileBytes: number;
  dryRun: boolean;
  /** Every visible course, used to name course folders consistently (collisions). */
  allCourses: CourseSummary[];
  now?: () => Date;
  onProgress?: (done: number, total: number, message: string) => void | Promise<void>;
}

export interface SyncSummary {
  pasta: string;
  dry_run: boolean;
  cadeiras: number;
  novos: string[];
  atualizados: string[];
  ignorados: { ficheiro: string; motivo: string }[];
  erros: { item: string; erro: string }[];
  removidos: string[];
  links: number;
}

interface PlannedFile {
  key: string;
  file: MaterialFile;
  module: MaterialModule;
  contextid: number | string;
  localPath: string;
  action: 'novo' | 'atualizado' | null;
}

/** Course folder names, unique case-insensitively; duplicates get " (id)". */
export function assignCourseFolders(courses: CourseSummary[]): Map<number, string> {
  const names = new Map<number, string>();
  const used = new Set<string>();
  for (const c of [...courses].sort((a, b) => a.id - b.id)) {
    let name = courseFolderName(c.shortname);
    if (used.has(name.toLowerCase())) name = `${name} (${c.id})`;
    used.add(name.toLowerCase());
    names.set(c.id, name);
  }
  return names;
}

const toSegments = (localPath: string): string[] => localPath.split('/');

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/**
 * Synchronises the given courses into `root`. Incremental (manifest-driven),
 * never deletes local files, writes the manifest atomically after each course.
 */
export async function syncCourses(
  client: MoodleClient,
  courses: CourseSummary[],
  opts: SyncOptions,
): Promise<SyncSummary> {
  const now = opts.now ?? (() => new Date());
  const summary: SyncSummary = {
    pasta: opts.root,
    dry_run: opts.dryRun,
    cadeiras: courses.length,
    novos: [],
    atualizados: [],
    ignorados: [],
    erros: [],
    removidos: [],
    links: 0,
  };
  const folders = assignCourseFolders(opts.allCourses.length ? opts.allCourses : courses);
  if (!opts.dryRun) await mkdir(opts.root, { recursive: true });
  const manifest = await loadManifest(opts.root);

  for (const [index, course] of courses.entries()) {
    await opts.onProgress?.(index, courses.length, `A sincronizar ${course.shortname}`);
    const courseDir = folders.get(course.id) ?? courseFolderName(course.shortname);
    try {
      await syncOne(client, course, courseDir, manifest, summary, opts, now);
    } catch (e) {
      if (e instanceof TokenInvalidError) {
        if (!opts.dryRun) await saveManifest(opts.root, manifest);
        throw e;
      }
      summary.erros.push({ item: course.shortname, erro: redactError(e) });
      logger.warn('sync failed for course', { course: course.id, error: redactError(e) });
      continue;
    }
    if (!opts.dryRun) await saveManifest(opts.root, manifest);
  }
  await opts.onProgress?.(courses.length, courses.length, 'Concluído');
  return summary;
}

async function syncOne(
  client: MoodleClient,
  course: CourseSummary,
  courseDir: string,
  manifest: Manifest,
  summary: SyncSummary,
  opts: SyncOptions,
  now: () => Date,
): Promise<void> {
  // Fresh data on purpose: the sync never uses the cache.
  const sections = await fetchMaterials(client, course.id);

  // Paths already owned by this course's manifest entries (including files removed
  // on Moodle, which stay on disk) are reserved so they are never overwritten.
  const reserved = new Set(
    Object.values(manifest.files)
      .filter((e) => e.courseid === course.id)
      .map((e) => e.localPath.toLowerCase()),
  );

  const seen = new Set<string>();
  const planned: PlannedFile[] = [];
  const fresh: {
    key: string;
    segments: string[];
    file: MaterialFile;
    module: MaterialModule;
    contextid: number | string;
  }[] = [];

  for (const section of sections) {
    const sectionDir = sectionFolderName(section.numero, section.nome);
    for (const module of section.modulos) {
      if (module.tipo === 'url') summary.links++;
      const contextid = module.contextid ?? `m${module.id}`;
      for (const file of module.ficheiros) {
        const key = manifestKey(course.id, contextid, file.caminho, file.nome);
        seen.add(key);
        const segments = [
          courseDir,
          sectionDir,
          ...(module.tipo === 'folder' ? [sanitizeSegment(module.nome, 'pasta')] : []),
          ...filepathSegments(file.caminho),
          sanitizeSegment(file.nome, 'ficheiro'),
        ];
        const existing = manifest.files[key];
        if (existing) {
          planned.push({
            key,
            file,
            module,
            contextid,
            localPath: existing.localPath,
            action: null,
          });
        } else {
          fresh.push({ key, segments, file, module, contextid });
        }
      }
    }
  }

  // New files: pick a unique path (case-insensitive, as on macOS/Windows).
  for (const f of fresh) {
    const name = f.segments.at(-1) ?? 'ficheiro';
    const dir = f.segments.slice(0, -1);
    let localPath = [...dir, name].join('/');
    for (let n = 1; reserved.has(localPath.toLowerCase()); n++) {
      localPath = [
        ...dir,
        withSuffix(name, n === 1 ? `m${f.module.id}` : `m${f.module.id}-${n}`),
      ].join('/');
    }
    reserved.add(localPath.toLowerCase());
    planned.push({
      key: f.key,
      file: f.file,
      module: f.module,
      contextid: f.contextid,
      localPath,
      action: null,
    });
  }

  // Decide what to download.
  for (const p of planned) {
    const entry = manifest.files[p.key];
    const exists = entry ? await isFile(safeJoin(opts.root, ...toSegments(p.localPath))) : false;
    p.action = decide(entry, p.file.timemodified, exists);
    if (p.action && p.file.tamanho > opts.maxFileBytes) {
      summary.ignorados.push({
        ficheiro: p.localPath,
        motivo: `${formatBytes(p.file.tamanho)}, acima do limite de ${formatBytes(opts.maxFileBytes)}`,
      });
      p.action = null;
    }
    if (entry?.status && !opts.dryRun && !p.action) delete entry.status; // back on Moodle
  }

  const todo = planned.filter((p) => p.action);
  await mapLimit(todo, MAX_CONCURRENT_DOWNLOADS, async (p) => {
    const bucket = p.action === 'novo' ? summary.novos : summary.atualizados;
    if (opts.dryRun) {
      bucket.push(p.localPath);
      return;
    }
    try {
      const dest = safeJoin(opts.root, ...toSegments(p.localPath));
      const bytes = await downloadFile(client, p.file.fileurl, dest, {
        maxBytes: opts.maxFileBytes,
        timemodified: p.file.timemodified,
      });
      const entry: ManifestEntry = {
        courseid: course.id,
        contextid: p.contextid,
        filepath: p.file.caminho,
        filename: p.file.nome,
        timemodified: p.file.timemodified,
        filesize: bytes,
        localPath: p.localPath,
        syncedAt: now().toISOString(),
      };
      manifest.files[p.key] = entry;
      bucket.push(p.localPath);
    } catch (e) {
      if (e instanceof TokenInvalidError) throw e;
      if (e instanceof FileTooLargeError) {
        summary.ignorados.push({
          ficheiro: p.localPath,
          motivo: `maior do que o limite de ${formatBytes(opts.maxFileBytes)} (tamanho declarado: ${formatBytes(p.file.tamanho)})`,
        });
        return;
      }
      summary.erros.push({ item: p.localPath, erro: redactError(e) });
    }
  });

  if (opts.dryRun) {
    // Report what would be marked, without touching the manifest.
    const copy: Manifest = structuredClone(manifest);
    summary.removidos.push(...markRemoved(copy, course.id, seen));
  } else {
    summary.removidos.push(...markRemoved(manifest, course.id, seen));
  }
}

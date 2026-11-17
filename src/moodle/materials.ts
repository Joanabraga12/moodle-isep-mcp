import { TtlCache } from './cache.js';
import type { MoodleClient } from './client.js';
import type { CourseSummary } from './courses.js';
import { CourseContents, type CourseSection } from './schemas.js';

/** Module types whose files are downloadable materials. */
export const FILE_MODULES = new Set(['resource', 'folder']);

export interface MaterialFile {
  nome: string;
  /** Path inside the module, as in Moodle ("/" or "/slides/"). */
  caminho: string;
  tamanho: number;
  mimetype: string | null;
  timemodified: number;
  /** Internal: used by the sync, never returned to the model. */
  fileurl: string;
}

export interface MaterialModule {
  id: number;
  nome: string;
  tipo: string;
  contextid: number | null;
  /** External link, for `url` modules only. */
  url: string | null;
  ficheiros: MaterialFile[];
}

export interface MaterialSection {
  numero: number;
  nome: string;
  modulos: MaterialModule[];
}

/**
 * Turns core_course_get_contents into sections → modules → files.
 * Hidden sections/modules are dropped; files are kept only for resource/folder;
 * url modules keep their external link (listed, never downloaded).
 */
export function normalizeContents(sections: CourseSection[]): MaterialSection[] {
  return sections
    .filter((s) => s.uservisible)
    .map((s) => ({
      numero: s.section,
      nome: s.name.trim() || (s.section === 0 ? 'Geral' : `Secção ${s.section}`),
      modulos: s.modules
        .filter((m) => m.uservisible)
        .map((m) => {
          const ficheiros = FILE_MODULES.has(m.modname)
            ? m.contents
                .filter((c) => c.type === 'file' && c.fileurl)
                .map((c) => ({
                  nome: c.filename,
                  caminho: c.filepath || '/',
                  tamanho: c.filesize,
                  mimetype: c.mimetype ?? null,
                  timemodified: c.timemodified ?? 0,
                  fileurl: c.fileurl ?? '',
                }))
            : [];
          const link =
            m.modname === 'url'
              ? (m.contents.find((c) => c.type === 'url')?.fileurl ?? null)
              : null;
          return {
            id: m.id,
            nome: m.name,
            tipo: m.modname,
            contextid: m.contextid ?? null,
            url: link,
            ficheiros,
          };
        }),
    }));
}

/** Fetches a course's materials without caching (the sync always wants fresh data). */
export async function fetchMaterials(
  client: MoodleClient,
  courseId: number,
): Promise<MaterialSection[]> {
  const raw = await client.call('core_course_get_contents', { courseid: courseId }, CourseContents);
  return normalizeContents(raw);
}

export interface RecentFile {
  nome: string;
  seccao: string;
  modulo: string;
  caminho: string;
  tamanho: number;
  timemodified: number;
}

/** Files with timemodified >= since, newest first. */
export function recentFiles(sections: MaterialSection[], since: number): RecentFile[] {
  const out: RecentFile[] = [];
  for (const s of sections) {
    for (const m of s.modulos) {
      for (const f of m.ficheiros) {
        if (f.timemodified >= since) {
          out.push({
            nome: f.nome,
            seccao: s.nome,
            modulo: m.nome,
            caminho: f.caminho,
            tamanho: f.tamanho,
            timemodified: f.timemodified,
          });
        }
      }
    }
  }
  return out.sort((a, b) => b.timemodified - a.timemodified || a.nome.localeCompare(b.nome, 'pt'));
}

/** Cached access to course materials, shared by listar_materiais and ficheiros_recentes. */
export class MaterialsService {
  private readonly cache: TtlCache<MaterialSection[]>;

  constructor(
    private readonly client: MoodleClient,
    cacheTtlMs: number,
  ) {
    this.cache = new TtlCache(cacheTtlMs);
  }

  get(course: CourseSummary): Promise<MaterialSection[]> {
    return this.cache.getOrLoad(String(course.id), () => fetchMaterials(this.client, course.id));
  }
}

import { TtlCache } from './cache.js';
import type { MoodleClient } from './client.js';
import { MoodleError } from './errors.js';
import { type Course, SiteInfo, UserCourses } from './schemas.js';

export interface CourseSummary {
  id: number;
  shortname: string;
  fullname: string;
}

export class CourseNotFoundError extends MoodleError {
  override name = 'CourseNotFoundError';
  constructor(
    query: string,
    readonly candidates: CourseSummary[],
  ) {
    super(
      `Nenhuma cadeira corresponde a "${query}".` +
        (candidates.length ? ` Mais próximas: ${formatCandidates(candidates)}.` : ''),
      'coursenotfound',
    );
  }
}

export class CourseAmbiguousError extends MoodleError {
  override name = 'CourseAmbiguousError';
  constructor(
    query: string,
    readonly candidates: CourseSummary[],
  ) {
    super(
      `"${query}" corresponde a várias cadeiras: ${formatCandidates(candidates)}. Usa o id ou um nome mais específico.`,
      'courseambiguous',
    );
  }
}

const formatCandidates = (cs: CourseSummary[]): string =>
  cs.map((c) => `${c.shortname} (id ${c.id})`).join(', ');

/** Lowercase, strip accents and collapse whitespace. */
export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** "ARQCP(85515)" → "arqcp" */
const shortBase = (shortname: string): string => normalize(shortname.replace(/\s*\(.*\)\s*$/, ''));

function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row.push(Math.min((prev[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost));
    }
    prev = row;
  }
  return prev[b.length] ?? 0;
}

const summary = (c: CourseSummary): CourseSummary => ({
  id: c.id,
  shortname: c.shortname,
  fullname: c.fullname,
});

/**
 * Resolves user text (id, shortname or part of a name) to exactly one course.
 * Match tiers, first non-empty tier wins: id → exact shortname/fullname →
 * shortname without the "(code)" suffix → substring of shortname/fullname.
 */
export function resolveCourse(query: string, courses: CourseSummary[]): CourseSummary {
  const q = normalize(query);
  if (!q) throw new CourseNotFoundError(query, []);

  const tiers: ((c: CourseSummary) => boolean)[] = [
    (c) => /^\d+$/.test(q) && c.id === Number(q),
    (c) => normalize(c.shortname) === q || normalize(c.fullname) === q,
    (c) => shortBase(c.shortname) === q,
    (c) => normalize(c.shortname).includes(q) || normalize(c.fullname).includes(q),
  ];

  for (const matches of tiers) {
    const [first, ...rest] = courses.filter(matches);
    if (first && rest.length === 0) return summary(first);
    if (first) throw new CourseAmbiguousError(query, [first, ...rest].map(summary));
  }

  const closest = courses
    .map((c) => ({
      c,
      d: Math.min(levenshtein(q, shortBase(c.shortname)), levenshtein(q, normalize(c.fullname))),
    }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 5)
    .map(({ c }) => summary(c));
  throw new CourseNotFoundError(query, closest);
}

/**
 * Course-level data access with caching (site info and course list).
 * Used by every tool that needs to know the user's courses.
 */
export class CourseService {
  private readonly siteCache: TtlCache<SiteInfo>;
  private readonly coursesCache: TtlCache<CourseSummary[]>;

  constructor(
    private readonly client: MoodleClient,
    cacheTtlMs: number,
  ) {
    this.siteCache = new TtlCache(cacheTtlMs);
    this.coursesCache = new TtlCache(cacheTtlMs);
  }

  siteInfo(): Promise<SiteInfo> {
    return this.siteCache.getOrLoad('site', () =>
      this.client.call('core_webservice_get_site_info', {}, SiteInfo),
    );
  }

  /** Courses the user is enrolled in and can see, sorted by shortname. */
  listCourses(): Promise<CourseSummary[]> {
    return this.coursesCache.getOrLoad('courses', async () => {
      const { userid } = await this.siteInfo();
      const courses = await this.client.call(
        'core_enrol_get_users_courses',
        { userid },
        UserCourses,
      );
      return courses
        .filter((c: Course) => c.visible === 1)
        .map(summary)
        .sort((a, b) => a.shortname.localeCompare(b.shortname, 'pt'));
    });
  }

  async resolve(query: string): Promise<CourseSummary> {
    return resolveCourse(query, await this.listCourses());
  }
}

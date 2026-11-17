import { COURSES, SITE_INFO } from '../fixtures/courses.js';
import { json, mockFetch } from './mockFetch.js';

/*
 * In-memory fake of the Moodle endpoints used by the sync: site info, course
 * list, course contents and pluginfile.php downloads. All data is fictional.
 */

export const BASE = 'https://moodle.example.test';

export interface FakeFile {
  ctx: number;
  path: string;
  name: string;
  modified: number;
  size?: number;
  /** Override the served body (e.g. a different size than declared). */
  body?: string;
  /** Serve this HTTP status instead of the file. */
  status?: number;
}

export interface FakeModule {
  id: number;
  name: string;
  modname: string;
  contextid?: number;
  files?: FakeFile[];
  url?: string;
}

export interface FakeSection {
  section: number;
  name: string;
  modules: FakeModule[];
}

const fileUrl = (f: FakeFile): string =>
  `${BASE}/webservice/pluginfile.php/${f.ctx}/mod_resource/content/1${f.path}${encodeURIComponent(f.name)}?forcedownload=1`;

export const bodyOf = (f: FakeFile): string => f.body ?? `${f.name}@${f.modified}`;

export class FakeMoodle {
  courses = new Map<number, FakeSection[]>();
  failCourse = new Set<number>();
  invalidTokenOnDownload = false;
  downloads: string[] = [];

  setCourse(id: number, sections: FakeSection[]): void {
    this.courses.set(id, sections);
  }

  private contents(id: number) {
    return (this.courses.get(id) ?? []).map((s, i) => ({
      id: i + 1,
      name: s.name,
      section: s.section,
      uservisible: true,
      modules: s.modules.map((m) => ({
        id: m.id,
        name: m.name,
        modname: m.modname,
        contextid: m.contextid,
        uservisible: true,
        contents: m.url
          ? [{ type: 'url', filename: m.name, fileurl: m.url, filesize: 0 }]
          : (m.files ?? []).map((f) => ({
              type: 'file',
              filename: f.name,
              filepath: f.path,
              filesize: f.size ?? bodyOf(f).length,
              fileurl: fileUrl(f),
              timemodified: f.modified,
              mimetype: 'application/pdf',
            })),
      })),
    }));
  }

  private findFile(url: URL): FakeFile | undefined {
    for (const sections of this.courses.values()) {
      for (const s of sections) {
        for (const m of s.modules) {
          for (const f of m.files ?? []) {
            if (new URL(fileUrl(f)).pathname === url.pathname) return f;
          }
        }
      }
    }
    return undefined;
  }

  fetch(): ReturnType<typeof mockFetch> {
    return mockFetch([], (req) => {
      const url = new URL(req.url);
      if (url.pathname.startsWith('/webservice/pluginfile.php/')) {
        if (this.invalidTokenOnDownload) {
          return json({ exception: 'x', errorcode: 'invalidtoken', message: 'Invalid token' });
        }
        const f = this.findFile(url);
        if (!f) return new Response('not found', { status: 404 });
        if (f.status) return new Response('error', { status: f.status });
        this.downloads.push(f.name);
        return new Response(bodyOf(f), { headers: { 'content-type': 'application/pdf' } });
      }
      switch (req.body.get('wsfunction')) {
        case 'core_webservice_get_site_info':
          return json(SITE_INFO);
        case 'core_enrol_get_users_courses':
          return json(COURSES);
        case 'core_course_get_contents': {
          const id = Number(req.body.get('courseid'));
          if (this.failCourse.has(id)) {
            return json({ exception: 'x', errorcode: 'nopermissions', message: 'Sem permissão' });
          }
          return json(this.contents(id));
        }
        default:
          throw new Error(`unexpected ${req.body.get('wsfunction')}`);
      }
    });
  }
}

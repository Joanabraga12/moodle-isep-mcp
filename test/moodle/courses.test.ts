import { describe, expect, it } from 'vitest';
import { MoodleClient } from '../../src/moodle/client.js';
import {
  CourseAmbiguousError,
  CourseNotFoundError,
  CourseService,
  normalize,
  resolveCourse,
} from '../../src/moodle/courses.js';
import { COURSES, SITE_INFO } from '../fixtures/courses.js';
import { json, mockFetch } from '../helpers/mockFetch.js';

const visible = COURSES.filter((c) => c.visible === 1);

describe('resolveCourse', () => {
  it('matches by numeric id', () => {
    expect(resolveCourse('102', visible).shortname).toBe('ESINF(85520)');
  });

  it('matches a shortname without the code, case-insensitively', () => {
    expect(resolveCourse('arqcp', visible).id).toBe(101);
    expect(resolveCourse('ARQCP(85515)', visible).id).toBe(101);
  });

  it('matches part of the full name, ignoring accents', () => {
    expect(resolveCourse('fisica', visible).id).toBe(105);
    expect(resolveCourse('Estruturas de Informação', visible).id).toBe(102);
  });

  it('prefers an exact shortname over substring matches', () => {
    const courses = [
      { id: 1, shortname: 'BD', fullname: 'Bases de Dados' },
      { id: 2, shortname: 'BDDAD', fullname: 'Bases de Dados Avançadas' },
    ];
    expect(resolveCourse('bd', courses).id).toBe(1);
  });

  it('throws an ambiguity error listing the candidates', () => {
    let err: unknown;
    try {
      resolveCourse('matematica', visible);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(CourseAmbiguousError);
    const e = err as CourseAmbiguousError;
    expect(e.candidates.map((c) => c.id).sort()).toEqual([107, 108]);
    expect(e.message).toContain('MATCP(85540)');
    expect(e.message).toContain('MATDISC(85541)');
  });

  it('throws not-found with the closest candidates first', () => {
    let err: unknown;
    try {
      resolveCourse('arqpc', visible);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(CourseNotFoundError);
    expect((err as CourseNotFoundError).candidates[0]!.id).toBe(101);
  });

  it('rejects an empty query', () => {
    expect(() => resolveCourse('   ', visible)).toThrow(CourseNotFoundError);
  });

  it('normalize strips accents and case', () => {
    expect(normalize('  Laboratório   ÁGIL ')).toBe('laboratorio agil');
  });
});

describe('CourseService', () => {
  function setup() {
    const { fetch, requests } = mockFetch([], (req) => {
      const fn = req.body.get('wsfunction');
      if (fn === 'core_webservice_get_site_info') return json(SITE_INFO);
      if (fn === 'core_enrol_get_users_courses') return json(COURSES);
      throw new Error(`unexpected ${fn}`);
    });
    const client = new MoodleClient({
      baseUrl: 'https://moodle.example.test',
      token: 'abcdef0123456789abcdef0123456789',
      timeoutMs: 1000,
      fetch,
    });
    return { service: new CourseService(client, 60_000), requests };
  }

  it('uses the userid from site info and hides invisible courses', async () => {
    const { service, requests } = setup();
    const list = await service.listCourses();
    expect(requests[1]!.body.get('userid')).toBe('4242');
    expect(list.map((c) => c.id)).not.toContain(106);
    expect(list).toHaveLength(7);
    expect(list[0]).toEqual({
      id: 101,
      shortname: 'ARQCP(85515)',
      fullname: 'Arquitetura de Computadores',
    });
  });

  it('caches site info and the course list', async () => {
    const { service, requests } = setup();
    await service.listCourses();
    await service.resolve('esinf');
    await service.siteInfo();
    expect(requests).toHaveLength(2);
  });
});

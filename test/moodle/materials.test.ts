import { describe, expect, it } from 'vitest';
import { MoodleClient } from '../../src/moodle/client.js';
import { MaterialsService, normalizeContents, recentFiles } from '../../src/moodle/materials.js';
import { CourseContents } from '../../src/moodle/schemas.js';
import { formatBytes } from '../../src/util/format.js';
import { ARQCP_CONTENTS } from '../fixtures/contents.js';
import { ts } from '../fixtures/deadlines.js';
import { json, mockFetch } from '../helpers/mockFetch.js';

const sections = normalizeContents(CourseContents.parse(ARQCP_CONTENTS));

describe('normalizeContents', () => {
  it('drops hidden sections and modules', () => {
    expect(sections.map((s) => s.nome)).toEqual(['Geral', 'Introdução']);
    expect(sections[1]!.modulos.map((m) => m.nome)).not.toContain('Escondido');
  });

  it('keeps files only for resource/folder, preserving filepath', () => {
    const folder = sections[1]!.modulos.find((m) => m.tipo === 'folder')!;
    expect(folder.ficheiros.map((f) => `${f.caminho}${f.nome}`)).toEqual([
      '/aula01.pdf',
      '/extra/aula02.pdf',
    ]);
    expect(folder.contextid).toBe(501);
    expect(sections[0]!.modulos.find((m) => m.tipo === 'forum')!.ficheiros).toEqual([]);
  });

  it('keeps the external link of url modules without files', () => {
    const url = sections[1]!.modulos.find((m) => m.tipo === 'url')!;
    expect(url.url).toBe('https://example.test/riscv');
    expect(url.ficheiros).toEqual([]);
  });

  it('names untitled sections', () => {
    const raw = CourseContents.parse([{ id: 1, name: ' ', section: 3, modules: [] }]);
    expect(normalizeContents(raw)[0]!.nome).toBe('Secção 3');
  });
});

describe('recentFiles', () => {
  it('returns files modified since a date, newest first', () => {
    const r = recentFiles(sections, ts('2026-09-10T00:00:00Z'));
    expect(r.map((f) => f.nome)).toEqual(['aula02.pdf', 'aula01.pdf']);
    expect(r[0]).toMatchObject({ seccao: 'Introdução', modulo: 'Slides', caminho: '/extra/' });
  });
});

describe('MaterialsService', () => {
  it('caches contents per course', async () => {
    const { fetch, requests } = mockFetch([], () => json(ARQCP_CONTENTS));
    const client = new MoodleClient({
      baseUrl: 'https://moodle.example.test',
      token: 'abcdef0123456789abcdef0123456789',
      timeoutMs: 1000,
      fetch,
    });
    const service = new MaterialsService(client, 60_000);
    const course = { id: 101, shortname: 'ARQCP', fullname: 'Arq' };
    await service.get(course);
    await service.get(course);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.body.get('courseid')).toBe('101');
  });
});

describe('formatBytes', () => {
  it('formats sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(1_500_000)).toBe('1.4 MB');
    expect(formatBytes(250 * 1024 * 1024)).toBe('250 MB');
    expect(formatBytes(3 * 1024 ** 4)).toBe('3072 GB');
  });
});

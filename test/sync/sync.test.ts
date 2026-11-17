import { access, mkdtemp, readFile, readdir, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MoodleClient } from '../../src/moodle/client.js';
import { TokenInvalidError } from '../../src/moodle/errors.js';
import { MANIFEST_FILE, loadManifest } from '../../src/sync/manifest.js';
import { assignCourseFolders, syncCourses } from '../../src/sync/sync.js';
import { BASE, FakeMoodle, type FakeSection } from '../helpers/fakeMoodle.js';

const ARQCP = { id: 101, shortname: 'ARQCP(85515)', fullname: 'Arquitetura de Computadores' };
const ESINF = { id: 102, shortname: 'ESINF(85520)', fullname: 'Estruturas de Informação' };
const ALL = [ARQCP, ESINF];

function arqcpSections(): FakeSection[] {
  return [
    {
      section: 0,
      name: '',
      modules: [
        {
          id: 11,
          name: 'FUC',
          modname: 'resource',
          contextid: 500,
          files: [{ ctx: 500, path: '/', name: 'fuc.pdf', modified: 1000 }],
        },
      ],
    },
    {
      section: 1,
      name: 'Introdução',
      modules: [
        {
          id: 12,
          name: 'Slides',
          modname: 'folder',
          contextid: 501,
          files: [
            { ctx: 501, path: '/', name: 'aula01.pdf', modified: 1000 },
            { ctx: 501, path: '/extra/', name: 'aula02.pdf', modified: 1000 },
          ],
        },
        { id: 13, name: 'Manual', modname: 'url', url: 'https://example.test/manual' },
        { id: 14, name: 'Fórum', modname: 'forum' },
      ],
    },
  ];
}

const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  );

describe('syncCourses', () => {
  let root: string;
  let moodle: FakeMoodle;
  let client: MoodleClient;

  const run = (over: Partial<Parameters<typeof syncCourses>[2]> = {}, courses = [ARQCP]) =>
    syncCourses(client, courses, {
      root,
      maxFileBytes: 1000,
      dryRun: false,
      allCourses: ALL,
      now: () => new Date('2026-11-17T10:00:00Z'),
      ...over,
    });

  beforeEach(async () => {
    root = join(await mkdtemp(join(tmpdir(), 'moodle-sync-')), 'MoodleISEP');
    moodle = new FakeMoodle();
    moodle.setCourse(101, arqcpSections());
    client = new MoodleClient({
      baseUrl: BASE,
      token: 'abcdef0123456789abcdef0123456789',
      timeoutMs: 1000,
      fetch: moodle.fetch().fetch,
      sleep: () => Promise.resolve(),
    });
  });
  afterEach(() => rm(join(root, '..'), { recursive: true, force: true }));

  it('first run downloads everything into the expected layout', async () => {
    const s = await run();
    expect(s.novos.sort()).toEqual([
      'ARQCP/00 - Geral/fuc.pdf',
      'ARQCP/01 - Introdução/Slides/aula01.pdf',
      'ARQCP/01 - Introdução/Slides/extra/aula02.pdf',
    ]);
    expect(s.links).toBe(1);
    expect(
      await readFile(join(root, 'ARQCP/01 - Introdução/Slides/extra/aula02.pdf'), 'utf8'),
    ).toBe('aula02.pdf@1000');
    expect(await exists(join(root, MANIFEST_FILE))).toBe(true);
  });

  it('second run downloads nothing; a changed timemodified downloads only that file', async () => {
    await run();
    moodle.downloads = [];

    const second = await run();
    expect(second.novos).toEqual([]);
    expect(second.atualizados).toEqual([]);
    expect(moodle.downloads).toEqual([]);

    const sections = arqcpSections();
    sections[1]!.modules[0]!.files![0]!.modified = 2000;
    moodle.setCourse(101, sections);
    const third = await run();
    expect(third.atualizados).toEqual(['ARQCP/01 - Introdução/Slides/aula01.pdf']);
    expect(third.novos).toEqual([]);
    expect(moodle.downloads).toEqual(['aula01.pdf']);
    expect(await readFile(join(root, 'ARQCP/01 - Introdução/Slides/aula01.pdf'), 'utf8')).toBe(
      'aula01.pdf@2000',
    );
  });

  it('re-downloads a file that was deleted locally', async () => {
    await run();
    await unlink(join(root, 'ARQCP/00 - Geral/fuc.pdf'));
    const s = await run();
    expect(s.novos).toEqual(['ARQCP/00 - Geral/fuc.pdf']);
  });

  it('marks files removed on Moodle without deleting them, and unmarks if they return', async () => {
    await run();
    const sections = arqcpSections();
    sections[0]!.modules = [];
    moodle.setCourse(101, sections);

    const s = await run();
    expect(s.removidos).toEqual(['ARQCP/00 - Geral/fuc.pdf']);
    expect(await exists(join(root, 'ARQCP/00 - Geral/fuc.pdf'))).toBe(true);
    let m = await loadManifest(root);
    expect(m.files['101:500:/:fuc.pdf']!.status).toBe('removido_no_moodle');

    moodle.setCourse(101, arqcpSections());
    const back = await run();
    expect(back.removidos).toEqual([]);
    m = await loadManifest(root);
    expect(m.files['101:500:/:fuc.pdf']!.status).toBeUndefined();
  });

  it('dry_run reports without writing anything', async () => {
    const s = await run({ dryRun: true });
    expect(s.dry_run).toBe(true);
    expect(s.novos).toHaveLength(3);
    expect(moodle.downloads).toEqual([]);
    expect(await exists(root)).toBe(false);
  });

  it('dry_run reports removals without changing the manifest', async () => {
    await run();
    const sections = arqcpSections();
    sections[0]!.modules = [];
    moodle.setCourse(101, sections);
    const s = await run({ dryRun: true });
    expect(s.removidos).toEqual(['ARQCP/00 - Geral/fuc.pdf']);
    expect((await loadManifest(root)).files['101:500:/:fuc.pdf']!.status).toBeUndefined();
  });

  it('skips files above the size limit, by declared size or while streaming', async () => {
    moodle.setCourse(101, [
      {
        section: 1,
        name: 'Vídeos',
        modules: [
          {
            id: 20,
            name: 'Grande',
            modname: 'resource',
            contextid: 700,
            files: [{ ctx: 700, path: '/', name: 'grande.mp4', modified: 1, size: 5000 }],
          },
          {
            id: 21,
            name: 'Mentiroso',
            modname: 'resource',
            contextid: 701,
            files: [
              {
                ctx: 701,
                path: '/',
                name: 'mente.mp4',
                modified: 1,
                size: 10,
                body: 'x'.repeat(2000),
              },
            ],
          },
        ],
      },
    ]);
    const s = await run();
    expect(s.ignorados.map((i) => i.ficheiro).sort()).toEqual([
      'ARQCP/01 - Vídeos/grande.mp4',
      'ARQCP/01 - Vídeos/mente.mp4',
    ]);
    expect(s.ignorados.find((i) => i.ficheiro.endsWith('grande.mp4'))!.motivo).toContain('4.9 KB');
    expect(moodle.downloads).toEqual(['mente.mp4']); // grande.mp4 never requested
    expect(await readdir(join(root, 'ARQCP/01 - Vídeos')).catch(() => [])).toEqual([]);
  });

  it('gives colliding names a stable suffix', async () => {
    const twin = (id: number, ctx: number) => ({
      id,
      name: `Slides ${id}`,
      modname: 'resource',
      contextid: ctx,
      files: [{ ctx, path: '/', name: 'Slides.pdf', modified: 1 }],
    });
    moodle.setCourse(101, [{ section: 1, name: 'Aulas', modules: [twin(31, 801), twin(32, 802)] }]);
    const first = await run();
    expect(first.novos.sort()).toEqual([
      'ARQCP/01 - Aulas/Slides (m32).pdf',
      'ARQCP/01 - Aulas/Slides.pdf',
    ]);
    // Even if Moodle reorders the modules, local paths stay the same.
    moodle.setCourse(101, [{ section: 1, name: 'Aulas', modules: [twin(32, 802), twin(31, 801)] }]);
    const second = await run();
    expect(second.novos).toEqual([]);
    const m = await loadManifest(root);
    expect(m.files['101:802:/:Slides.pdf']!.localPath).toBe('ARQCP/01 - Aulas/Slides (m32).pdf');
  });

  it('treats names as different even when only case differs (macOS/Windows)', async () => {
    moodle.setCourse(101, [
      {
        section: 1,
        name: 'Aulas',
        modules: [
          {
            id: 41,
            name: 'a',
            modname: 'resource',
            contextid: 901,
            files: [{ ctx: 901, path: '/', name: 'Aula.pdf', modified: 1 }],
          },
          {
            id: 42,
            name: 'b',
            modname: 'resource',
            contextid: 902,
            files: [{ ctx: 902, path: '/', name: 'aula.pdf', modified: 1 }],
          },
        ],
      },
    ]);
    const s = await run();
    expect(s.novos.sort()).toEqual([
      'ARQCP/01 - Aulas/Aula.pdf',
      'ARQCP/01 - Aulas/aula (m42).pdf',
    ]);
  });

  it('keeps hostile names inside the sync folder', async () => {
    moodle.setCourse(101, [
      {
        section: 1,
        name: '../../../evil',
        modules: [
          {
            id: 51,
            name: '../..',
            modname: 'folder',
            contextid: 950,
            files: [{ ctx: 950, path: '/../../', name: '../../passwd', modified: 1 }],
          },
        ],
      },
    ]);
    const s = await run();
    expect(s.erros).toEqual([]);
    expect(s.novos).toEqual(['ARQCP/01 - -..-..-evil/-/_/_/-..-passwd']);
    expect(await exists(join(root, 'ARQCP/01 - -..-..-evil/-/_/_/-..-passwd'))).toBe(true);
    expect(await readdir(join(root, '..'))).toEqual(['MoodleISEP']);
  });

  it('records per-file errors, keeps going, and retries them next time', async () => {
    const sections = arqcpSections();
    sections[0]!.modules[0]!.files![0]!.status = 500;
    moodle.setCourse(101, sections);
    const s = await run();
    expect(s.erros).toHaveLength(1);
    expect(s.erros[0]!.item).toBe('ARQCP/00 - Geral/fuc.pdf');
    expect(s.novos).toHaveLength(2);

    moodle.setCourse(101, arqcpSections());
    const retry = await run();
    expect(retry.novos).toEqual(['ARQCP/00 - Geral/fuc.pdf']);
  });

  it('records course-level errors and continues with the next course', async () => {
    moodle.failCourse.add(101);
    moodle.setCourse(102, [
      {
        section: 1,
        name: 'Sprint',
        modules: [
          {
            id: 61,
            name: 'Enunciado',
            modname: 'resource',
            contextid: 990,
            files: [{ ctx: 990, path: '/', name: 'enunciado.pdf', modified: 1 }],
          },
        ],
      },
    ]);
    const s = await run({}, [ARQCP, ESINF]);
    expect(s.erros).toEqual([
      { item: 'ARQCP(85515)', erro: 'Erro do Moodle em core_course_get_contents: Sem permissão' },
    ]);
    expect(s.novos).toEqual(['ESINF/01 - Sprint/enunciado.pdf']);
  });

  it('stops on an invalid token but keeps the manifest consistent', async () => {
    moodle.invalidTokenOnDownload = true;
    await expect(run()).rejects.toBeInstanceOf(TokenInvalidError);
    const m = await loadManifest(root);
    expect(Object.keys(m.files)).toEqual([]);
    expect(await readdir(root)).toEqual([MANIFEST_FILE]);
  });

  it('reports progress per course', async () => {
    const events: [number, number][] = [];
    await run({ onProgress: (d, t) => void events.push([d, t]) });
    expect(events).toEqual([
      [0, 1],
      [1, 1],
    ]);
  });
});

describe('assignCourseFolders', () => {
  it('disambiguates courses whose folder names collide', () => {
    const names = assignCourseFolders([
      { id: 2, shortname: 'LAPR3(2026)', fullname: '' },
      { id: 1, shortname: 'LAPR3(2025)', fullname: '' },
      { id: 3, shortname: 'lapr3', fullname: '' },
    ]);
    expect(names.get(1)).toBe('LAPR3');
    expect(names.get(2)).toBe('LAPR3 (2)');
    expect(names.get(3)).toBe('lapr3 (3)');
  });
});

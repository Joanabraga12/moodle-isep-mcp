import { describe, expect, it } from 'vitest';
import { ARQCP_CONTENTS, ESINF_CONTENTS } from '../fixtures/contents.js';
import { COURSES, SITE_INFO } from '../fixtures/courses.js';
import { NOW } from '../fixtures/deadlines.js';
import { connect, textOf } from '../helpers/mcp.js';
import { type RecordedRequest, json, mockFetch } from '../helpers/mockFetch.js';

type Contents = (courseId: number) => Response;

function moodle(contents: Contents) {
  return mockFetch([], (req: RecordedRequest) => {
    switch (req.body.get('wsfunction')) {
      case 'core_webservice_get_site_info':
        return json(SITE_INFO);
      case 'core_enrol_get_users_courses':
        return json(COURSES);
      case 'core_course_get_contents':
        return contents(Number(req.body.get('courseid')));
      default:
        throw new Error('unexpected');
    }
  });
}

const byCourse: Contents = (id) =>
  json(id === 101 ? ARQCP_CONTENTS : id === 102 ? ESINF_CONTENTS : []);

interface Out {
  total: number;
  cadeiras: { cadeira: string; ficheiros: { nome: string; data: string }[] }[];
  erros: { cadeira: string; erro: string }[];
}

describe('ficheiros_recentes (via MCP)', () => {
  it('groups recent files by course, most recent course first', async () => {
    const { fetch } = moodle(byCourse);
    const { client } = await connect(fetch, { now: () => NOW });
    const res = await client.callTool({ name: 'ficheiros_recentes', arguments: {} });

    expect(res.isError).toBeFalsy();
    const data = res.structuredContent as unknown as Out;
    expect(data.total).toBe(2);
    expect(data.cadeiras.map((c) => [c.cadeira, c.ficheiros.map((f) => f.nome)])).toEqual([
      ['ESINF(85520)', ['enunciado.pdf']],
      ['ARQCP(85515)', ['aula02.pdf']],
    ]);
    expect(data.cadeiras[1]!.ficheiros[0]!.data).toBe('2026-11-15T09:00:00+00:00');
    expect(textOf(res)).toContain(
      '- aula02.pdf (2.4 MB, dom, 15/11/2026 às 09:00) — Introdução › Slides',
    );
  });

  it('honours the window size', async () => {
    const { fetch } = moodle(byCourse);
    const { client } = await connect(fetch, { now: () => NOW });
    const res = await client.callTool({ name: 'ficheiros_recentes', arguments: { dias: 2 } });
    expect((res.structuredContent as unknown as Out).total).toBe(1); // aula02 (15/11 09:00) falls outside
  });

  it('reuses the listar_materiais cache', async () => {
    const { fetch, requests } = moodle(byCourse);
    const { client } = await connect(fetch, { now: () => NOW });
    await client.callTool({ name: 'listar_materiais', arguments: { cadeira: 'arqcp' } });
    await client.callTool({ name: 'ficheiros_recentes', arguments: {} });
    await client.callTool({ name: 'ficheiros_recentes', arguments: { dias: 30 } });
    const contentCalls = requests.filter(
      (r) => r.body.get('wsfunction') === 'core_course_get_contents',
    );
    expect(contentCalls).toHaveLength(7); // one per visible course, ever
  });

  it('reports per-course failures without losing the rest', async () => {
    const { fetch } = moodle((id) =>
      id === 104
        ? json({ exception: 'x', errorcode: 'nopermissions', message: 'Sem permissão' })
        : byCourse(id),
    );
    const { client } = await connect(fetch, { now: () => NOW });
    const res = await client.callTool({ name: 'ficheiros_recentes', arguments: {} });
    const data = res.structuredContent as unknown as Out;
    expect(res.isError).toBeFalsy();
    expect(data.total).toBe(2);
    expect(data.erros).toEqual([
      {
        cadeira: 'BDDAD(85525)',
        erro: 'Erro do Moodle em core_course_get_contents: Sem permissão',
      },
    ]);
    expect(textOf(res)).toContain('Não foi possível ler: BDDAD(85525)');
  });

  it('fails the whole call on an invalid token', async () => {
    const { fetch } = moodle(() =>
      json({ exception: 'x', errorcode: 'invalidtoken', message: 'Invalid token' }),
    );
    const { client } = await connect(fetch, { now: () => NOW });
    const res = await client.callTool({ name: 'ficheiros_recentes', arguments: {} });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toContain('npm run get-token');
  });

  it('says so when nothing changed', async () => {
    const { fetch } = moodle(() => json([]));
    const { client } = await connect(fetch, { now: () => NOW });
    const res = await client.callTool({ name: 'ficheiros_recentes', arguments: { dias: 3 } });
    expect(textOf(res)).toBe('Nenhum ficheiro novo ou alterado nos últimos 3 dias.');
  });

  it('rejects dias outside 1–60', async () => {
    const { fetch } = moodle(byCourse);
    const { client } = await connect(fetch, { now: () => NOW });
    const res = await client.callTool({ name: 'ficheiros_recentes', arguments: { dias: 61 } });
    expect(res.isError).toBe(true);
  });
});

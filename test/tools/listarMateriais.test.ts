import { describe, expect, it } from 'vitest';
import { ARQCP_CONTENTS } from '../fixtures/contents.js';
import { COURSES, SITE_INFO } from '../fixtures/courses.js';
import { connect, textOf } from '../helpers/mcp.js';
import { json, mockFetch } from '../helpers/mockFetch.js';

function moodle() {
  return mockFetch([], (req) => {
    switch (req.body.get('wsfunction')) {
      case 'core_webservice_get_site_info':
        return json(SITE_INFO);
      case 'core_enrol_get_users_courses':
        return json(COURSES);
      case 'core_course_get_contents':
        return json(ARQCP_CONTENTS);
      default:
        throw new Error('unexpected');
    }
  });
}

describe('listar_materiais (via MCP)', () => {
  it('returns sections → modules → files for the resolved course', async () => {
    const { fetch, requests } = moodle();
    const { client } = await connect(fetch);
    const res = await client.callTool({
      name: 'listar_materiais',
      arguments: { cadeira: 'arqcp' },
    });

    expect(res.isError).toBeFalsy();
    const contentsReq = requests.find(
      (r) => r.body.get('wsfunction') === 'core_course_get_contents',
    );
    expect(contentsReq!.body.get('courseid')).toBe('101');

    const data = res.structuredContent as {
      cadeira: { shortname: string };
      seccoes: {
        nome: string;
        modulos: { nome: string; ficheiros: { nome: string; data: string }[] }[];
      }[];
    };
    expect(data.cadeira.shortname).toBe('ARQCP(85515)');
    const slides = data.seccoes[1]!.modulos.find((m) => m.nome === 'Slides')!;
    expect(slides.ficheiros.map((f) => f.nome)).toEqual(['aula01.pdf', 'aula02.pdf']);
    expect(slides.ficheiros[1]!.data).toBe('2026-11-15T09:00:00+00:00');

    const text = textOf(res);
    expect(text).toContain('## Introdução');
    expect(text).toContain('extra/aula02.pdf (2.4 MB, dom, 15/11/2026 às 09:00)');
    expect(text).toContain('Manual RISC-V [url] → https://example.test/riscv');
  });

  it('never exposes download URLs to the model', async () => {
    const { fetch } = moodle();
    const { client } = await connect(fetch);
    const res = await client.callTool({ name: 'listar_materiais', arguments: { cadeira: '101' } });
    expect(JSON.stringify(res)).not.toContain('pluginfile.php');
    expect(JSON.stringify(res)).not.toContain('fileurl');
  });

  it('reports an unknown course with candidates', async () => {
    const { fetch } = moodle();
    const { client } = await connect(fetch);
    const res = await client.callTool({
      name: 'listar_materiais',
      arguments: { cadeira: 'xyzzy' },
    });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toContain('Nenhuma cadeira corresponde a "xyzzy"');
  });

  it('handles a course without visible materials', async () => {
    const { fetch } = mockFetch([], (req) => {
      const fn = req.body.get('wsfunction');
      if (fn === 'core_webservice_get_site_info') return json(SITE_INFO);
      if (fn === 'core_enrol_get_users_courses') return json(COURSES);
      return json([]);
    });
    const { client } = await connect(fetch);
    const res = await client.callTool({
      name: 'listar_materiais',
      arguments: { cadeira: 'esinf' },
    });
    expect(textOf(res)).toBe('ESINF(85520) não tem materiais visíveis.');
  });
});

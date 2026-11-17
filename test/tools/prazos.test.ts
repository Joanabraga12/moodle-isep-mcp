import { describe, expect, it } from 'vitest';
import { COURSES, SITE_INFO } from '../fixtures/courses.js';
import { ASSIGNMENTS, EVENTS, NOW } from '../fixtures/deadlines.js';
import { connect, textOf } from '../helpers/mcp.js';
import { type RecordedRequest, json, mockFetch } from '../helpers/mockFetch.js';

function moodle() {
  return mockFetch([], (req: RecordedRequest) => {
    switch (req.body.get('wsfunction')) {
      case 'core_webservice_get_site_info':
        return json(SITE_INFO);
      case 'core_enrol_get_users_courses':
        return json(COURSES);
      case 'mod_assign_get_assignments': {
        const ids = [...req.body.entries()]
          .filter(([k]) => k.startsWith('courseids['))
          .map(([, v]) => Number(v));
        return json({ courses: ASSIGNMENTS.courses.filter((c) => ids.includes(c.id)) });
      }
      case 'core_calendar_get_action_events_by_timesort':
        return json({ events: EVENTS });
      default:
        throw new Error('unexpected');
    }
  });
}

describe('prazos (via MCP)', () => {
  it('lists deadlines across all visible courses with Lisbon times', async () => {
    const { fetch, requests } = moodle();
    const { client } = await connect(fetch, { now: () => NOW });
    const res = await client.callTool({ name: 'prazos', arguments: {} });

    expect(res.isError).toBeFalsy();
    const data = res.structuredContent as { prazos: { titulo: string }[]; desde: string };
    expect(data.prazos.map((p) => p.titulo)).toEqual([
      'Mini-teste 2 fecha',
      'Sprint 1',
      'Trabalho Prático 1',
      'Trabalho Prático 1',
    ]);
    expect(data.desde).toBe('2026-11-17T10:00:00+00:00');
    expect(textOf(res)).toContain('4 prazo(s) nos próximos 14 dias');
    expect(textOf(res)).toContain('qua, 18/11/2026 às 23:59 (amanhã às 23:59) · ESINF(85520)');

    // only visible courses are requested
    const assignReq = requests.find(
      (r) => r.body.get('wsfunction') === 'mod_assign_get_assignments',
    )!;
    const ids = [...assignReq.body.entries()]
      .filter(([k]) => k.startsWith('courseids['))
      .map(([, v]) => v);
    expect(ids).not.toContain('106');
    expect([...assignReq.body.keys()].filter((k) => k.startsWith('courseids['))).toHaveLength(7);
  });

  it('filters by cadeira', async () => {
    const { fetch } = moodle();
    const { client } = await connect(fetch, { now: () => NOW });
    const res = await client.callTool({ name: 'prazos', arguments: { cadeira: 'esinf' } });
    const data = res.structuredContent as { prazos: { cadeira: string }[] };
    expect(data.prazos).toHaveLength(1);
    expect(data.prazos[0]!.cadeira).toBe('ESINF(85520)');
    expect(textOf(res)).toContain('em ESINF(85520)');
  });

  it('respects a shorter window', async () => {
    const { fetch } = moodle();
    const { client } = await connect(fetch, { now: () => NOW });
    const res = await client.callTool({ name: 'prazos', arguments: { dias: 1 } });
    const data = res.structuredContent as { prazos: { titulo: string }[] };
    expect(data.prazos.map((p) => p.titulo)).toEqual(['Mini-teste 2 fecha']);
  });

  it('reports an empty window clearly', async () => {
    const { fetch } = mockFetch([], (req) => {
      const fn = req.body.get('wsfunction');
      if (fn === 'core_webservice_get_site_info') return json(SITE_INFO);
      if (fn === 'core_enrol_get_users_courses') return json(COURSES);
      if (fn === 'mod_assign_get_assignments') return json({ courses: [] });
      return json({ events: [] });
    });
    const { client } = await connect(fetch, { now: () => NOW });
    const res = await client.callTool({ name: 'prazos', arguments: { dias: 7 } });
    expect(textOf(res)).toBe('Sem prazos nos próximos 7 dias.');
  });

  it('returns candidates when cadeira is ambiguous', async () => {
    const { fetch } = moodle();
    const { client } = await connect(fetch, { now: () => NOW });
    const res = await client.callTool({ name: 'prazos', arguments: { cadeira: 'matemática' } });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toMatch(/MATCP\(85540\).*MATDISC\(85541\)/);
  });

  it('rejects dias outside 1–90', async () => {
    const { fetch } = moodle();
    const { client } = await connect(fetch, { now: () => NOW });
    const res = await client.callTool({ name: 'prazos', arguments: { dias: 91 } });
    expect(res.isError).toBe(true);
  });
});

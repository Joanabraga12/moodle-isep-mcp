import { describe, expect, it } from 'vitest';
import { MoodleClient } from '../../src/moodle/client.js';
import { fetchActionEvents, mergeDeadlines } from '../../src/moodle/deadlines.js';
import { AssignmentsResponse, CalendarEvent } from '../../src/moodle/schemas.js';
import { COURSES } from '../fixtures/courses.js';
import { ASSIGNMENTS, EVENTS, NOW, ts } from '../fixtures/deadlines.js';
import { json, mockFetch } from '../helpers/mockFetch.js';

const visible = COURSES.filter((c) => c.visible === 1);
const from = ts('2026-11-17T10:00:00Z');
const to = from + 14 * 86_400;
const assignments = AssignmentsResponse.parse(ASSIGNMENTS);
const events = EVENTS.map((e) => CalendarEvent.parse(e));

describe('mergeDeadlines', () => {
  const result = mergeDeadlines(assignments, events, visible, from, to, NOW);

  it('sorts by date and includes due + cutoff dates', () => {
    expect(result.map((d) => [d.cadeira, d.tipo, d.titulo])).toEqual([
      ['ARQCP(85515)', 'teste', 'Mini-teste 2 fecha'],
      ['ESINF(85520)', 'entrega', 'Sprint 1'],
      ['ARQCP(85515)', 'entrega', 'Trabalho Prático 1'],
      ['ARQCP(85515)', 'data limite (cutoff)', 'Trabalho Prático 1'],
    ]);
  });

  it('removes the calendar duplicate of an assignment', () => {
    expect(result.find((d) => d.titulo.includes('é para entregar'))).toBeUndefined();
  });

  it('ignores assignments without a due date, past or out of range', () => {
    const titles = result.map((d) => d.titulo);
    expect(titles).not.toContain('Portefólio');
    expect(titles).not.toContain('Ficha 0');
    expect(titles).not.toContain('Sprint 3');
  });

  it('ignores events from courses that are not visible', () => {
    expect(result.map((d) => d.titulo)).not.toContain('Evento escondido');
  });

  it('does not add a cutoff entry equal to the due date', () => {
    expect(result.filter((d) => d.titulo === 'Sprint 1')).toHaveLength(1);
  });

  it('converts to Europe/Lisbon and fills "falta"', () => {
    const sprint = result.find((d) => d.titulo === 'Sprint 1')!;
    expect(sprint.data).toBe('2026-11-18T23:59:00+00:00');
    expect(sprint.data_legivel).toBe('qua, 18/11/2026 às 23:59');
    expect(sprint.falta).toBe('amanhã às 23:59');
    expect(result[0]!.falta).toBe('hoje às 18:00');
    expect(result[2]!.falta).toBe('em 3 dias');
  });

  it('keeps a non-duplicate assign event (assignment not returned)', () => {
    const orphan = CalendarEvent.parse({
      id: 950,
      name: 'Entrega extra',
      modulename: 'assign',
      instance: 999,
      timesort: ts('2026-11-19T12:00:00Z'),
      courseid: 101,
    });
    const r = mergeDeadlines({ courses: [] }, [orphan], visible, from, to, NOW);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ cadeira: 'ARQCP(85515)', tipo: 'entrega' });
  });
});

describe('fetchActionEvents', () => {
  it('follows pagination with aftereventid until a short page', async () => {
    const page = (start: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: start + i,
        name: `e${start + i}`,
        timesort: from + 60,
        courseid: 101,
      }));
    const { fetch, requests } = mockFetch([
      () => json({ events: page(1, 50), lastid: 50 }),
      () => json({ events: page(51, 3), lastid: 53 }),
    ]);
    const client = new MoodleClient({
      baseUrl: 'https://moodle.example.test',
      token: 'abcdef0123456789abcdef0123456789',
      timeoutMs: 1000,
      fetch,
    });
    const all = await fetchActionEvents(client, from, to);
    expect(all).toHaveLength(53);
    expect(requests[0]!.body.get('aftereventid')).toBeNull();
    expect(requests[0]!.body.get('limitnum')).toBe('50');
    expect(requests[1]!.body.get('aftereventid')).toBe('50');
  });
});

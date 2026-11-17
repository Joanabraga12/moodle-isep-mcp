// Fictional assignments and calendar events.

export const NOW = new Date('2026-11-17T10:00:00Z');
export const ts = (iso: string): number => Math.floor(new Date(iso).getTime() / 1000);

export const ASSIGNMENTS = {
  courses: [
    {
      id: 101,
      shortname: 'ARQCP(85515)',
      fullname: 'Arquitetura de Computadores',
      assignments: [
        // due in 3 days, with a later cutoff
        {
          id: 1,
          cmid: 11,
          course: 101,
          name: 'Trabalho Prático 1',
          duedate: ts('2026-11-20T23:59:00Z'),
          cutoffdate: ts('2026-11-22T23:59:00Z'),
        },
        // no due date → ignored
        { id: 2, cmid: 12, course: 101, name: 'Portefólio', duedate: 0, cutoffdate: 0 },
        // already past → ignored
        {
          id: 3,
          cmid: 13,
          course: 101,
          name: 'Ficha 0',
          duedate: ts('2026-11-10T23:59:00Z'),
          cutoffdate: 0,
        },
      ],
    },
    {
      id: 102,
      shortname: 'ESINF(85520)',
      fullname: 'Estruturas de Informação',
      assignments: [
        // due tomorrow
        {
          id: 4,
          cmid: 14,
          course: 102,
          name: 'Sprint 1',
          duedate: ts('2026-11-18T23:59:00Z'),
          cutoffdate: ts('2026-11-18T23:59:00Z'),
        },
        // outside a 14-day window
        {
          id: 5,
          cmid: 15,
          course: 102,
          name: 'Sprint 3',
          duedate: ts('2027-01-10T23:59:00Z'),
          cutoffdate: 0,
        },
      ],
    },
  ],
};

export const EVENTS = [
  // duplicate of assignment 4 → removed
  {
    id: 900,
    name: 'Sprint 1 é para entregar',
    modulename: 'assign',
    instance: 4,
    eventtype: 'due',
    timesort: ts('2026-11-18T23:59:00Z'),
    course: { id: 102, shortname: 'ESINF(85520)', fullname: 'Estruturas de Informação' },
  },
  // a quiz closing today
  {
    id: 901,
    name: 'Mini-teste 2 fecha',
    modulename: 'quiz',
    instance: 77,
    eventtype: 'close',
    timesort: ts('2026-11-17T18:00:00Z'),
    course: { id: 101, shortname: 'ARQCP(85515)', fullname: 'Arquitetura de Computadores' },
  },
  // event from a course that is not visible → ignored
  {
    id: 902,
    name: 'Evento escondido',
    modulename: 'quiz',
    instance: 78,
    eventtype: 'close',
    timesort: ts('2026-11-19T10:00:00Z'),
    courseid: 106,
  },
];

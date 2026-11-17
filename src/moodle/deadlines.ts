import { formatLisbon, fromUnix, timeLeft, toLisbonIso, toUnix } from '../util/dates.js';
import type { MoodleClient } from './client.js';
import type { CourseSummary } from './courses.js';
import {
  type AssignmentsResponse,
  type CalendarEvent,
  AssignmentsResponse as AssignmentsSchema,
  CalendarEventsResponse,
} from './schemas.js';

export interface Deadline {
  cadeira: string;
  cadeira_id: number;
  titulo: string;
  tipo: string;
  /** ISO 8601 with the Europe/Lisbon offset. */
  data: string;
  /** Human-readable Lisbon date, e.g. "ter, 24/11/2026 às 23:59". */
  data_legivel: string;
  falta: string;
  timestamp: number;
}

const EVENT_PAGE_SIZE = 50; // Moodle's maximum for this function
const MAX_EVENT_PAGES = 20;

const MODULE_TYPES: Record<string, string> = {
  assign: 'entrega',
  quiz: 'teste',
  workshop: 'workshop',
  forum: 'fórum',
  lesson: 'lição',
  choice: 'escolha',
  feedback: 'inquérito',
};

interface RawItem {
  courseId: number;
  title: string;
  type: string;
  time: number;
}

/**
 * Merges assignments and calendar action events into one list in [from, to]
 * (Unix seconds), sorted by date. Pure function: no I/O.
 *
 * - Assignments contribute their duedate and, if set and different, their cutoffdate.
 * - A calendar event for an assignment we already have (modulename = assign,
 *   same instance) is dropped as a duplicate.
 * - Assignments without a due date are ignored.
 */
export function mergeDeadlines(
  assignments: AssignmentsResponse,
  events: CalendarEvent[],
  courses: CourseSummary[],
  from: number,
  to: number,
  now: Date,
): Deadline[] {
  const inRange = (t: number): boolean => t > 0 && t >= from && t <= to;
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const items: RawItem[] = [];
  const knownAssignments = new Set<number>();

  for (const course of assignments.courses) {
    if (!courseById.has(course.id)) continue;
    for (const a of course.assignments) {
      knownAssignments.add(a.id);
      if (inRange(a.duedate)) {
        items.push({ courseId: course.id, title: a.name, type: 'entrega', time: a.duedate });
      }
      if (a.cutoffdate > 0 && a.cutoffdate !== a.duedate && inRange(a.cutoffdate)) {
        items.push({
          courseId: course.id,
          title: a.name,
          type: 'data limite (cutoff)',
          time: a.cutoffdate,
        });
      }
    }
  }

  for (const e of events) {
    if (e.modulename === 'assign' && e.instance != null && knownAssignments.has(e.instance)) {
      continue;
    }
    const courseId = e.course?.id ?? e.courseid;
    if (courseId == null || !courseById.has(courseId) || !inRange(e.timesort)) continue;
    items.push({
      courseId,
      title: e.name,
      type: (e.modulename && MODULE_TYPES[e.modulename]) || e.modulename || 'evento',
      time: e.timesort,
    });
  }

  return items
    .sort((a, b) => a.time - b.time || a.title.localeCompare(b.title, 'pt'))
    .map((i) => {
      const date = fromUnix(i.time);
      const course = courseById.get(i.courseId);
      return {
        cadeira: course?.shortname ?? String(i.courseId),
        cadeira_id: i.courseId,
        titulo: i.title,
        tipo: i.type,
        data: toLisbonIso(date),
        data_legivel: formatLisbon(date),
        falta: timeLeft(date, now),
        timestamp: i.time,
      };
    });
}

/** Fetches every action event in [from, to], following Moodle's pagination. */
export async function fetchActionEvents(
  client: MoodleClient,
  from: number,
  to: number,
): Promise<CalendarEvent[]> {
  const all: CalendarEvent[] = [];
  let after: number | undefined;
  for (let page = 0; page < MAX_EVENT_PAGES; page++) {
    const res = await client.call(
      'core_calendar_get_action_events_by_timesort',
      {
        timesortfrom: from,
        timesortto: to,
        limitnum: EVENT_PAGE_SIZE,
        ...(after !== undefined ? { aftereventid: after } : {}),
      },
      CalendarEventsResponse,
    );
    all.push(...res.events);
    const last = res.events.at(-1)?.id ?? res.lastid ?? undefined;
    if (res.events.length < EVENT_PAGE_SIZE || last === undefined) break;
    after = last;
  }
  return all;
}

/** Deadlines in the next `days` days for the given courses. */
export async function getDeadlines(
  client: MoodleClient,
  courses: CourseSummary[],
  days: number,
  now: Date,
): Promise<{ from: number; to: number; deadlines: Deadline[] }> {
  const from = toUnix(now);
  const to = from + days * 86_400;
  if (courses.length === 0) return { from, to, deadlines: [] };

  const [assignments, events] = await Promise.all([
    client.call(
      'mod_assign_get_assignments',
      { courseids: courses.map((c) => c.id) },
      AssignmentsSchema,
    ),
    fetchActionEvents(client, from, to),
  ]);
  return { from, to, deadlines: mergeDeadlines(assignments, events, courses, from, to, now) };
}

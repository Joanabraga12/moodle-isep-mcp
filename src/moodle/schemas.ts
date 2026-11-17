import { z } from 'zod';

/*
 * Response schemas. z.object() strips unknown keys, so new fields added by
 * Moodle are ignored, while missing required fields fail with a clear error.
 */

/** Error payload Moodle returns with HTTP 200. */
export const MoodleErrorPayload = z.object({
  exception: z.string(),
  errorcode: z.string(),
  message: z.string().default(''),
});

export const SiteInfo = z.object({
  userid: z.number().int(),
  sitename: z.string(),
  username: z.string(),
  functions: z.array(z.object({ name: z.string() })).default([]),
});
export type SiteInfo = z.infer<typeof SiteInfo>;

export const Course = z.object({
  id: z.number().int(),
  shortname: z.string(),
  fullname: z.string(),
  // 1 = visible to students. Absent on some versions, so default to visible.
  visible: z.number().int().default(1),
});
export type Course = z.infer<typeof Course>;

export const UserCourses = z.array(Course);

const CourseRef = z.object({ id: z.number().int(), shortname: z.string(), fullname: z.string() });

export const Assignment = z.object({
  id: z.number().int(),
  cmid: z.number().int(),
  course: z.number().int(),
  name: z.string(),
  // 0 = not set
  duedate: z.number().int().default(0),
  cutoffdate: z.number().int().default(0),
});
export type Assignment = z.infer<typeof Assignment>;

export const AssignmentsResponse = z.object({
  courses: z.array(CourseRef.extend({ assignments: z.array(Assignment).default([]) })),
});
export type AssignmentsResponse = z.infer<typeof AssignmentsResponse>;

export const CalendarEvent = z.object({
  id: z.number().int(),
  name: z.string(),
  modulename: z.string().nullish(),
  instance: z.number().int().nullish(),
  eventtype: z.string().default(''),
  timesort: z.number().int(),
  courseid: z.number().int().nullish(),
  course: CourseRef.nullish(),
});
export type CalendarEvent = z.infer<typeof CalendarEvent>;

export const CalendarEventsResponse = z.object({
  events: z.array(CalendarEvent),
  lastid: z.number().int().nullish(),
});

export const ModuleContent = z.object({
  // 'file' | 'url' | 'content'
  type: z.string(),
  filename: z.string().default(''),
  filepath: z.string().nullish(),
  filesize: z.number().int().default(0),
  fileurl: z.string().nullish(),
  timemodified: z.number().int().nullish(),
  mimetype: z.string().nullish(),
});
export type ModuleContent = z.infer<typeof ModuleContent>;

export const CourseModule = z.object({
  id: z.number().int(),
  name: z.string(),
  modname: z.string(),
  instance: z.number().int().nullish(),
  contextid: z.number().int().nullish(),
  url: z.string().nullish(),
  uservisible: z.boolean().default(true),
  contents: z.array(ModuleContent).default([]),
});
export type CourseModule = z.infer<typeof CourseModule>;

export const CourseSection = z.object({
  id: z.number().int(),
  name: z.string().default(''),
  section: z.number().int().default(0),
  uservisible: z.boolean().default(true),
  modules: z.array(CourseModule).default([]),
});
export type CourseSection = z.infer<typeof CourseSection>;

export const CourseContents = z.array(CourseSection);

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

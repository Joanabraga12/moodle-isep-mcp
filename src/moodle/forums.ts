import { TtlCache } from './cache.js';
import type { MoodleClient } from './client.js';
import type { CourseSummary } from './courses.js';
import {
  DiscussionPostsResponse,
  type Forum,
  type ForumDiscussion,
  ForumDiscussionsResponse,
  type ForumPost,
  ForumsResponse,
} from './schemas.js';

/** Moodle's sort constant: most recent post first. Pinned discussions still come first. */
const SORT_LAST_POST_DESC = 1;
const PAGE_SIZE = 20;
const MAX_PAGES = 5;

export const FORUM_TYPES: Record<string, string> = {
  news: 'avisos',
  general: 'geral',
  qanda: 'perguntas e respostas',
  single: 'discussão única',
  eachuser: 'cada pessoa abre uma discussão',
  blog: 'blog',
};

export const forumType = (type: string): string => FORUM_TYPES[type] ?? type;

/**
 * Discussions with activity at or after `since`, following pagination.
 * The list is sorted by last post, except pinned discussions which Moodle
 * always returns first; we stop at the first old non-pinned discussion.
 */
export async function fetchRecentDiscussions(
  client: MoodleClient,
  forumId: number,
  since: number,
): Promise<ForumDiscussion[]> {
  const out: ForumDiscussion[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { discussions } = await client.call(
      'mod_forum_get_forum_discussions',
      { forumid: forumId, sortorder: SORT_LAST_POST_DESC, page, perpage: PAGE_SIZE },
      ForumDiscussionsResponse,
    );
    let reachedOld = false;
    for (const d of discussions) {
      if (d.timemodified >= since) out.push(d);
      else if (!d.pinned) reachedOld = true;
    }
    if (reachedOld || discussions.length < PAGE_SIZE) break;
  }
  return out;
}

/** Cached, read-only access to forums. Never calls mod_forum_view_* (which log views). */
export class ForumService {
  private readonly forumsCache: TtlCache<Forum[]>;
  private readonly discussionsCache: TtlCache<ForumDiscussion[]>;

  constructor(
    private readonly client: MoodleClient,
    cacheTtlMs: number,
  ) {
    this.forumsCache = new TtlCache(cacheTtlMs);
    this.discussionsCache = new TtlCache(cacheTtlMs);
  }

  /** Forums of the given courses, in course order then by name. */
  async forums(courses: CourseSummary[]): Promise<Forum[]> {
    if (courses.length === 0) return [];
    const ids = courses.map((c) => c.id).sort((a, b) => a - b);
    const forums = await this.forumsCache.getOrLoad(ids.join(','), () =>
      this.client.call('mod_forum_get_forums_by_courses', { courseids: ids }, ForumsResponse),
    );
    const order = new Map(courses.map((c, i) => [c.id, i]));
    return forums
      .filter((f) => order.has(f.course))
      .sort(
        (a, b) =>
          (order.get(a.course) ?? 0) - (order.get(b.course) ?? 0) ||
          a.name.localeCompare(b.name, 'pt'),
      );
  }

  recentDiscussions(forumId: number, since: number, days: number): Promise<ForumDiscussion[]> {
    // Keyed by window size so different "dias" do not share a truncated list.
    return this.discussionsCache.getOrLoad(`${forumId}:${days}`, () =>
      fetchRecentDiscussions(this.client, forumId, since),
    );
  }

  /** Posts of a discussion, oldest first. Not cached: reading a thread should be fresh. */
  async posts(
    discussionId: number,
  ): Promise<{ courseid: number | null; forumid: number | null; posts: ForumPost[] }> {
    const res = await this.client.call(
      'mod_forum_get_discussion_posts',
      { discussionid: discussionId, sortby: 'created', sortdirection: 'ASC' },
      DiscussionPostsResponse,
    );
    return { courseid: res.courseid ?? null, forumid: res.forumid ?? null, posts: res.posts };
  }
}

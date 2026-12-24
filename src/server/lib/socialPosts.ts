import { mean, sortBy } from "remeda";

// What an account's latest posts say about how it publishes, read the same way
// on every network. `dateOf` gives a post's date.

const DAY_MS = 86_400_000;

/** The most posts Instagram and TikTok let an account pin. */
export const MAX_PINNED = 3;

/** NaN for a post without a date, which no comparison counts. */
const timeOf = (date: string | null) => Date.parse(date ?? "");

/**
 * An account's posts newest first, each marked when it is pinned. Instagram
 * and TikTok list the pinned posts before the rest, whatever their date, and
 * no provider says which they are: a post among the first three that is older
 * than a later one is there because it is pinned. `listed` is in the
 * provider's order.
 */
export function newestFirst<Post extends object>(
  listed: Post[],
  dateOf: (post: Post) => string | null,
) {
  const times = listed.map((post) => timeOf(dateOf(post)));
  const posts = listed.map((post, index) => ({
    ...post,
    isPinned:
      index < MAX_PINNED &&
      times.slice(index + 1).some((later) => later > times[index]),
  }));
  // A post without a date goes last.
  return sortBy(posts, [(post) => timeOf(dateOf(post)) || 0, "desc"]);
}

/**
 * How many posts there are and how often the account publishes, over the
 * posts newestFirst returns. A pinned post is out of turn, so it does not say
 * how far back the list goes.
 */
export function summarizePosts<Post extends { isPinned: boolean }>(
  posts: Post[],
  dateOf: (post: Post) => string | null,
) {
  const now = Date.now();
  const isRecent = (time: number) => now - time <= 30 * DAY_MS;
  const timesOf = (some: Post[]) =>
    some
      .map((post) => timeOf(dateOf(post)))
      .filter((time) => Number.isFinite(time));
  const times = timesOf(posts);
  const timesInTurn = timesOf(posts.filter((post) => !post.isPinned));
  const newest = times.at(0);
  const oldest = timesInTurn.at(-1);
  return {
    posts: posts.length,
    pinned: posts.filter((post) => post.isPinned).length,
    newest: newest === undefined ? null : new Date(newest).toISOString(),
    oldest: oldest === undefined ? null : new Date(oldest).toISOString(),
    daysSinceNewest:
      newest === undefined
        ? null
        : Math.max(0, Math.floor((now - newest) / DAY_MS)),
    postsLast30Days: times.filter(isRecent).length,
    // The list ends inside those 30 days, so there may be more.
    postsLast30DaysIsMinimum: timesInTurn.every(isRecent),
  };
}

/**
 * The average of one count over the posts that are not pinned: a pinned post
 * is an old hit, and would hide how the account does now.
 */
export function averageCount<Post extends { isPinned: boolean }>(
  posts: Post[],
  countOf: (post: Post) => number | null,
) {
  const average = mean(
    posts.flatMap((post) => {
      const count = post.isPinned ? null : countOf(post);
      // A hidden like count comes back null or negative.
      return count != null && count >= 0 ? [count] : [];
    }),
  );
  return average === undefined ? null : Math.round(average);
}

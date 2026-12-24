import { firstBy, mean, pick, round, sortBy } from "remeda";
import type {
  SocialPost,
  SocialSnapshot,
} from "../repositories/SocialTrackingRepository";

// What an account's saved readings say about it, worked out when they are
// read. Nothing here guesses: a figure the readings do not cover is null.

const DAY_MS = 86_400_000;
// Readings are a week apart, so one lies this close to any day in the past
// unless a check failed.
const MAX_DAYS_OFF = 4;
const RECENT_POSTS = 12;
const BEST_POSTS = 3;

/**
 * One count of the profile at the last reading and its change since about a
 * week and a month before it, and since the first reading of the range. Null
 * when no reading had it. `snapshots` come oldest first.
 */
export function countHistory(
  snapshots: SocialSnapshot[],
  count: "followers" | "postsCount",
  since: string,
) {
  const readings = snapshots.flatMap(({ capturedOn, [count]: value }) =>
    value === null ? [] : [{ capturedOn, value }],
  );
  const latest = readings.at(-1);
  if (!latest) return null;

  type Counted = typeof latest;
  const daysBack = ({ capturedOn }: Counted) =>
    (Date.parse(latest.capturedOn) - Date.parse(capturedOn)) / DAY_MS;
  const changeSince = (base: Counted | undefined) =>
    base && base !== latest
      ? {
          change: latest.value - base.value,
          since: base.capturedOn,
          days: daysBack(base),
        }
      : null;
  const changeOverAbout = (days: number) => {
    const daysOff = (reading: Counted) => Math.abs(daysBack(reading) - days);
    return changeSince(
      firstBy(
        readings.filter((reading) => daysOff(reading) <= MAX_DAYS_OFF),
        daysOff,
      ),
    );
  };
  return {
    now: latest.value,
    readOn: latest.capturedOn,
    week: changeOverAbout(7),
    month: changeOverAbout(30),
    range: changeSince(
      readings.find(({ capturedOn }) => capturedOn >= since.slice(0, 10)),
    ),
  };
}

type DatedPost = SocialPost & { publishedAt: string };

/**
 * An account's pace, the average figures of its latest posts and the best
 * posts of the range. Null when no reading of the range listed a post.
 * `posts` come newest first.
 */
export function postHistory(posts: SocialPost[], since: string) {
  const dated = posts.flatMap((post): DatedPost[] =>
    post.publishedAt ? [{ ...post, publishedAt: post.publishedAt }] : [],
  );
  const lastRead = firstBy(dated, [(post) => post.lastSeenAt, "desc"]);
  if (!lastRead) return null;

  const lastReadTime = Date.parse(lastRead.lastSeenAt);
  const known = withoutGaps(dated);
  const pace = (from: string) => {
    const oldest = known[known.length - 1].publishedAt;
    const start = from > oldest ? from : oldest;
    const published = known.filter((post) => post.publishedAt > start).length;
    const weeks = (lastReadTime - Date.parse(start)) / (7 * DAY_MS);
    // One known post says nothing about the pace, and neither do a few within
    // a week: two of the same afternoon would read as 15 a week.
    if (weeks < 1 ? published < 4 : published === 0 && start === oldest) {
      return null;
    }
    return {
      perWeek: round(published / weeks, 1),
      posts: published,
      since: start.slice(0, 10),
    };
  };
  const recent = dated.slice(0, RECENT_POSTS);
  const average = (figure: "likes" | "comments" | "plays") => {
    const value = mean(recent.flatMap((post) => post[figure] ?? []));
    return value === undefined ? null : Math.round(value);
  };
  return {
    lastPublishedAt: dated[0].publishedAt,
    // Up to that reading: what was published after it is not known yet.
    daysSinceLastPost: Math.max(
      0,
      Math.floor((lastReadTime - Date.parse(dated[0].publishedAt)) / DAY_MS),
    ),
    pace: {
      last4Weeks: pace(new Date(lastReadTime - 28 * DAY_MS).toISOString()),
      range: pace(since),
    },
    averages: {
      posts: recent.length,
      likes: average("likes"),
      comments: average("comments"),
      plays: average("plays"),
    },
    best: sortBy(
      dated.filter((post) => post.publishedAt >= since),
      [interactions, "desc"],
    )
      .slice(0, BEST_POSTS)
      .map(
        pick([
          "url",
          "kind",
          "publishedAt",
          "text",
          "likes",
          "comments",
          "shares",
          "plays",
        ]),
      ),
  };
}

const interactions = (post: SocialPost) =>
  (post.likes ?? 0) + (post.comments ?? 0) + (post.shares ?? 0);

/**
 * The latest posts with none missing between them. A reading lists only the
 * newest posts, so when it lists none of those known before, others may have
 * been published in between that no reading saw.
 */
function withoutGaps(posts: DatedPost[]) {
  const gap = posts.findIndex((_, index) => {
    const newer = posts[index - 1];
    return (
      newer &&
      posts.slice(index).every((post) => post.lastSeenAt < newer.firstSeenAt)
    );
  });
  return gap === -1 ? posts : posts.slice(0, gap);
}

import { AppError } from "@/server/lib/errors";
import { facebookPageUrl } from "@/server/lib/socialHandles";
import { MAX_PINNED } from "@/server/lib/socialPosts";
import { getTregKey } from "@/server/lib/treg";
import {
  fetchInstagramPosts,
  fetchInstagramProfile,
} from "@/server/lib/tregSocial";
import {
  MAX_FACEBOOK_POSTS,
  MAX_TIKTOK_VIDEOS,
  fetchFacebookPosts,
  fetchInstagramReelPlays,
  fetchTiktokVideos,
} from "@/server/lib/tregSocialPosts";
import {
  SocialTrackingRepository as repo,
  type SocialAccount,
} from "../repositories/SocialTrackingRepository";

const DAY_MS = 86_400_000;
const ACCOUNTS_PER_TICK = 5;
// No account is started past this point. The self-hosted scheduler gives a
// whole tick 150 seconds, and one account can take over a minute.
const TICK_DEADLINE_MS = 60_000;
const MAX_TEXT_LENGTH = 500;

type ListedPost = {
  id: string | null;
  url: string | null;
  kind: string | null;
  publishedAt: string | null;
  text: string | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  plays: number | null;
};

type Reading = {
  followers: number | null;
  postsCount: number | null;
  posts: ListedPost[];
  /** What part of the account could not be read: it is tried again tomorrow. */
  error: string | null;
  /** What the provider left out, not worth paying for the account again. */
  note?: string | null;
};

/** Cron body: read the social accounts whose weekly check has come. */
export async function runScheduledSocialChecks() {
  const apiKey = await getTregKey();
  if (!apiKey) return;
  const deadline = Date.now() + TICK_DEADLINE_MS;
  const due = await repo.listDue(new Date().toISOString(), ACCOUNTS_PER_TICK);
  for (const account of due) {
    if (Date.now() >= deadline) break;
    await checkAccount(apiKey, account);
  }
}

async function checkAccount(apiKey: string, account: SocialAccount) {
  // Tomorrow, before anything is paid for: an overlapping tick finds nothing
  // to pay for again, and a check that fails or is cut short is retried then.
  const claimed = await repo.claimDue(account, {
    nextCheckAt: daysFromNow(1),
    lastError: "The last check has not finished.",
  });
  if (!claimed) return;
  try {
    const reading = await READERS[account.network](apiKey, account.handle);
    await repo.saveReading({
      accountId: account.id,
      readAt: new Date().toISOString(),
      followers: reading.followers,
      postsCount: reading.postsCount,
      posts: postsToSave(reading.posts),
      lastError: reading.error ?? reading.note ?? null,
      nextCheckAt: reading.error ? undefined : daysFromNow(7),
    });
  } catch (error) {
    await repo
      .setLastError(account.id, failureText(error))
      .catch(() => undefined);
  }
}

const daysFromNow = (days: number) =>
  new Date(Date.now() + days * DAY_MS).toISOString();

function failureText(error: unknown): string {
  if (error instanceof AppError) return error.message;
  console.error("[social-tracking] a check failed:", error);
  return "The check failed on this server's side. Its log says why.";
}

const READERS: Record<
  SocialAccount["network"],
  (apiKey: string, handle: string) => Promise<Reading>
> = {
  instagram: readInstagram,
  tiktok: readTiktok,
  facebook: readFacebook,
};

async function readInstagram(
  apiKey: string,
  username: string,
): Promise<Reading> {
  // Before the other two, so a handle that is wrong costs one call, not three.
  const { profile } = await fetchInstagramProfile(apiKey, username);
  if (!profile) {
    throw new AppError(
      "NOT_FOUND",
      `No provider found an Instagram account @${username}. Check the handle, or find it with search_instagram_accounts.`,
    );
  }
  const { followers, postsCount } = profile;
  if (profile.isPrivate) {
    return {
      followers,
      postsCount,
      posts: [],
      error: `@${username} is private, so only its followers can be read. Check the handle.`,
    };
  }

  const [listed, reels] = await Promise.allSettled([
    fetchInstagramPosts(apiKey, username),
    fetchInstagramReelPlays(apiKey, username),
  ]);
  const posts = listed.status === "fulfilled" ? listed.value.posts : [];
  const plays = reels.status === "fulfilled" ? reels.value.plays : null;
  const errors: string[] = [];
  if (listed.status === "rejected") {
    errors.push(`Its posts were not read: ${failureText(listed.reason)}`);
  } else if (posts.length === 0 && postsCount) {
    errors.push(`None of its ${postsCount} posts came back.`);
  }
  if (reels.status === "rejected") {
    errors.push(
      `The plays of its reels were not read: ${failureText(reels.reason)}`,
    );
  }
  return {
    followers,
    postsCount,
    posts: posts.map((post) => ({
      id: post.code,
      url: post.url,
      kind: post.kind,
      publishedAt: post.takenAt,
      text: post.caption,
      likes: post.likes,
      comments: post.comments,
      shares: null,
      plays: plays?.get(post.code ?? "") ?? null,
    })),
    error: errors.join(" ") || null,
    note:
      plays?.size === 0 && posts.some((post) => post.kind === "reel")
        ? "The plays of its reels did not come back."
        : null,
  };
}

async function readTiktok(apiKey: string, username: string): Promise<Reading> {
  const { followers, videos } = await fetchTiktokVideos(apiKey, {
    username,
    // A call costs the same however many it returns.
    limit: MAX_TIKTOK_VIDEOS,
  });
  if (videos.length === 0) {
    throw new AppError(
      "NOT_FOUND",
      `TikTok lists no videos of @${username}. Check the handle: the account does not exist, is private or has published nothing.`,
    );
  }
  return {
    followers,
    postsCount: null,
    posts: videos.map((video) => ({ ...video, kind: "video" })),
    error: null,
  };
}

async function readFacebook(apiKey: string, page: string): Promise<Reading> {
  const { posts } = await fetchFacebookPosts(apiKey, {
    page,
    limit: MAX_FACEBOOK_POSTS,
  });
  if (posts.length === 0) {
    throw new AppError(
      "NOT_FOUND",
      `Facebook lists no public posts on ${facebookPageUrl(page)}. Check the address.`,
    );
  }
  return {
    followers: null,
    postsCount: null,
    posts: posts.map((post) => ({
      ...post,
      kind: null,
      likes: post.reactions,
      plays: null,
    })),
    error: null,
  };
}

/**
 * The posts of one reading as they are saved. A pinned post older than the
 * last one listed is left out: the posts between the two are unknown, and
 * saving it would count that time as time without posts.
 */
function postsToSave(listed: ListedPost[]) {
  const posts = listed.flatMap((post) =>
    post.id
      ? [
          {
            postId: post.id,
            url: post.url,
            kind: post.kind,
            publishedAt: isoTime(post.publishedAt),
            text: post.text?.slice(0, MAX_TEXT_LENGTH) ?? null,
            likes: knownCount(post.likes),
            comments: knownCount(post.comments),
            shares: knownCount(post.shares),
            plays: knownCount(post.plays),
          },
        ]
      : [],
  );
  const oldest = posts.at(-1)?.publishedAt;
  return posts.filter(
    (post, index) =>
      index >= MAX_PINNED ||
      !oldest ||
      !post.publishedAt ||
      post.publishedAt >= oldest,
  );
}

function isoTime(value: string | null): string | null {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/** A hidden like count comes back null or negative. */
const knownCount = (value: number | null) =>
  value !== null && value >= 0 ? value : null;

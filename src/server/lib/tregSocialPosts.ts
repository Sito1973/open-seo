import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import { callTreg } from "@/server/lib/treg";
import {
  count,
  idText,
  recipeAnswer,
  text,
  textList,
} from "@/server/lib/tregFields";

// What a competitor publishes on TikTok and Facebook, and the plays of its
// Instagram reels, from treg's catalog. A call that returns no rows is free.
// Cover and image links expire within hours or days, so none is returned.

/** The most videos, or posts, one call to each tool returns. */
export const MAX_TIKTOK_VIDEOS = 100;
export const MAX_FACEBOOK_POSTS = 20;

/**
 * A TikTok handle from "handle", "@handle" or a profile URL. Handles are 2-24
 * letters, digits, dots and underscores, and never case-sensitive.
 */
export function parseTiktokUsername(input: string): string {
  const trimmed = input.trim();
  const fromUrl =
    /^(?:https?:\/\/)?(?:www\.|m\.)?tiktok\.com\/@([^/?#]+)/i.exec(
      trimmed,
    )?.[1];
  const username = (fromUrl ?? trimmed).replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9._]{2,24}$/.test(username)) {
    throw new AppError(
      "VALIDATION_ERROR",
      `"${trimmed.slice(0, 80)}" is not a TikTok handle. Pass the handle (example.restaurant), with or without @, or the profile URL (https://www.tiktok.com/@example.restaurant).`,
    );
  }
  return username;
}

// First path segments that are Facebook sections, not a page's own name.
const RESERVED_FACEBOOK_PATHS = new Set([
  "events",
  "groups",
  "marketplace",
  "photo",
  "photos",
  "reel",
  "share",
  "story.php",
  "watch",
]);

/**
 * A Facebook page's name in its address, or its numeric id when it has none,
 * from "name", "@name", the id or a page URL
 * (facebook.com/name, /profile.php?id=123, /people/Name/123, /pages/Name/123).
 */
export function parseFacebookPage(input: string): string {
  const trimmed = input.trim();
  const path = /^(?:https?:\/\/)?(?:[\w-]+\.)?facebook\.com\/(.+)$/i.exec(
    trimmed,
  )?.[1];
  const [first, ...rest] = (path ?? trimmed).split(/[/?#]/);
  const id =
    /[?&]id=(\d+)/.exec(path ?? "")?.[1] ??
    (first === "people" || first === "pages" || first === "p"
      ? /(\d{6,})$/.exec(rest.filter(Boolean).slice(0, 2).join("-"))?.[1]
      : undefined);
  const page = id ?? first.replace(/^@/, "").toLowerCase();
  if (
    !/^[a-z0-9.-]{2,75}$/.test(page) ||
    page === "profile.php" ||
    RESERVED_FACEBOOK_PATHS.has(page)
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      `"${trimmed.slice(0, 80)}" is not a Facebook page. Pass the page's URL (https://www.facebook.com/example.restaurant), the name in that URL, or its numeric id. A share link does not say which page it is: open it and copy the page's own address.`,
    );
  }
  return page;
}

export const tiktokProfileUrl = (username: string) =>
  `https://www.tiktok.com/@${username}`;

export const facebookPageUrl = (page: string) =>
  /^\d+$/.test(page)
    ? `https://www.facebook.com/profile.php?id=${page}`
    : `https://www.facebook.com/${page}`;

const tiktokSchema = recipeAnswer(
  z.object({
    post_id: idText,
    url: text,
    description: text,
    created_at: text,
    duration_s: count,
    hashtags: textList,
    author: z.object({ name: text, followers: count }).nullish().catch(null),
    stats: z
      .object({
        plays: count,
        likes: count,
        comments: count,
        shares: count,
        saves: count,
      })
      .nullish()
      .catch(null),
  }),
);

/**
 * A public TikTok account's most recent videos, in TikTok's order: up to three
 * pinned ones first, whatever their date. The account's name and followers
 * come with its videos, so an account without videos has neither.
 */
export async function fetchTiktokVideos(
  apiKey: string,
  input: { username: string; limit: number },
) {
  const { data, charge } = await callTreg(apiKey, {
    tool: "crawl4ai.tiktok.user.videos",
    body: { account: input.username, limit: input.limit },
    schema: tiktokSchema,
  });
  const author = data.rows.find((row) => row.author)?.author;
  return {
    charge,
    name: author?.name ?? null,
    followers: author?.followers ?? null,
    videos: data.rows.map((row) => ({
      id: row.post_id,
      url: row.url,
      publishedAt: row.created_at,
      text: row.description,
      hashtags: row.hashtags,
      durationSeconds: row.duration_s,
      plays: row.stats?.plays ?? null,
      likes: row.stats?.likes ?? null,
      comments: row.stats?.comments ?? null,
      shares: row.stats?.shares ?? null,
      saves: row.stats?.saves ?? null,
    })),
  };
}

const facebookSchema = recipeAnswer(
  z.object({
    id: idText,
    page_id: idText,
    page_name: text,
    posted: text,
    text: text,
    reactions: count,
    comments: count,
    shares: count,
    url: text,
  }),
);

/**
 * A public Facebook page's most recent posts, from the page's first load.
 * `providerNotes` says which page was read.
 */
export async function fetchFacebookPosts(
  apiKey: string,
  input: { page: string; limit: number },
) {
  const { data, charge } = await callTreg(apiKey, {
    tool: "crawl4ai.facebook.user.posts",
    body: { page: facebookPageUrl(input.page), limit: input.limit },
    schema: facebookSchema,
  });
  const named = data.rows.find((row) => row.page_name);
  return {
    charge,
    providerNotes: data.providerNotes,
    name: named?.page_name ?? null,
    pageId: named?.page_id ?? null,
    posts: data.rows.map((row) => ({
      id: row.id,
      url: row.url,
      publishedAt: row.posted,
      text: row.text,
      // Every reaction (like, love, haha...), as Facebook counts them.
      reactions: row.reactions,
      comments: row.comments,
      shares: row.shares,
    })),
  };
}

const reelsSchema = recipeAnswer(z.object({ code: text, plays: count }));

/**
 * The plays of a public Instagram account's most recent reels (up to 12), by
 * the reel's code: the posts read does not carry them.
 */
export async function fetchInstagramReelPlays(
  apiKey: string,
  username: string,
) {
  const { data, charge } = await callTreg(apiKey, {
    tool: "crawl4ai.instagram.user.reels",
    body: { username, limit: 12 },
    schema: reelsSchema,
  });
  return {
    charge,
    plays: new Map(
      data.rows.flatMap((row) =>
        row.code && row.plays != null ? [[row.code, row.plays] as const] : [],
      ),
    ),
  };
}

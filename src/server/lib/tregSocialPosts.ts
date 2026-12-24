import { z } from "zod";
import { facebookPageUrl } from "@/server/lib/socialHandles";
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

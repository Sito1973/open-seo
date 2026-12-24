import { z } from "zod";
import {
  facebookPageUrl,
  parseFacebookPage,
  parseTiktokUsername,
  tiktokProfileUrl,
} from "@/server/lib/socialHandles";
import {
  MAX_PINNED,
  averageCount,
  newestFirst,
  summarizePosts,
} from "@/server/lib/socialPosts";
import {
  MAX_FACEBOOK_POSTS,
  MAX_TIKTOK_VIDEOS,
  fetchFacebookPosts,
  fetchTiktokVideos,
} from "@/server/lib/tregSocialPosts";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { looseObjectOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import { formatMcpCell, formatMcpTable } from "@/server/mcp/table";
import {
  POSTS_NOTE,
  TREG_ANNOTATIONS,
  TREG_COST_NOTE,
  UNTRUSTED_TEXT_NOTE,
  accountText,
  countText,
  postsLine,
  requireTregKey,
  tregAnswer,
  tregOutputFields,
} from "@/server/mcp/tools/treg-shared";

// What a competitor publishes on TikTok and Facebook, read live through treg:
// OpenSEO has no other source for it. See treg-shared.ts for where these tools
// run.

const DEFAULT_TIKTOK_VIDEOS = 20;

const tiktokInputSchema = {
  projectId: projectIdSchema,
  username: z
    .string()
    .min(1)
    .max(200)
    .describe(
      "The account's TikTok handle, with or without @, or its profile URL: elasador.co. Not a business name: no tool searches TikTok, but a business's website or Instagram bio usually links its account.",
    ),
  limit: z
    .number()
    .int()
    // Fewer could all be pinned, and pass for the newest.
    .min(MAX_PINNED + 1)
    .max(MAX_TIKTOK_VIDEOS)
    .optional()
    .describe(
      `Videos to return, ${MAX_PINNED + 1} to ${MAX_TIKTOK_VIDEOS}, counting up to ${MAX_PINNED} pinned ones. Default ${DEFAULT_TIKTOK_VIDEOS}. The price does not depend on it.`,
    ),
} as const;

export const getTiktokVideosTool = {
  name: "get_tiktok_videos",
  config: {
    title: "Get TikTok videos",
    description: `Lists a public TikTok account's most recent videos live through treg: date, text, hashtags, plays, likes, comments, shares, saves, length and link, with the account's name and followers. ${POSTS_NOTE} TikTok rounds large counts. A private account, or one with no videos, returns none. ${UNTRUSTED_TEXT_NOTE} About $0.001 a call, and free when it returns no videos. ${TREG_COST_NOTE}`,
    inputSchema: tiktokInputSchema,
    outputSchema: z.looseObject({
      ...tregOutputFields,
      username: z.string(),
      url: z.string(),
      name: z.string().nullable(),
      followers: z.number().nullable(),
      summary: looseObjectOutputSchema,
      videos: z.array(looseObjectOutputSchema),
    }),
    annotations: TREG_ANNOTATIONS,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof tiktokInputSchema>>, context) => {
      const apiKey = await requireTregKey();
      const username = parseTiktokUsername(args.username);
      const listed = await fetchTiktokVideos(apiKey, {
        username,
        limit: args.limit ?? DEFAULT_TIKTOK_VIDEOS,
      });
      const videos = newestFirst(listed.videos, (video) => video.publishedAt);
      const summary = {
        ...summarizePosts(videos, (video) => video.publishedAt),
        averagePlays: averageCount(videos, (video) => video.plays),
        averageLikes: averageCount(videos, (video) => video.likes),
        averageComments: averageCount(videos, (video) => video.comments),
        averageShares: averageCount(videos, (video) => video.shares),
      };
      const { fields, notes } = tregAnswer(
        listed.charge,
        "Source: public TikTok data through treg (treg.to), fetched live for this call.",
      );

      const lines =
        videos.length === 0
          ? [
              `No videos returned for @${username}: the account has none, is private, or could not be read. Check the handle.`,
            ]
          : [
              postsLine(summary, {
                noun: "video",
                account: `@${username} (${formatMcpCell(listed.name)}, ${countText(listed.followers)} followers)`,
                averages: {
                  plays: summary.averagePlays,
                  likes: summary.averageLikes,
                  comments: summary.averageComments,
                  shares: summary.averageShares,
                },
              }),
              formatMcpTable(videos, [
                {
                  header: "date",
                  value: (row) => row.publishedAt?.slice(0, 10),
                },
                { header: "pinned", value: (row) => row.isPinned },
                { header: "plays", value: (row) => row.plays },
                { header: "likes", value: (row) => row.likes },
                { header: "comments", value: (row) => row.comments },
                { header: "shares", value: (row) => row.shares },
                { header: "saves", value: (row) => row.saves },
                { header: "seconds", value: (row) => row.durationSeconds },
                { header: "url", value: (row) => row.url },
                {
                  header: "text",
                  value: (row) => row.text,
                  format: accountText(160),
                },
              ]),
            ];

      return mcpResponse({
        text: [...lines, ...notes].join("\n"),
        meta: buildProjectMeta(context, args.projectId),
        structuredContent: {
          ...fields,
          username,
          url: tiktokProfileUrl(username),
          name: listed.name,
          followers: listed.followers,
          summary,
          videos,
        },
      });
    },
  ),
};

const facebookInputSchema = {
  projectId: projectIdSchema,
  page: z
    .string()
    .min(1)
    .max(300)
    .describe(
      "The Facebook page: its URL (https://www.facebook.com/elasador.co), the name in that URL, or its numeric ID. Not a business name.",
    ),
} as const;

export const getFacebookPostsTool = {
  name: "get_facebook_posts",
  config: {
    title: "Get Facebook posts",
    description: `Lists a public Facebook page's most recent posts live through treg, up to ${MAX_FACEBOOK_POSTS}: date, text, reactions, comments, shares and link. ${POSTS_NOTE} It reads what the page shows a visitor without an account, which can be fewer posts than ${MAX_FACEBOOK_POSTS}, or none; providerNotes says which page was read. get_meta_ad_library_ads lists the ads the page runs. ${UNTRUSTED_TEXT_NOTE} About $0.001 a call, and free when it returns no posts. ${TREG_COST_NOTE}`,
    inputSchema: facebookInputSchema,
    outputSchema: z.looseObject({
      ...tregOutputFields,
      page: z.string(),
      url: z.string(),
      name: z.string().nullable(),
      pageId: z.string().nullable(),
      providerNotes: z.array(z.string()),
      summary: looseObjectOutputSchema,
      posts: z.array(looseObjectOutputSchema),
    }),
    annotations: TREG_ANNOTATIONS,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof facebookInputSchema>>, context) => {
      const apiKey = await requireTregKey();
      const page = parseFacebookPage(args.page);
      const url = facebookPageUrl(page);
      const listed = await fetchFacebookPosts(apiKey, {
        page,
        limit: MAX_FACEBOOK_POSTS,
      });
      const posts = newestFirst(listed.posts, (post) => post.publishedAt);
      const summary = {
        ...summarizePosts(posts, (post) => post.publishedAt),
        averageReactions: averageCount(posts, (post) => post.reactions),
        averageComments: averageCount(posts, (post) => post.comments),
        averageShares: averageCount(posts, (post) => post.shares),
      };
      const { fields, notes } = tregAnswer(
        listed.charge,
        "Source: public Facebook data through treg (treg.to), fetched live for this call.",
      );

      const noteLines = listed.providerNotes.map(
        (note) => `Provider note: ${note}`,
      );
      const lines =
        posts.length === 0
          ? [
              `No posts returned for ${url}: the page has none a visitor without an account can see, or could not be read. Check the address.`,
              ...noteLines,
            ]
          : [
              postsLine(summary, {
                noun: "post",
                account: `the Facebook page ${formatMcpCell(listed.name)} (${url})`,
                averages: {
                  reactions: summary.averageReactions,
                  comments: summary.averageComments,
                  shares: summary.averageShares,
                },
              }),
              ...noteLines,
              formatMcpTable(posts, [
                {
                  header: "date",
                  value: (row) => row.publishedAt?.slice(0, 10),
                },
                { header: "pinned", value: (row) => row.isPinned },
                { header: "reactions", value: (row) => row.reactions },
                { header: "comments", value: (row) => row.comments },
                { header: "shares", value: (row) => row.shares },
                { header: "url", value: (row) => row.url },
                {
                  header: "text",
                  value: (row) => row.text,
                  format: accountText(160),
                },
              ]),
            ];

      return mcpResponse({
        text: [...lines, ...notes].join("\n"),
        meta: buildProjectMeta(context, args.projectId),
        structuredContent: {
          ...fields,
          page,
          url,
          name: listed.name,
          pageId: listed.pageId,
          providerNotes: listed.providerNotes,
          summary,
          posts,
        },
      });
    },
  ),
};

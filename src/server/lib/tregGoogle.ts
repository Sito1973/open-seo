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

// What Google Maps shows of any business and Google's own APIs give only to
// its owner: the posts it publishes, and its newest reviews with the owner's
// replies. From treg's catalog, read into DataForSEO's field names, which
// get_business_updates and get_business_reviews return.

/** The most reviews one call returns. */
export const MAX_GOOGLE_REVIEWS = 100;

/**
 * The id Google Maps itself uses for a place (0x…:0x…), which the posts tool
 * asks for. A ChIJ place ID is that id in base64url: three fixed bytes, which
 * read "ChIJ", then the first half, 0x11 and the second half, each half 8
 * bytes with the lowest first.
 */
function mapsDataId(placeId: string | undefined): string {
  const bytes = Buffer.from(placeId ?? "", "base64url");
  if (
    !placeId?.startsWith("ChIJ") ||
    bytes.length !== 20 ||
    bytes[11] !== 0x11
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Another business's posts are found by its ChIJ place ID only: pass placeId, the place_id (ChIJ...) of its search_local_businesses or get_local_serp_results row.",
    );
  }
  const half = (offset: number) =>
    `0x${bytes.readBigUInt64LE(offset).toString(16)}`;
  return `${half(3)}:${half(12)}`;
}

const postsPageSchema = z.object({
  search_metadata: z.object({ status: text }).nullish().catch(null),
  posts: z.array(z.record(z.string(), z.unknown())).nullish(),
  pagination: z.object({ next_page_token: text }).nullish().catch(null),
});

// The provider copies SerpApi's google_maps_posts and does not document a
// post's own fields, so these are SerpApi's names.
const postSchema = z.object({
  source: text,
  title: text,
  description: text,
  post_link: text,
  link: text,
  online_link: text,
  online_link_text: text,
  thumbnails: textList,
  from: text,
  to: text,
  posted_at: text,
  posted_at_text: text,
});

function toPostRow(raw: Record<string, unknown>) {
  const post = postSchema.parse(raw);
  const button = post.online_link ?? post.link;
  return {
    author: post.source,
    post_date: post.posted_at ?? post.posted_at_text,
    post_text:
      [post.title, post.description].filter(Boolean).join("\n") || null,
    url: post.post_link,
    images_url: post.thumbnails[0] ?? null,
    links: button ? [{ title: post.online_link_text, url: button }] : [],
    // The dates of an offer or an event.
    starts_at: post.from,
    ends_at: post.to,
  };
}

/** One page of posts. An empty one is the last. */
async function fetchPostsPage(apiKey: string, query: Record<string, string>) {
  const { data, charge } = await callTreg(apiKey, {
    tool: "litescrape.google.maps.posts",
    query,
    schema: postsPageSchema,
  });
  const raw = data.posts ?? [];
  if (raw.length === 0) {
    // A business without posts is a successful answer without the posts key.
    const status = data.search_metadata?.status;
    if (status !== "Success") {
      throw new AppError(
        "UPSTREAM_UNAVAILABLE",
        `treg's provider sent no posts and did not say its search worked (status: ${status ?? "none"}), so this business may still have some.`,
      );
    }
    return { posts: [], charge, nextPage: null };
  }
  const posts = raw.map(toPostRow);
  if (
    !posts.some(
      (post) =>
        post.post_text || post.post_date || post.url || post.links.length > 0,
    )
  ) {
    const names = new Set(raw.flatMap((post) => Object.keys(post)));
    throw new AppError(
      "UPSTREAM_UNAVAILABLE",
      `treg returned ${raw.length} posts of this business in a format OpenSEO does not know: none has a text, a date or a link it can read. Fields received: ${[...names].join(", ")}. postSchema in src/server/lib/tregGoogle.ts has to name them.`,
    );
  }
  return { posts, charge, nextPage: data.pagination?.next_page_token ?? null };
}

/**
 * The posts a business published on its Google listing, in Google's order,
 * read page by page up to `limit`. When a page after the first fails, the
 * posts already paid for are returned and `stopped` says why.
 */
export async function fetchGooglePosts(
  apiKey: string,
  input: {
    placeId: string | undefined;
    languageCode: string;
    countryCode: string;
    limit: number;
  },
) {
  const query = {
    data_id: mapsDataId(input.placeId),
    hl: input.languageCode,
    gl: input.countryCode,
  };
  let page = await fetchPostsPage(apiKey, query);
  const posts = [...page.posts];
  let { chargedUsd } = page.charge;
  let stopped: string | null = null;
  while (page.nextPage && posts.length < input.limit) {
    try {
      page = await fetchPostsPage(apiKey, {
        ...query,
        next_page_token: page.nextPage,
      });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      stopped = error.message;
      break;
    }
    posts.push(...page.posts);
    chargedUsd += page.charge.chargedUsd;
  }
  return {
    posts: posts.slice(0, input.limit),
    stopped,
    charge: { ...page.charge, chargedUsd },
  };
}

const reviewsSchema = recipeAnswer(
  z.object({
    review_id: idText,
    rating: count,
    text: text,
    date: text,
    url: text,
    // The provider documents an object, and treg's example shows bare text.
    author: z.union([
      z.object({ name: text, url: text, reviews: count }),
      text.transform((name) => ({ name, url: null, reviews: null })),
    ]),
    // The same two shapes, and no other: a reply it cannot read must not count
    // as no reply.
    owner_reply: z
      .union([
        z.object({ text: z.string(), date: text }),
        z.string().transform((reply) => ({ text: reply, date: null })),
      ])
      .nullish(),
  }),
);

/**
 * A business's reviews with the owner's replies. Past the first few reviews a
 * reply has no date. A call that finds no reviews is free.
 */
export async function fetchGoogleReviews(
  apiKey: string,
  input: { placeId: string; sort: "newest" | "relevant"; limit: number },
) {
  const { data, charge } = await callTreg(apiKey, {
    tool: "crawl4ai.google.maps.reviews",
    body: { place: input.placeId, sort: input.sort, limit: input.limit },
    schema: reviewsSchema,
  });
  return {
    charge,
    providerNotes: data.providerNotes,
    reviews: data.rows.map((row) => ({
      timestamp: row.date,
      rating: { value: row.rating },
      review_text: row.text,
      profile_name: row.author.name,
      profile_url: row.author.url,
      // How many reviews the author has written.
      reviews_count: row.author.reviews,
      owner_answer: row.owner_reply?.text ?? null,
      owner_timestamp: row.owner_reply?.date ?? null,
      review_id: row.review_id,
      review_url: row.url,
    })),
  };
}

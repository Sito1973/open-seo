import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getInstagramPostsTool } from "./instagram-tools";
import {
  getFacebookPostsTool,
  getTiktokVideosTool,
} from "./tiktok-facebook-tools";
import { makeToolContext, textContent } from "./tool-test-support";
import {
  answerWith,
  daysAgo,
  sentRequests,
  setUpTregInstall,
  tregResponse,
} from "./treg-test-support";

// The three tools that list an account's posts: the order, the pinned posts
// and the averages, and the second call that reads Instagram's reel plays.
// instagram-tools.test.ts covers what every treg tool shares: the cost
// ceiling, the monthly budget, the refusals and the attached images.

const mocks = vi.hoisted(() => ({
  getProjectForOrganization: vi.fn(),
  reserveCalls: vi.fn(),
  adjustCalls: vi.fn(),
  fetch: vi.fn<typeof fetch>(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: {
    getProjectForOrganization: mocks.getProjectForOrganization,
  },
}));
vi.mock(
  "@/server/features/google-places/repositories/GooglePlacesUsageRepository",
  () => ({
    GooglePlacesUsageRepository: {
      reserveCalls: mocks.reserveCalls,
      adjustCalls: mocks.adjustCalls,
    },
  }),
);

const toolContext = makeToolContext();
const account = { projectId: "project_1", username: "elasador.co" };
const INSTAGRAM_URL = "https://treg.to/call/treg.instagram.user.posts";
const REELS_URL = "https://treg.to/call/crawl4ai.instagram.user.reels";
const TIKTOK_URL = "https://treg.to/call/crawl4ai.tiktok.user.videos";
const FACEBOOK_URL = "https://treg.to/call/crawl4ai.facebook.user.posts";

const instagramPosts = (posts: Array<Record<string, unknown>>) => () =>
  tregResponse({ output: { posts } }, 870);

beforeEach(() => setUpTregInstall(mocks));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("moves pinned posts to their place by date and leaves them out of the averages", async () => {
  const newestImage = "https://scontent.cdninstagram.com/newest.jpg";
  answerWith(mocks.fetch, {
    // As Instagram lists them: the pinned posts first, whatever their date.
    [INSTAGRAM_URL]: instagramPosts([
      {
        code: "pinned-1",
        likes: 9000,
        taken_at: daysAgo(900),
        image: "https://scontent.cdninstagram.com/pinned.jpg",
      },
      { code: "pinned-2", likes: 5000, taken_at: daysAgo(400) },
      { code: "newest", likes: 100, taken_at: daysAgo(1), image: newestImage },
      { code: "recent", likes: 200, taken_at: daysAgo(8) },
    ]),
    [newestImage]: () => new Response(new Uint8Array([0xff, 0xd8, 0xff])),
  });

  const result = await getInstagramPostsTool.handler(
    { ...account, images: 1 },
    toolContext,
  );

  expect(result.structuredContent).toMatchObject({
    posts: [
      { code: "newest", isPinned: false, image: 1 },
      { code: "recent", isPinned: false },
      { code: "pinned-2", isPinned: true },
      { code: "pinned-1", isPinned: true },
    ],
    summary: { pinned: 2, daysSinceNewest: 1, averageLikes: 150 },
  });
  // Every post in turn is recent, so the account may have published more.
  expect(textContent(result)).toContain("at least 2 in the last 30 days");
});

it("adds the plays of the reels by their code, and reports what both calls charged", async () => {
  answerWith(mocks.fetch, {
    [INSTAGRAM_URL]: instagramPosts([
      { code: "reel-1", kind: "reel", taken_at: daysAgo(2) },
      { code: "photo-1", kind: "photo", taken_at: daysAgo(3) },
      { code: "reel-2", kind: "reel", taken_at: daysAgo(4) },
    ]),
    [REELS_URL]: () =>
      tregResponse({ rows: [{ code: "reel-1", plays: 5400 }] }, 900),
  });

  const result = await getInstagramPostsTool.handler(account, toolContext);

  expect(result.structuredContent).toMatchObject({
    posts: [
      { code: "reel-1", plays: 5400 },
      { code: "photo-1", plays: null },
      { code: "reel-2", plays: null },
    ],
    summary: { averagePlays: 5400 },
    reelPlaysUnavailable: null,
    treg: { chargedUsd: 0.00177 },
  });
  expect(textContent(result)).toContain("treg charged $0.00177 for this call");
});

it.each([
  {
    case: "fails",
    // The provider's own refusal, relayed by treg as it came. Unlike treg's
    // own 403, it has nothing to do with the treg key.
    answer: () =>
      Response.json(
        { error: "blocked", message: "Instagram blocked the read." },
        { status: 403 },
      ),
    reason:
      "treg: Instagram blocked the read. (The charge reported is for the posts alone.)",
  },
  {
    case: "finds no reels",
    answer: () => tregResponse({ rows: [] }, 0),
    reason: "The provider returned no reels with plays.",
  },
])(
  "keeps the posts it paid for, and says why they have no plays, when the second call $case",
  async ({ answer, reason }) => {
    answerWith(mocks.fetch, {
      [INSTAGRAM_URL]: instagramPosts([{ code: "reel-1", kind: "reel" }]),
      [REELS_URL]: answer,
    });

    const result = await getInstagramPostsTool.handler(account, toolContext);

    expect(result.structuredContent).toMatchObject({
      posts: [{ code: "reel-1", plays: null }],
      reelPlaysUnavailable: reason,
      treg: { chargedUsd: 0.00087 },
    });
    expect(textContent(result)).toContain(`Reel plays are missing: ${reason}`);
  },
);

it.each([
  { case: "no post is a reel", kind: "photo", reelPlays: undefined },
  { case: "the plays are not wanted", kind: "reel", reelPlays: false },
])("pays for no second call when $case", async ({ kind, reelPlays }) => {
  answerWith(mocks.fetch, {
    [INSTAGRAM_URL]: instagramPosts([{ code: "post-1", kind }]),
  });

  await getInstagramPostsTool.handler({ ...account, reelPlays }, toolContext);

  expect(sentRequests(mocks.fetch).map((request) => request.url)).toEqual([
    INSTAGRAM_URL,
  ]);
});

it("lists a TikTok account's videos newest first, its pinned one out of the averages", async () => {
  answerWith(mocks.fetch, {
    [TIKTOK_URL]: () =>
      tregResponse(
        {
          rows: [
            {
              post_id: "1",
              created_at: daysAgo(500),
              stats: { plays: 90_000, shares: 700 },
            },
            {
              post_id: "2",
              created_at: daysAgo(3),
              description: "Domingo de asado",
              author: { name: "El Asador", followers: 2400 },
              stats: { plays: 900, likes: 80, comments: 5, shares: 4 },
            },
          ],
        },
        870,
      ),
  });

  const result = await getTiktokVideosTool.handler(account, toolContext);

  expect(sentRequests(mocks.fetch)).toEqual([
    expect.objectContaining({
      url: TIKTOK_URL,
      body: { account: "elasador.co", limit: 20 },
    }),
  ]);
  expect(result.structuredContent).toMatchObject({
    name: "El Asador",
    followers: 2400,
    summary: { posts: 2, pinned: 1, averagePlays: 900, averageShares: 4 },
    videos: [
      {
        id: "2",
        text: "Domingo de asado",
        plays: 900,
        likes: 80,
        comments: 5,
        shares: 4,
        isPinned: false,
      },
      { id: "1", isPinned: true },
    ],
    treg: { chargedUsd: 0.00087 },
  });
});

it("says when an account returned no posts, with nothing to average", async () => {
  answerWith(mocks.fetch, {
    [TIKTOK_URL]: () => tregResponse({ rows: [] }, 0),
  });

  const result = await getTiktokVideosTool.handler(account, toolContext);

  expect(result.structuredContent).toMatchObject({
    videos: [],
    summary: { posts: 0, newest: null, averagePlays: null },
  });
  expect(textContent(result)).toContain("No videos returned for @elasador.co");
});

it("reads a Facebook page by its address and says which page the provider read", async () => {
  answerWith(mocks.fetch, {
    [FACEBOOK_URL]: () =>
      tregResponse(
        {
          data: {
            meta: {
              warnings: ["module: facebook-page-posts: El Asador · 1 post(s)"],
            },
          },
          rows: [
            {
              page_id: "100064000000000",
              page_name: "El Asador",
              posted: daysAgo(5),
              reactions: 40,
              comments: 6,
              shares: 3,
            },
          ],
        },
        1350,
      ),
  });

  const result = await getFacebookPostsTool.handler(
    { projectId: "project_1", page: "elasador.co" },
    toolContext,
  );

  expect(sentRequests(mocks.fetch)).toEqual([
    expect.objectContaining({
      url: FACEBOOK_URL,
      body: { page: "https://www.facebook.com/elasador.co", limit: 20 },
    }),
  ]);
  expect(result.structuredContent).toMatchObject({
    name: "El Asador",
    pageId: "100064000000000",
    summary: { daysSinceNewest: 5, averageReactions: 40 },
    posts: [{ reactions: 40, comments: 6, shares: 3 }],
    treg: { chargedUsd: 0.00135 },
  });
  expect(textContent(result)).toContain("Provider note: El Asador · 1 post(s)");
});

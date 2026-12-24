import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  getBusinessReviewsTool,
  getBusinessUpdatesTool,
} from "./local-seo-tools";
import { makeToolContext, textContent } from "./tool-test-support";
import {
  answerWith,
  sentRequests,
  setUpTregInstall,
  tregResponse,
} from "./treg-test-support";

// get_business_updates and get_business_reviews for a business that is not
// the project's own, on a self-hosted install without DataForSEO and with
// TREG_API_KEY.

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
vi.mock("@/server/features/gbp/repositories/GbpConnectionRepository", () => ({
  GbpConnectionRepository: { getByProjectId: async () => null },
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

// The place ID of Google's documentation, and the id Google Maps has for it.
const placeId = "ChIJN1t_tDeuEmsRUsoyG83frY4";
const POSTS_URL =
  "https://treg.to/call/litescrape.google.maps.posts?data_id=0x6b12ae37b47f5b37%3A0x8eaddfcd1b32ca52&hl=es&gl=co";
const REVIEWS_URL = "https://treg.to/call/crawl4ai.google.maps.reviews";
const PLACE_URL = `https://places.googleapis.com/v1/places/${placeId}?languageCode=es&regionCode=CO`;

const readUpdates = (args: { placeId?: string; cid?: string }) =>
  getBusinessUpdatesTool.handler(
    { projectId: "project_1", ...args },
    makeToolContext(),
  );

beforeEach(() => {
  setUpTregInstall(mocks);
  vi.stubEnv("DATAFORSEO_API_KEY", "");
  vi.stubEnv("GOOGLE_PLACES_API_KEY", "places-key");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("reads another business's posts page by page, adding up what treg charged", async () => {
  answerWith(mocks.fetch, {
    [POSTS_URL]: () =>
      tregResponse(
        {
          posts: [
            {
              source: "El Asador",
              title: "Martes de brasa",
              description: "Dos por uno",
              posted_at: "2026-12-15T17:00:00Z",
              post_link: "https://posts.example/1",
              online_link: "https://elasador.co/menu",
              online_link_text: "Ver el menú",
            },
          ],
          pagination: { next_page_token: "p2" },
        },
        150,
      ),
    [`${POSTS_URL}&next_page_token=p2`]: () =>
      tregResponse({ posts: [{ description: "Abrimos en Navidad" }] }, 150),
  });

  const result = await readUpdates({ placeId });

  expect(result.structuredContent).toMatchObject({
    provider: "treg",
    treg: { chargedUsd: 0.0003 },
    updates: [
      {
        rank_absolute: 1,
        author: "El Asador",
        post_text: "Martes de brasa\nDos por uno",
        post_date: "2026-12-15T17:00:00Z",
        url: "https://posts.example/1",
        links: [{ title: "Ver el menú", url: "https://elasador.co/menu" }],
      },
      { rank_absolute: 2, post_text: "Abrimos en Navidad" },
    ],
  });
});

it("keeps the posts already paid for when a later page fails", async () => {
  answerWith(mocks.fetch, {
    [POSTS_URL]: () =>
      tregResponse(
        {
          posts: [{ description: "Dos por uno" }],
          pagination: { next_page_token: "p2" },
        },
        150,
      ),
    [`${POSTS_URL}&next_page_token=p2`]: () =>
      Response.json({ detail: "engine down" }, { status: 502 }),
  });

  const result = await readUpdates({ placeId });

  expect(result.structuredContent).toMatchObject({
    updates: [{ post_text: "Dos por uno" }],
  });
  expect(textContent(result)).toContain(
    "These are not all the posts asked for. Reason: treg: engine down",
  );
});

// The provider leaves `posts` out for a business that has none.
it("says a business has no posts only when the provider's search worked", async () => {
  const answerStatus = (status: string) =>
    answerWith(mocks.fetch, {
      [POSTS_URL]: () => tregResponse({ search_metadata: { status } }, 150),
    });

  answerStatus("Success");
  expect(textContent(await readUpdates({ placeId }))).toContain(
    "This profile has published no posts",
  );

  answerStatus("Processing");
  await expect(readUpdates({ placeId })).rejects.toThrow(
    "this business may still have some",
  );
});

// The provider does not document a post's fields.
it("names the fields it received when it can read none of a post's", async () => {
  answerWith(mocks.fetch, {
    [POSTS_URL]: () =>
      tregResponse({ posts: [{ body: "Dos por uno", when: "ayer" }] }, 150),
  });

  await expect(readUpdates({ placeId })).rejects.toThrow(
    "Fields received: body, when",
  );
});

it.each([{ cid: "42" }, { placeId: "GhIJQWDl0CIeQUARxks3icF8U8A" }])(
  "asks for a ChIJ place ID instead of reading posts of %o",
  async (identifier) => {
    const refusal = readUpdates(identifier);
    await expect(refusal).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(refusal).rejects.toThrow("(ChIJ...)");
  },
);

const placesAnswer = () =>
  Response.json({
    id: placeId,
    rating: 4.2,
    userRatingCount: 800,
    reviews: [{ rating: 5, originalText: { text: "Excelente" } }],
  });

it("reads another business's newest reviews with the owner's replies, and its totals from Places", async () => {
  answerWith(mocks.fetch, {
    [PLACE_URL]: placesAnswer,
    [REVIEWS_URL]: () =>
      tregResponse(
        {
          rows: [
            {
              author: { name: "Ana", url: "https://maps.example/ana" },
              rating: 2,
              text: "Llegó frío",
              date: "2026-12-20T18:00:00Z",
              owner_reply: { text: "Lo sentimos" },
            },
            { author: "Luis", rating: 5, owner_reply: null },
            { author: "Eva", rating: 4, owner_reply: "Gracias" },
          ],
        },
        140,
      ),
  });

  const result = await getBusinessReviewsTool.handler(
    {
      projectId: "project_1",
      placeId,
      sortBy: "highest_rating",
      depth: 200,
    },
    makeToolContext(),
  );

  expect(sentRequests(mocks.fetch).at(-1)?.body).toEqual({
    place: placeId,
    sort: "newest",
    limit: 100,
  });
  expect(result.structuredContent).toMatchObject({
    provider: "treg",
    totals: { rating: { value: 4.2 }, reviews_count: 800 },
    reviews: [
      {
        profile_name: "Ana",
        rating: { value: 2 },
        review_text: "Llegó frío",
        timestamp: "2026-12-20T18:00:00Z",
        owner_answer: "Lo sentimos",
      },
      { profile_name: "Luis", owner_answer: null },
      { profile_name: "Eva", owner_answer: "Gracias" },
    ],
  });
  expect(textContent(result)).toContain(
    "highest_rating and lowest_rating are not available",
  );
});

const fiveStars = (count: number) => ({
  rows: Array.from({ length: count }, () => ({
    author: "Ana",
    rating: 5,
    owner_reply: null,
  })),
});

it("asks once more when the provider stops early, and adds up both charges", async () => {
  const answers = [fiveStars(2), fiveStars(8)];
  answerWith(mocks.fetch, {
    [PLACE_URL]: placesAnswer,
    [REVIEWS_URL]: () => tregResponse(answers.shift(), 140),
  });

  const result = await getBusinessReviewsTool.handler(
    { projectId: "project_1", placeId, depth: 10 },
    makeToolContext(),
  );

  expect(result.structuredContent).toMatchObject({
    reviews: { length: 8 },
    treg: { chargedUsd: 0.00028 },
  });
  expect(result.structuredContent).toHaveProperty(
    "notes",
    expect.arrayContaining([
      expect.stringContaining("8 of the 10 reviews asked for"),
    ]),
  );
});

it("asks for a shorter list after a call that failed", async () => {
  const answers = [
    Response.json({ detail: "timeout" }, { status: 502 }),
    tregResponse(fiveStars(30), 140),
  ];
  answerWith(mocks.fetch, {
    [PLACE_URL]: placesAnswer,
    [REVIEWS_URL]: () => answers.shift()!,
  });

  const result = await getBusinessReviewsTool.handler(
    { projectId: "project_1", placeId, depth: 100 },
    makeToolContext(),
  );

  expect(sentRequests(mocks.fetch).at(-1)?.body).toMatchObject({ limit: 30 });
  expect(result.structuredContent).toMatchObject({
    provider: "treg",
    reviews: { length: 30 },
  });
});

it.each([
  {
    reason: "treg: engine down",
    answer: () => Response.json({ detail: "engine down" }, { status: 502 }),
  },
  { reason: "it returned none", answer: () => tregResponse({ rows: [] }, 0) },
  {
    // A reply it cannot read must not count as no reply.
    reason: "treg returned an unexpected response",
    answer: () =>
      tregResponse({ rows: [{ owner_reply: { body: "Gracias" } }] }, 140),
  },
])(
  "keeps the reviews of Places when treg gives none: $reason",
  async (treg) => {
    answerWith(mocks.fetch, {
      [PLACE_URL]: placesAnswer,
      [REVIEWS_URL]: treg.answer,
    });

    const result = await getBusinessReviewsTool.handler(
      { projectId: "project_1", placeId },
      makeToolContext(),
    );

    expect(result.structuredContent).toMatchObject({
      provider: "google_places",
      reviews: [{ review_text: "Excelente" }],
    });
    expect(result.structuredContent).toHaveProperty(
      "notes",
      expect.arrayContaining([
        expect.stringContaining(`Reason: ${treg.reason}`),
      ]),
    );
  },
);

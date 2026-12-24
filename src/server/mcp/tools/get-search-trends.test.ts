import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { googlePlacesUsage } from "@/db/schema";
import { fetchSerpApiAiMode } from "@/server/lib/serpApiAiMode";
import { getSearchTrendsTool } from "./get-search-trends";
import { makeToolContext, textContent } from "./tool-test-support";

// get_search_trends on a self-hosted install with SERPAPI_API_KEY and no
// DataForSEO: the month's counter lives in an in-memory SQLite, and SerpApi
// answers from a mocked fetch.

const mocks = vi.hoisted(() => ({
  getProjectForOrganization: vi.fn(),
  fetch: vi.fn<(url: string) => Promise<Response>>(),
}));
const testDb = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return createAiVisibilityTestDb();
});

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: {
    getProjectForOrganization: mocks.getProjectForOrganization,
  },
}));

const getTrends = (
  args: Omit<Parameters<typeof getSearchTrendsTool.handler>[0], "projectId">,
) =>
  getSearchTrendsTool.handler(
    { projectId: "project", ...args },
    makeToolContext(),
  );

/** One weekly point as SerpApi sends it, from Sunday 2025-11-23 on. */
const weeklyPoint = (value: number, week: number) => ({
  timestamp: String(Date.UTC(2025, 10, 23 + 7 * week) / 1000),
  values: [{ extracted_value: value }],
});

const answer = (body: Record<string, unknown>) =>
  mocks.fetch.mockImplementation(async () =>
    Response.json({ search_metadata: { status: "Success" }, ...body }),
  );

beforeEach(async () => {
  vi.stubEnv("DATAFORSEO_API_KEY", "");
  vi.stubEnv("AUTH_MODE", "");
  vi.stubEnv("SERPAPI_API_KEY", "serpapi-key");
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.getProjectForOrganization.mockResolvedValue({
    id: "project",
    locationCode: 2170,
    languageCode: "es",
  });
  await testDb.seedProject();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("stops at its ceiling in the shared budget and leaves the rest to AI Mode", async () => {
  await testDb.db.insert(googlePlacesUsage).values({
    month: new Date().toISOString().slice(0, 7),
    sku: "serpapi",
    calls: 139,
  });
  answer({
    interest_over_time: { timeline_data: [50, 50, 50].map(weeklyPoint) },
  });

  // The month's 140th search is the last one, so the answer comes without its
  // related searches.
  const last = await getTrends({ terms: ["restaurantes"], related: true });
  expect(last.structuredContent.terms).toMatchObject([{ average: 50 }]);
  expect(textContent(last)).toContain(
    "Related searches were not read: This server has used at least 140 of its 240 SerpApi searches",
  );
  await expect(getTrends({ terms: ["restaurantes"] })).rejects.toMatchObject({
    code: "MONTHLY_BUDGET_EXHAUSTED",
  });
  expect(mocks.fetch).toHaveBeenCalledTimes(1);

  await fetchSerpApiAiMode("serpapi-key", {
    prompt: "mejores restaurantes",
    locationCode: 2170,
    languageCode: "es",
  });
  expect(mocks.fetch).toHaveBeenCalledTimes(2);
});

it("asks for the project's country and does not read the unfinished last week as a fall", async () => {
  const weeks = [
    ...Array<number>(4).fill(40), // the latest four weeks, a year before
    ...Array<number>(48).fill(50),
    ...Array<number>(4).fill(60),
  ];
  answer({
    interest_over_time: {
      timeline_data: [
        ...weeks.map(weeklyPoint),
        { ...weeklyPoint(5, weeks.length), partial_data: true },
      ],
    },
  });

  const result = await getTrends({
    terms: ["restaurantes"],
    period: "last_5_years",
  });

  expect(result.structuredContent.terms).toEqual([
    {
      term: "restaurantes",
      tooLittleData: false,
      average: 50,
      latestAverage: 60,
      previousAverage: 50,
      changePercent: 20,
      yearBeforeAverage: 40,
      yearChangePercent: 50,
      latest: { date: "2026-12-13", value: 60 },
      peak: { date: "2026-11-22", value: 60 },
    },
  ]);
  expect(textContent(result)).toContain("2026-12-20 (partial) | 5");
  const [url] = mocks.fetch.mock.calls[0];
  expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
    engine: "google_trends",
    data_type: "TIMESERIES",
    q: "restaurantes",
    geo: "CO",
    date: "today 5-y",
    hl: "es",
    api_key: "serpapi-key",
  });
});

it("gives no change between averages so low that Google's rounding makes it", async () => {
  answer({
    interest_over_time: {
      timeline_data: [100, 1, 1, 1, 1, 2, 2, 2, 2].map(weeklyPoint),
    },
  });

  const result = await getTrends({ terms: ["el asador"] });

  expect(result.structuredContent.terms).toMatchObject([
    { previousAverage: 1, latestAverage: 2, changePercent: null },
  ]);
  expect(textContent(result)).toContain("4 weeks before 1 (—)");
});

it.each([
  {
    data: "mostly zeros",
    body: {
      interest_over_time: {
        timeline_data: [0, 0, 0, 100, 0, 0, 0, 10, 0, 0, 30, 0].map(
          weeklyPoint,
        ),
      },
    },
  },
  {
    data: "no results",
    body: {
      error: "Google Trends hasn't returned any results for this query.",
    },
  },
])(
  "says there is too little data for a region with $data, instead of a change",
  async ({ body }) => {
    answer(body);

    const result = await getTrends({ terms: ["sushi"], region: "co-ris" });

    expect(result.structuredContent.terms).toEqual([
      { term: "sushi", tooLittleData: true },
    ]);
    expect(textContent(result)).toContain(
      "Try the whole country (leave region out) or a broader term.",
    );
  },
);

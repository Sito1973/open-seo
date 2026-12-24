import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WorkflowStep } from "cloudflare:workers";
import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import { runLiveCheck } from "./rankCheckPaths";

// Rank checks on Bright Data's live Google SERP: a self-hosted install with
// BRIGHTDATA_API_KEY and BRIGHTDATA_SERP_ZONE and no DataForSEO key. First
// pages go to the real SERP observation store in an in-memory SQLite.

const mocks = vi.hoisted(() => ({
  insertSnapshots: vi.fn(),
  updateRun: vi.fn(),
  setRunErrorIfEmpty: vi.fn(),
  reserveCalls: vi.fn(),
  fetch: vi.fn<typeof fetch>(),
}));
const testDb = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return createAiVisibilityTestDb();
});

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({
  db: testDb.db,
  withPgClient: (fn: () => unknown) => fn(),
}));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));
vi.mock(
  "@/server/features/rank-tracking/repositories/RankTrackingRepository",
  () => ({ RankTrackingRepository: mocks }),
);
vi.mock(
  "@/server/features/google-places/repositories/GooglePlacesUsageRepository",
  () => ({
    GooglePlacesUsageRepository: { reserveCalls: mocks.reserveCalls },
  }),
);
vi.mock("@/server/lib/dataforseo", () => ({
  fetchRankCheckTaskResult: vi.fn(),
  MAX_TASKS_PER_POST: 100,
}));

type Context = Parameters<typeof runLiveCheck>[1];

const context: Context = {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the DataForSEO client is never reached on Bright Data
  client: {} as Context["client"],
  brightData: { apiKey: "bd-key", zone: "openseo_serp" },
  keywords: [{ id: "kw_1", keyword: "hamburguesas pereira" }],
  devices: "desktop",
  serpDepth: 10,
  domain: "example.com",
  locationCode: 2170,
  languageCode: "es",
  runId: "run_1",
  organizationId: "organization",
  trigger: "manual",
};

/**
 * Runs each step once and answers a replay from its saved result, as the
 * workflow engine does. The server dies before running step `diesAt`.
 */
function workflowStep(saved = new Map<string, string>(), diesAt = Infinity) {
  const run = async (name: string, _config: unknown, fn: () => unknown) => {
    if (!saved.has(name)) {
      if (saved.size === diesAt) throw new Error("server restart");
      saved.set(name, JSON.stringify(await fn()));
    }
    const result: unknown = JSON.parse(saved.get(name) ?? "");
    return result;
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a live check only calls step.do
  return { do: run } as unknown as WorkflowStep;
}

/** One parsed Google page in Bright Data's JSON envelope. */
function page(links: string[], extra: Record<string, unknown> = {}) {
  return Response.json({
    status_code: 200,
    headers: {},
    body: JSON.stringify({
      organic: links.map((link) => ({ link })),
      ...extra,
    }),
  });
}

function sentRequests() {
  return mocks.fetch.mock.calls.map(([url, init]) => {
    const body: unknown =
      typeof init?.body === "string" ? JSON.parse(init.body) : null;
    return {
      url,
      authorization: new Headers(init?.headers).get("Authorization"),
      body,
    };
  });
}

const urlSchema = z.object({ url: z.string() });

/** The keyword of each Google search sent, in order. */
function searchedKeywords() {
  return sentRequests().map(({ body }) =>
    new URL(urlSchema.parse(body).url).searchParams.get("q"),
  );
}

/** Bright Data giving up on a page, on its own side. */
const timedOut = () =>
  Response.json({
    status_code: 504,
    headers: { "x-brd-error": "timeout 30000ms exceeded" },
    body: "",
  });

beforeEach(async () => {
  vi.stubGlobal("fetch", mocks.fetch);
  // A fresh month: every reservation fits.
  mocks.reserveCalls.mockResolvedValue(1);
  await testDb.seedProject();
  await testDb.client.executeMultiple(`
    DELETE FROM serp_observations;
    INSERT INTO organization (id, name, slug, created_at)
      VALUES ('other_organization', 'Other', 'other', 0);
  `);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("stores the domain's organic position from the country's Google page", async () => {
  mocks.fetch.mockImplementation(async () =>
    page(["https://other.co/", "https://www.example.com/menu"], {
      snack_pack: [{ name: "Burger Place" }],
    }),
  );

  await runLiveCheck(workflowStep(), { ...context, devices: "both" });

  const googleUrl =
    "https://www.google.com.co/search?q=hamburguesas+pereira&hl=es&gl=co&pws=0";
  const [desktop, mobile, ...rest] = sentRequests();
  expect(desktop).toEqual({
    url: "https://api.brightdata.com/request",
    authorization: "Bearer bd-key",
    body: {
      zone: "openseo_serp",
      url: googleUrl,
      format: "json",
      data_format: "parsed",
      country: "co",
      headers: { "x-unblock-resolve-links": "all" },
    },
  });
  expect(mobile.body).toMatchObject({ url: `${googleUrl}&brd_mobile=android` });
  expect(rest).toEqual([]);
  expect(mocks.reserveCalls).toHaveBeenCalledWith(
    expect.objectContaining({ sku: "brightdata_serp", count: 1, limit: 4500 }),
  );
  const snapshot = {
    trackingKeywordId: "kw_1",
    position: 2,
    url: "https://www.example.com/menu",
    serpFeatures: JSON.stringify(["organic", "local_pack"]),
  };
  expect(mocks.insertSnapshots).toHaveBeenCalledWith([
    expect.objectContaining({ ...snapshot, device: "desktop" }),
    expect.objectContaining({ ...snapshot, device: "mobile" }),
  ]);
});

it("pages deeper only until the domain appears, counting organic results across pages", async () => {
  mocks.fetch.mockImplementation(async (_url, init) => {
    const body = typeof init?.body === "string" ? init.body : "";
    return body.includes("start=10")
      ? page(["https://example.com/"])
      : page(Array.from({ length: 8 }, (_, i) => `https://site${i}.co/`));
  });

  await runLiveCheck(workflowStep(), { ...context, serpDepth: 30 });

  expect(mocks.fetch).toHaveBeenCalledTimes(2);
  expect(mocks.insertSnapshots).toHaveBeenCalledWith([
    expect.objectContaining({ position: 9, url: "https://example.com/" }),
  ]);
});

it.each([
  { failure: "timed out", answer: timedOut },
  {
    failure: "answers HTTP 408, its own timeout",
    answer: () => new Response("Peer did not connect", { status: 408 }),
  },
  {
    failure: "hit its rate limit",
    answer: () => new Response("Slow down", { status: 429 }),
  },
  {
    failure: "returned a first page without organic results",
    answer: () => page([], { snack_pack: [{ name: "Burger Place" }] }),
  },
])(
  "tries a keyword once more after every batch when Bright Data $failure, and keeps no error if it works",
  async ({ answer }) => {
    const keywords = Array.from({ length: 11 }, (_, index) => ({
      id: `kw_${index}`,
      keyword: `keyword ${index}`,
    }));
    mocks.fetch.mockImplementation(async () => page(["https://example.com/"]));
    mocks.fetch.mockImplementationOnce(async () => answer());

    await runLiveCheck(workflowStep(), { ...context, keywords });

    expect(searchedKeywords()).toEqual([
      ...keywords.map((row) => row.keyword),
      "keyword 0",
    ]);
    expect(mocks.insertSnapshots).toHaveBeenLastCalledWith([
      expect.objectContaining({ trackingKeywordId: "kw_0", position: 1 }),
    ]);
    expect(mocks.setRunErrorIfEmpty).not.toHaveBeenCalled();
  },
);

it("records a keyword Bright Data fails twice as a failed check", async () => {
  mocks.fetch.mockImplementation(async () => timedOut());

  await runLiveCheck(workflowStep(), context);

  expect(mocks.fetch).toHaveBeenCalledTimes(2);
  expect(mocks.insertSnapshots).not.toHaveBeenCalled();
  expect(mocks.setRunErrorIfEmpty).toHaveBeenCalledWith(
    "run_1",
    expect.stringContaining("timeout 30000ms exceeded"),
  );
});

it("still tries a failed keyword again when a server restart replays the run", async () => {
  mocks.fetch.mockImplementation(async () => page(["https://example.com/"]));
  mocks.fetch.mockImplementationOnce(async () => timedOut());
  const saved = new Map<string, string>();

  await expect(runLiveCheck(workflowStep(saved, 1), context)).rejects.toThrow(
    "server restart",
  );
  await runLiveCheck(workflowStep(saved), context);

  expect(mocks.fetch).toHaveBeenCalledTimes(2);
  expect(mocks.insertSnapshots).toHaveBeenCalledExactlyOnceWith([
    expect.objectContaining({ trackingKeywordId: "kw_1", position: 1 }),
  ]);
});

it.each([
  { failure: "refuses the API key", status: 401 },
  { failure: "rejects the request", status: 400 },
])("does not try again when Bright Data $failure", async ({ status }) => {
  mocks.fetch.mockImplementation(async () => new Response("No", { status }));

  await runLiveCheck(workflowStep(), context);

  expect(mocks.fetch).toHaveBeenCalledTimes(1);
  expect(mocks.setRunErrorIfEmpty).toHaveBeenCalledOnce();
});

// A second call would be billed.
it("does not try a failed DataForSEO keyword again", async () => {
  const rankCheckBatch = vi.fn().mockResolvedValue([
    {
      status: "rejected",
      reason: new AppError("UPSTREAM_UNAVAILABLE", "Internal SE Server Error"),
    },
  ]);

  await runLiveCheck(workflowStep(), {
    ...context,
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a live check only calls rankCheckBatch
    client: { serp: { rankCheckBatch } } as unknown as Context["client"],
    brightData: null,
  });

  expect(rankCheckBatch).toHaveBeenCalledOnce();
  expect(mocks.setRunErrorIfEmpty).toHaveBeenCalledWith(
    "run_1",
    "Internal SE Server Error",
  );
});

it("sends nothing once the monthly budget is used up", async () => {
  mocks.reserveCalls.mockResolvedValue(null);

  await runLiveCheck(workflowStep(), context);

  expect(mocks.reserveCalls).toHaveBeenCalledOnce();
  expect(mocks.fetch).not.toHaveBeenCalled();
  expect(mocks.insertSnapshots).not.toHaveBeenCalled();
  expect(mocks.setRunErrorIfEmpty).toHaveBeenCalledWith(
    "run_1",
    expect.stringContaining("monthly Bright Data budget"),
  );
});

it("lets a scheduled check reuse the organization's recent first page and pay only for later pages", async () => {
  mocks.fetch.mockImplementation(async (_url, init) => {
    const body = typeof init?.body === "string" ? init.body : "";
    return body.includes("start=10")
      ? page(["https://deep.co/"])
      : page(["https://other.co/", "https://www.example.com/"], {
          snack_pack: [{ name: "Burger Place" }],
        });
  });

  await runLiveCheck(workflowStep(), context);
  await runLiveCheck(workflowStep(), {
    ...context,
    domain: "other.co",
    trigger: "scheduled",
  });
  await runLiveCheck(workflowStep(), {
    ...context,
    domain: "deep.co",
    serpDepth: 20,
    trigger: "scheduled",
  });

  const sent = sentRequests().map((request) => JSON.stringify(request.body));
  expect(sent).toHaveLength(2);
  expect(sent[0]).not.toContain("start=");
  expect(sent[1]).toContain("&start=10");
  expect(mocks.insertSnapshots).toHaveBeenNthCalledWith(2, [
    expect.objectContaining({
      position: 1,
      url: "https://other.co/",
      serpFeatures: JSON.stringify(["organic", "local_pack"]),
    }),
  ]);
  expect(mocks.insertSnapshots).toHaveBeenNthCalledWith(3, [
    expect.objectContaining({ position: 3, url: "https://deep.co/" }),
  ]);
});

it.each([
  {
    stored: "belongs to another organization",
    first: { organizationId: "other_organization" },
    second: {},
    daysLater: 0,
  },
  { stored: "is older than 3 days", first: {}, second: {}, daysLater: 4 },
  {
    stored: "would answer a manual check",
    first: {},
    second: { trigger: "manual" as const },
    daysLater: 0,
  },
])(
  "fetches page 1 live when the stored one $stored",
  async ({ first, second, daysLater }) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-01T12:00:00Z"));
    mocks.fetch.mockImplementation(async () => page(["https://example.com/"]));

    await runLiveCheck(workflowStep(), {
      ...context,
      trigger: "scheduled",
      ...first,
    });
    vi.setSystemTime(new Date(Date.UTC(2026, 9, 1 + daysLater, 12)));
    await runLiveCheck(workflowStep(), {
      ...context,
      trigger: "scheduled",
      ...second,
    });

    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  },
);

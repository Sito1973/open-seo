import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { projects, socialPosts, socialSnapshots } from "@/db/schema";
import {
  answerWith,
  sentRequests,
  tregResponse,
} from "@/server/mcp/tools/treg-test-support";
import { SocialTrackingRepository as repo } from "../repositories/SocialTrackingRepository";
import { runScheduledSocialChecks } from "./scheduledSocialChecks";

// The weekly job against real SQL: its claim, its upserts and the monthly
// treg budget run as in production, and only treg's answers are made up.

const { testDb, fetchMock } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return {
    testDb: await createAiVisibilityTestDb(),
    fetchMock: vi.fn<typeof fetch>(),
  };
});
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));

const PROFILE = "https://treg.to/call/treg.instagram.user.profile";
const POSTS = "https://treg.to/call/crawl4ai.instagram.user.posts";
const REELS = "https://treg.to/call/crawl4ai.instagram.user.reels";
const TIKTOK = "https://treg.to/call/crawl4ai.tiktok.user.videos";

const FIRST_CHECK = "2026-12-03T12:00:00.000Z";
const NEXT_DAY = "2026-12-04T12:00:00.000Z";
const NEXT_WEEK = "2026-12-10T12:00:00.000Z";

const answer = (body: unknown) => () => tregResponse(body, 900);
const outage = () => Response.json({ detail: "try later" }, { status: 503 });
const profile = (followers: number) =>
  answer({ output: { username: "elasador.co", followers, posts_count: 40 } });
const posts = (...rows: object[]) => answer({ rows });
const reels = (...rows: object[]) => answer({ rows });

const follow = (network: "instagram" | "tiktok", handle: string) =>
  repo.followAccounts("project", [
    { network, handle, businessName: "El Asador", isOwn: false },
  ]);

beforeEach(async () => {
  vi.setSystemTime(FIRST_CHECK);
  vi.stubEnv("AUTH_MODE", "");
  vi.stubEnv("TREG_API_KEY", "treg-key");
  vi.stubEnv("TREG_MONTHLY_BUDGET_USD", "");
  vi.stubGlobal("fetch", fetchMock);
  await testDb.seedProject();
  answerWith(fetchMock, {
    [PROFILE]: profile(1200),
    [POSTS]: posts({ code: "A", taken_at: "2026-12-01T18:00:00Z", likes: 100 }),
    [REELS]: reels({ code: "A", plays: 5000 }),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("pays for a due account once when two ticks overlap", async () => {
  await follow("instagram", "elasador.co");

  await Promise.all([runScheduledSocialChecks(), runScheduledSocialChecks()]);

  expect(sentRequests(fetchMock).map(({ url }) => url)).toEqual([
    PROFILE,
    POSTS,
    REELS,
  ]);
});

it("leaves a check that was cut short with its reason, and pays for it again the next day", async () => {
  await follow("instagram", "elasador.co");
  fetchMock.mockImplementation(() => new Promise(() => {}));

  void runScheduledSocialChecks();
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());

  const [account] = await repo.listAccounts("project");
  expect(account.lastError).toContain("has not finished");
  expect(account.nextCheckAt).toBe(NEXT_DAY);
});

it("updates the figures of a known post every week, and keeps those a reading lacks", async () => {
  await follow("instagram", "elasador.co");
  await runScheduledSocialChecks();
  expect(await repo.listAccounts("project")).toMatchObject([
    { lastCheckedAt: FIRST_CHECK, lastError: null, nextCheckAt: NEXT_WEEK },
  ]);

  vi.setSystemTime(NEXT_WEEK);
  answerWith(fetchMock, {
    [PROFILE]: profile(1230),
    // Its likes are hidden now, and the plays of the reels are left out.
    [POSTS]: posts({
      code: "A",
      kind: "reel",
      taken_at: "2026-12-01T18:00:00Z",
      likes: -1,
      comments: 12,
    }),
    [REELS]: reels(),
  });
  await runScheduledSocialChecks();

  expect(await testDb.db.select().from(socialPosts)).toMatchObject([
    {
      postId: "A",
      likes: 100,
      comments: 12,
      plays: 5000,
      firstSeenAt: FIRST_CHECK,
      lastSeenAt: NEXT_WEEK,
    },
  ]);
  expect(await testDb.db.select().from(socialSnapshots)).toMatchObject([
    { capturedOn: "2026-12-03", followers: 1200, postsCount: 40 },
    { capturedOn: "2026-12-10", followers: 1230, postsCount: 40 },
  ]);
  // Said, but not paid for again before its week.
  expect(await repo.listAccounts("project")).toMatchObject([
    {
      lastError: "The plays of its reels did not come back.",
      nextCheckAt: "2026-12-17T12:00:00.000Z",
    },
  ]);
});

it("keeps what it read when one call fails, and tries again the next day", async () => {
  await follow("instagram", "elasador.co");
  answerWith(fetchMock, {
    [PROFILE]: profile(1200),
    [POSTS]: outage,
    [REELS]: reels(),
  });
  await runScheduledSocialChecks();

  expect(await repo.listSnapshots("project")).toMatchObject([
    { followers: 1200 },
  ]);
  const [account] = await repo.listAccounts("project");
  expect(account.lastError).toContain("posts were not read");
  expect(account.nextCheckAt).toBe(NEXT_DAY);

  vi.setSystemTime(NEXT_DAY);
  answerWith(fetchMock, {
    [PROFILE]: profile(1200),
    [POSTS]: posts({ code: "A" }),
    [REELS]: reels(),
  });
  await runScheduledSocialChecks();

  expect(await repo.listAccounts("project")).toMatchObject([
    { lastError: null, nextCheckAt: "2026-12-11T12:00:00.000Z" },
  ]);
});

it("notes the error on an account nobody has, and still reads the others", async () => {
  await follow("tiktok", "elasadorr");
  await follow("instagram", "elasador.co");
  answerWith(fetchMock, {
    [TIKTOK]: answer({ rows: [] }),
    [PROFILE]: profile(1200),
    [POSTS]: posts({ code: "A" }),
    [REELS]: reels(),
  });

  await runScheduledSocialChecks();

  const [instagram, tiktok] = await repo.listAccounts("project");
  expect(instagram).toMatchObject({
    lastCheckedAt: FIRST_CHECK,
    lastError: null,
  });
  expect(tiktok).toMatchObject({ lastCheckedAt: null, nextCheckAt: NEXT_DAY });
  expect(tiktok.lastError).toContain("no videos of @elasadorr");
});

it("leaves out a pinned post older than the latest ones", async () => {
  await follow("instagram", "elasador.co");
  answerWith(fetchMock, {
    [PROFILE]: profile(1200),
    [POSTS]: posts(
      { code: "old-pinned", taken_at: "2025-03-01T18:00:00Z" },
      { code: "recent-pinned", taken_at: "2026-11-28T18:00:00Z" },
      { code: "newest", taken_at: "2026-12-02T18:00:00Z" },
      { code: "oldest-listed", taken_at: "2026-11-20T18:00:00Z" },
    ),
    [REELS]: reels(),
  });

  await runScheduledSocialChecks();

  const saved = await repo.listPosts("project", FIRST_CHECK);
  expect(saved.map(({ postId }) => postId)).toEqual([
    "newest",
    "recent-pinned",
    "oldest-listed",
  ]);
});

it.each([
  ["AUTH_MODE", "hosted"],
  ["TREG_API_KEY", ""],
])("sends nothing with %s=%j", async (name, value) => {
  await follow("instagram", "elasador.co");
  vi.stubEnv(name, value);

  await runScheduledSocialChecks();

  expect(fetchMock).not.toHaveBeenCalled();
});

it("sends nothing for an archived project", async () => {
  await follow("instagram", "elasador.co");
  await testDb.db
    .update(projects)
    .set({ archivedAt: FIRST_CHECK })
    .where(eq(projects.id, "project"));

  await runScheduledSocialChecks();

  expect(fetchMock).not.toHaveBeenCalled();
});

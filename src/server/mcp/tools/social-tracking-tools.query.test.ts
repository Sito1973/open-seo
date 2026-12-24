import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  projects,
  socialAccounts,
  socialPosts,
  socialSnapshots,
} from "@/db/schema";
import {
  getSocialHistoryTool,
  updateSocialTrackingTool,
} from "./social-tracking-tools";
import { makeToolContext, textContent } from "./tool-test-support";

// Both tools against real SQL: what they save, delete and work out of the
// readings of the last 90 days.

const { testDb, getProjectForOrganization } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return {
    testDb: await createAiVisibilityTestDb(),
    getProjectForOrganization: vi.fn(),
  };
});
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: { getProjectForOrganization },
}));

const NOW = Date.parse("2026-12-24T12:00:00.000Z");
const daysAgo = (days: number) =>
  new Date(NOW - days * 86_400_000).toISOString();
const dayAgo = (days: number) => daysAgo(days).slice(0, 10);

const toolContext = makeToolContext({ organizationId: "organization" });
const elAsador = {
  network: "instagram" as const,
  account: "elasador.co",
  businessName: "El Asador",
  isOwn: false,
};

type Update = Parameters<typeof updateSocialTrackingTool.handler>[0];

const update = (changes: Partial<Update>) =>
  updateSocialTrackingTool.handler(
    { projectId: "project", add: [], remove: [], ...changes },
    toolContext,
  );

const history = () =>
  getSocialHistoryTool.handler({ projectId: "project", days: 90 }, toolContext);

/** A followed account with these readings: days ago, followers, posts. */
async function readAccount(
  handle: string,
  readings: [number, number, number?][],
  projectId = "project",
) {
  const id = `${projectId}/${handle}`;
  await testDb.db.insert(socialAccounts).values({
    id,
    projectId,
    network: "instagram",
    handle,
    businessName: handle,
    nextCheckAt: daysAgo(-7),
    createdAt: daysAgo(120),
  });
  await testDb.db.insert(socialSnapshots).values(
    readings.map(([days, followers, postsCount]) => ({
      accountId: id,
      capturedOn: dayAgo(days),
      followers,
      postsCount,
    })),
  );
}

type PostRow = typeof socialPosts.$inferInsert;

/** A post by the days since it was published, first seen and last seen. */
const post = (
  handle: string,
  [published, firstSeen, lastSeen]: [number, number, number],
  figures: Partial<PostRow> = {},
): PostRow => ({
  accountId: `project/${handle}`,
  postId: `post-${published}`,
  url: `https://www.instagram.com/p/post-${published}/`,
  publishedAt: daysAgo(published),
  firstSeenAt: daysAgo(firstSeen),
  lastSeenAt: daysAgo(lastSeen),
  ...figures,
});

beforeEach(async () => {
  vi.setSystemTime(NOW);
  vi.stubEnv("AUTH_MODE", "");
  vi.stubEnv("TREG_API_KEY", "treg-key");
  getProjectForOrganization.mockResolvedValue({ id: "project" });
  await testDb.seedProject();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it("follows the accounts it understands and returns the others with their error", async () => {
  const result = await update({
    add: [
      { ...elAsador, account: "https://www.instagram.com/ElAsador.co/" },
      { ...elAsador, account: "El Asador Norte" },
    ],
  });

  expect(result.structuredContent).toMatchObject({
    accounts: [{ account: "elasador.co", nextCheckAt: daysAgo(0) }],
    errors: [{ account: "El Asador Norte" }],
  });
  expect(textContent(result)).toContain(
    '"El Asador Norte" is not an Instagram handle',
  );
});

it("follows at most 25 accounts, and still updates the ones it follows", async () => {
  await update({
    add: Array.from({ length: 25 }, (_, i) => ({
      ...elAsador,
      account: `asador${i}`,
    })),
  });

  const result = await update({
    add: [
      { ...elAsador, account: "asador7", businessName: "El Asador del Centro" },
      { ...elAsador, account: "uno.mas" },
    ],
  });

  const { accounts, errors } = result.structuredContent;
  expect(accounts).toHaveLength(25);
  expect(accounts).toContainEqual(
    expect.objectContaining({
      account: "asador7",
      businessName: "El Asador del Centro",
    }),
  );
  expect(errors).toMatchObject([{ account: "uno.mas" }]);
});

it("deletes an account with its history, in its own project only", async () => {
  await testDb.db.insert(projects).values({
    id: "other-project",
    organizationId: "organization",
    name: "Other",
  });
  await readAccount("elasador.co", [[0, 1200]]);
  await readAccount("elasador.co", [[0, 1200]], "other-project");
  await testDb.db.insert(socialPosts).values(post("elasador.co", [2, 0, 0]));

  const result = await update({ remove: [elAsador] });

  expect(result.structuredContent).toMatchObject({
    accounts: [],
    removed: [{ network: "instagram", account: "elasador.co" }],
    errors: [],
  });
  expect(await testDb.db.select().from(socialPosts)).toEqual([]);
  expect(await testDb.db.select().from(socialSnapshots)).toMatchObject([
    { accountId: "other-project/elasador.co" },
  ]);
});

it("compares each count with a week and a month ago, and with the start of the range", async () => {
  await readAccount("weekly", [
    [98, 900],
    [84, 1000],
    [28, 1100],
    [21, 1110],
    [7, 1180, 300],
    [0, 1200, 303],
  ]);
  await readAccount("with-gaps", [
    [15, 500],
    [0, 490],
  ]);

  const [weekly, withGaps] = (await history()).structuredContent.accounts;

  expect(weekly).toMatchObject({
    followers: {
      now: 1200,
      week: { change: 20, since: dayAgo(7), days: 7 },
      month: { change: 100, since: dayAgo(28), days: 28 },
      range: { change: 200, since: dayAgo(84), days: 84 },
    },
    totalPosts: { now: 303, week: { change: 3 }, month: null },
  });
  // No reading lies near a week or a month ago, so neither is guessed.
  expect(withGaps).toMatchObject({
    followers: { now: 490, week: null, month: null, range: { change: -10 } },
    totalPosts: null,
  });
});

it("says that an account read once has no change to show", async () => {
  await readAccount("elasador.co", [[0, 1200]]);

  const result = await history();

  expect(result.structuredContent.accounts).toMatchObject([
    { readings: 1, followers: { now: 1200, week: null, range: null } },
  ]);
  expect(textContent(result)).toContain("no change to show yet: elasador.co");
});

it("counts the pace only since every post is known", async () => {
  await readAccount("steady", [[0, 1200]]);
  await readAccount("prolific", [[0, 1200]]);
  await testDb.db.insert(socialPosts).values([
    // One every ten days, all of them listed by the first reading.
    ...[5, 15, 25, 35, 45].map((age) => post("steady", [age, 0, 0])),
    // The reading of 14 days ago and today's share no post, so what was
    // published between day 14 and day 4 is unknown.
    ...[14.5, 15, 16].map((age) => post("prolific", [age, 14, 14])),
    ...[0.5, 1, 2, 3, 4].map((age) => post("prolific", [age, 0, 0])),
  ]);

  const [prolific, steady] = (await history()).structuredContent.accounts;

  expect(prolific.posts?.pace).toEqual({
    last4Weeks: { perWeek: 7, posts: 4, since: dayAgo(4) },
    range: { perWeek: 7, posts: 4, since: dayAgo(4) },
  });
  expect(steady.posts?.pace).toEqual({
    last4Weeks: { perWeek: 0.8, posts: 3, since: dayAgo(28) },
    range: { perWeek: 0.6, posts: 4, since: dayAgo(45) },
  });
});

it("averages the latest posts and ranks the best of the range", async () => {
  await readAccount("elasador.co", [[0, 1200]]);
  await testDb.db
    .insert(socialPosts)
    .values([
      post("elasador.co", [3, 0, 0], { likes: 40, comments: 2, plays: 900 }),
      post("elasador.co", [10, 0, 0], { likes: 10, comments: 90 }),
      post("elasador.co", [20, 0, 0], { likes: null, comments: 1 }),
      post("elasador.co", [100, 0, 0], { likes: 990, comments: 3 }),
    ]);

  const [account] = (await history()).structuredContent.accounts;

  expect(account.posts).toMatchObject({
    daysSinceLastPost: 3,
    averages: { posts: 4, likes: 347, comments: 24, plays: 900 },
    best: [
      { url: "https://www.instagram.com/p/post-10/" },
      { url: "https://www.instagram.com/p/post-3/" },
      { url: "https://www.instagram.com/p/post-20/" },
    ],
  });
});

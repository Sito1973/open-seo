import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addRankTrackingKeywordsTool } from "./add-rank-tracking-keywords";
import { createRankTrackerTool } from "./create-rank-tracker";
import { estimateRankTrackerCostTool } from "./estimate-rank-tracker-cost";
import { runRankTrackerTool } from "./run-rank-tracker";
import { makeToolContext, textContent } from "./tool-test-support";

// The Bright Data path of the rank tracker tools: a self-hosted install with
// BRIGHTDATA_API_KEY and BRIGHTDATA_SERP_ZONE and no DataForSEO key.

const mocks = vi.hoisted(() => ({
  getConfigById: vi.fn(),
  getKeywordsForConfig: vi.fn(),
  addKeywordsToConfig: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {}, waitUntil: vi.fn() }));
vi.mock("@/server/lib/posthog", () => ({ captureServerEvent: vi.fn() }));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: {
    getProjectForOrganization: async () => ({
      id: "project_1",
      domain: "elasador.co",
      locationCode: 2170,
      languageCode: "es",
    }),
  },
}));
vi.mock(
  "@/server/features/rank-tracking/repositories/RankTrackingRepository",
  () => ({
    RankTrackingRepository: {
      ...mocks,
      getConfigByProjectDomainLocation: async () => null,
      getConfigsForProject: async () => [],
      createConfig: async () => undefined,
    },
  }),
);
vi.mock(
  "@/server/features/google-places/repositories/GooglePlacesUsageRepository",
  () => ({ GooglePlacesUsageRepository: { usedCalls: async () => 0 } }),
);

beforeEach(() => {
  vi.stubEnv("DATAFORSEO_API_KEY", "");
  vi.stubEnv("AUTH_MODE", "");
  vi.stubEnv("BRIGHTDATA_API_KEY", "bd-key");
  vi.stubEnv("BRIGHTDATA_SERP_ZONE", "openseo_serp");
  mocks.getConfigById.mockResolvedValue({
    id: "tracker_1",
    devices: "mobile",
    serpDepth: 20,
    scheduleInterval: "weekly",
  });
  mocks.getKeywordsForConfig.mockResolvedValue([
    { keyword: "asado a domicilio" },
    { keyword: "carne asada" },
  ]);
  mocks.addKeywordsToConfig.mockResolvedValue(["keyword_3"]);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const tracker = { projectId: "project_1", trackerId: "tracker_1" };
const refusal = (cause: Error) => cause.message;

it("reports requests instead of a charge to approve", async () => {
  const context = makeToolContext();
  const estimate = await estimateRankTrackerCostTool.handler(tracker, context);
  expect(estimate.structuredContent).toMatchObject({
    costUsd: 0,
    scheduledEstimate: { costUsd: 0, monthlyCostUsd: 0 },
    brightData: { minRequests: 2, maxRequests: 4 },
  });

  const newKeywords = { ...tracker, keywords: ["costillas ahumadas"] };
  const texts = [
    textContent(estimate),
    textContent(
      await createRankTrackerTool.handler(
        { projectId: "project_1", scheduleInterval: "weekly" },
        context,
      ),
    ),
    await addRankTrackingKeywordsTool
      .handler(newKeywords, context)
      .then(textContent, refusal),
    textContent(
      await addRankTrackingKeywordsTool.handler(
        { ...newKeywords, maxEstimatedScheduledCheckCredits: 100 },
        context,
      ),
    ),
    await runRankTrackerTool
      .handler({ ...tracker, maxCostCredits: 1 }, context)
      .then(textContent, refusal),
  ];
  for (const text of texts) {
    expect(text).toContain("Bright Data requests");
    // Denying a charge is fine; reporting or asking to approve one is not.
    expect(text.replace("no credits were used", "")).not.toMatch(
      /\bcredits?\b/i,
    );
  }
});

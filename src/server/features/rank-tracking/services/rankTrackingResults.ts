import { RankTrackingRepository } from "@/server/features/rank-tracking/repositories/RankTrackingRepository";
import { toRankTrackingTimestamp } from "@/server/features/rank-tracking/rankTrackingTimestamps";
import { normalizeKeyword } from "@/server/features/keywords/services/research/helpers";
import { storedDifficultyEstimates } from "@/server/features/serp/services/difficultyEstimate";
import { AppError } from "@/server/lib/errors";
import type { ComparePeriod } from "@/types/schemas/rank-tracking-search";
import type {
  RankTrackingDeviceResult,
  RankTrackingRow,
} from "@/types/schemas/rank-tracking";

type SnapshotRow = Awaited<
  ReturnType<typeof RankTrackingRepository.getLatestSnapshotsForKeywords>
>[0];

const PERIOD_DAYS: Record<ComparePeriod, number> = {
  "1d": 1,
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

export async function getLatestResults(
  configId: string,
  projectId: string,
  comparePeriod: ComparePeriod = "7d",
): Promise<{
  rows: RankTrackingRow[];
  run: {
    id: string;
    lastCheckedAt: string | null;
    completedAt: string | null;
    status: "pending" | "running" | "completed" | "failed";
    errorMessage: string | null;
  } | null;
}> {
  const days = PERIOD_DAYS[comparePeriod];
  const targetDate = toRankTrackingTimestamp(
    new Date(Date.now() - days * 24 * 60 * 60 * 1000),
  );

  // All four reads key off the inputs alone, so run them in one parallel round
  // trip instead of four sequential ones — this endpoint is hot and the DB may
  // be a continent away. The project-scoped config lookup doubles as the
  // authorization gate for the configId-keyed reads racing alongside it: when
  // config is null, throw without returning anything from the other reads.
  const [
    config,
    activeKeywords,
    currentSnapshots,
    comparisonSnapshots,
    latestRun,
  ] = await Promise.all([
    RankTrackingRepository.getConfigById({ configId, projectId }),
    RankTrackingRepository.getKeywordsForConfig(configId),
    // Latest snapshot per keyword per device (across all completed runs)
    RankTrackingRepository.getLatestSnapshotsForKeywords(configId),
    // Comparison snapshots from before the target date
    RankTrackingRepository.getSnapshotsBeforeDate(configId, targetDate),
    RankTrackingRepository.getLatestRunForConfig(configId),
  ]);
  if (!config) {
    throw new AppError("INTERNAL_ERROR", "Rank tracking config not found");
  }

  // OpenSEO's estimates for keywords the provider has no difficulty for.
  const estimates = await storedDifficultyEstimates({
    projectId,
    locationCode: config.locationCode,
    languageCode: config.languageCode,
    keywords: activeKeywords
      .filter((keyword) => keyword.keywordDifficulty == null)
      .map((keyword) => keyword.keyword),
  });

  const previousPositions = new Map<string, number | null>();
  for (const snap of comparisonSnapshots) {
    previousPositions.set(
      `${snap.trackingKeywordId}:${snap.device}`,
      snap.position,
    );
  }

  // Fallback: for keyword+device combos with no comparison snapshot before
  // the target date, use the earliest available snapshot as a baseline.
  const missingKeywordIds: string[] = [];
  for (const snap of currentSnapshots) {
    const key = `${snap.trackingKeywordId}:${snap.device}`;
    if (!previousPositions.has(key)) {
      missingKeywordIds.push(snap.trackingKeywordId);
    }
  }

  if (missingKeywordIds.length > 0) {
    const uniqueMissingIds = [...new Set(missingKeywordIds)];
    const earliestSnapshots =
      await RankTrackingRepository.getEarliestSnapshotsForKeywords(
        configId,
        uniqueMissingIds,
      );
    for (const snap of earliestSnapshots) {
      const key = `${snap.trackingKeywordId}:${snap.device}`;
      if (!previousPositions.has(key)) {
        previousPositions.set(key, snap.position);
      }
    }
  }

  // Build result rows
  const rows = new Map<string, RankTrackingRow>(
    activeKeywords.map((keyword) => {
      const estimate = estimates.get(normalizeKeyword(keyword.keyword));
      return [
        keyword.id,
        {
          trackingKeywordId: keyword.id,
          keyword: keyword.keyword,
          matchCase: keyword.matchCase,
          pinned: keyword.pinnedAt !== null,
          searchVolume: keyword.searchVolume,
          keywordDifficulty: keyword.keywordDifficulty,
          ...(estimate == null ? {} : { keywordDifficultyEstimate: estimate }),
          cpc: keyword.cpc,
          desktop: createEmptyDeviceResult(
            previousPositions.get(`${keyword.id}:desktop`) ?? null,
          ),
          mobile: createEmptyDeviceResult(
            previousPositions.get(`${keyword.id}:mobile`) ?? null,
          ),
        },
      ];
    }),
  );

  // Freshness comes from the newest snapshot regardless of which run wrote
  // it, so a newer failed run doesn't erase the date of the results shown.
  let latestStartedAt: string | null = null;

  for (const snapshot of currentSnapshots) {
    const row = rows.get(snapshot.trackingKeywordId);
    if (!row) continue;
    row[snapshot.device] = toDeviceResult(
      snapshot,
      previousPositions.get(
        `${snapshot.trackingKeywordId}:${snapshot.device}`,
      ) ?? null,
    );

    if (!latestStartedAt || snapshot.checkedAt > latestStartedAt) {
      latestStartedAt = snapshot.checkedAt;
    }
  }

  return {
    rows: [...rows.values()],
    run: latestRun
      ? {
          id: latestRun.id,
          // Snapshot-derived: a run that saved zero snapshots leaves this
          // null even though it finished, so read completedAt for the run.
          lastCheckedAt: latestStartedAt,
          completedAt: latestRun.completedAt,
          status: latestRun.status,
          errorMessage: latestRun.errorMessage,
        }
      : null,
  };
}

function parseSerpFeatures(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    // ignore
  }
  return [];
}

function createEmptyDeviceResult(
  previousPosition: number | null,
): RankTrackingDeviceResult {
  return {
    position: null,
    previousPosition,
    rankingUrl: null,
    serpFeatures: [],
  };
}

function toDeviceResult(
  snapshot: SnapshotRow,
  previousPosition: number | null,
): RankTrackingDeviceResult {
  return {
    position: snapshot.position,
    previousPosition,
    rankingUrl: snapshot.url,
    serpFeatures: parseSerpFeatures(snapshot.serpFeatures),
  };
}

/**
 * Position history for one device over a tracker's last `runLimit` completed
 * full runs, plus the keywords it currently tracks so callers can name rows.
 */
export async function getPositionHistory(input: {
  configId: string;
  projectId: string;
  /** Defaults to desktop, or mobile for a mobile-only tracker. */
  device?: "desktop" | "mobile";
  runLimit: number;
}) {
  const { configId, projectId, runLimit } = input;
  // The project-scoped config lookup is the authorization gate for the
  // configId-keyed reads, so it runs first.
  const config = await RankTrackingRepository.getConfigById({
    configId,
    projectId,
  });
  if (!config) {
    throw new AppError("NOT_FOUND", "Rank tracking config not found");
  }
  const device =
    input.device ?? (config.devices === "mobile" ? "mobile" : "desktop");
  if (config.devices !== "both" && config.devices !== device) {
    throw new AppError(
      "VALIDATION_ERROR",
      `This tracker only checks ${config.devices}.`,
    );
  }
  const [keywords, cells] = await Promise.all([
    RankTrackingRepository.getKeywordsForConfig(configId),
    RankTrackingRepository.getPositionMatrix(configId, device, runLimit),
  ]);
  return { config, device, keywords, cells };
}

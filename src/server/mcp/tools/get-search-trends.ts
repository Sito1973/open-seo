import { firstBy, keys, meanBy, round } from "remeda";
import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import {
  SERPAPI_MONTHLY_BUDGET,
  getSerpApiKey,
  serpApiSearchesUsed,
} from "@/server/lib/serpApiAiMode";
import {
  SERPAPI_TRENDS_CEILING,
  fetchRelatedSearches,
  fetchSearchInterest,
} from "@/server/lib/serpApiTrends";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import { formatMcpTable } from "@/server/mcp/table";
import { toolErrorMessage } from "@/server/mcp/tool-error-message";
import { getIsoCountryCode } from "@/shared/keyword-locations";

// Whether people search something more or less than before, from Google Trends
// through SerpApi. Registered only where stand-ins apply: next to DataForSEO,
// SERPAPI_API_KEY is not used.

const NOT_CONFIGURED =
  "Search trends need SERPAPI_API_KEY on this server. See docs/SELF_HOSTING_GOOGLE_APIS.md.";

/**
 * Google's name for each period, what one of its points covers, and how many
 * points each side of a comparison averages: 7 days, so that both sides have
 * the same weekdays, or 4 weeks.
 */
const PERIODS = {
  last_30_days: { date: "today 1-m", point: "day", stretch: 7 },
  last_90_days: { date: "today 3-m", point: "day", stretch: 7 },
  last_12_months: { date: "today 12-m", point: "week", stretch: 4 },
  last_5_years: { date: "today 5-y", point: "week", stretch: 4 },
} as const;

/** 52 whole weeks, because each weekly point starts on the same weekday. */
const YEAR_MS = 364 * 24 * 60 * 60 * 1000;

const inputSchema = {
  projectId: projectIdSchema,
  terms: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(100)
        .regex(/^[^,]+$/, "Pass each term on its own, without commas."),
    )
    .min(1)
    .max(5)
    .describe(
      '1-5 search terms, on one shared scale. Google counts singular, plural and spelling variants apart; join them with + ("restaurante + restaurantes") to measure them as one term.',
    ),
  region: z
    .string()
    .regex(
      /^[A-Za-z]{2}-[A-Za-z0-9]{1,3}$/,
      "An ISO 3166-2 code, such as CO-RIS.",
    )
    .optional()
    .describe(
      "Region as an ISO 3166-2 code, such as CO-RIS for Risaralda, Colombia. There is no city level: pass the region the city is in. Default: the project's country.",
    ),
  period: z
    .enum(keys(PERIODS))
    .optional()
    .describe(
      "How far back: one point per day up to 90 days, one per week in longer periods. Default last_12_months. Only last_5_years reaches far enough to compare with a year before.",
    ),
  related: z
    .boolean()
    .optional()
    .describe(
      "With a single term, adds its rising and top related searches, for one more search.",
    ),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

type Point = { date: string; value: number };

const averageOf = (points: Point[]) =>
  round(
    meanBy(points, (point) => point.value),
    1,
  );

// Google rounds every point to a whole number. With both averages under this,
// the rounding alone reads as a change: 1.48 against 1.52 arrives as 1 and 2.
const MIN_COMPARABLE_AVERAGE = 10;

/** Null without a value before, from 0, and where rounding would make it up. */
const changePercent = (now: number, before: number | null) =>
  before && Math.max(now, before) >= MIN_COMPARABLE_AVERAGE
    ? Math.round((now / before - 1) * 100)
    : null;

const percentText = (percent: number | null) =>
  percent === null ? "—" : `${percent > 0 ? "+" : ""}${percent}%`;

/** What one term's finished points say, unless too few people search it. */
function summarizeTerm(term: string, points: Point[], stretch: number) {
  const latest = points.at(-1);
  const peak = firstBy(points, [(point) => point.value, "desc"]);
  const zeros = points.filter((point) => point.value === 0).length;
  // Among mostly zeros, an average or a change is noise.
  if (!latest || !peak || zeros * 2 >= points.length) {
    return { term, tooLittleData: true as const };
  }
  const latestStretch = points.slice(-stretch);
  const yearBefore = points.filter((earlier) =>
    latestStretch.some(
      (point) => Date.parse(point.date) - Date.parse(earlier.date) === YEAR_MS,
    ),
  );
  const latestAverage = averageOf(latestStretch);
  const previousAverage = averageOf(points.slice(-2 * stretch, -stretch));
  const yearBeforeAverage =
    yearBefore.length === stretch ? averageOf(yearBefore) : null;
  return {
    term,
    tooLittleData: false as const,
    average: averageOf(points),
    latestAverage,
    previousAverage,
    changePercent: changePercent(latestAverage, previousAverage),
    yearBeforeAverage,
    yearChangePercent: changePercent(latestAverage, yearBeforeAverage),
    latest,
    peak,
  };
}

function termLine(
  row: ReturnType<typeof summarizeTerm>,
  span: string,
  point: string,
) {
  if (row.tooLittleData) return `- ${row.term}: too little data`;
  return [
    `- ${row.term}: average ${row.average}`,
    `last ${span} ${row.latestAverage}`,
    `${span} before ${row.previousAverage} (${percentText(row.changePercent)})`,
    ...(row.yearBeforeAverage === null
      ? []
      : [
          `same ${span} a year before ${row.yearBeforeAverage} (${percentText(row.yearChangePercent)})`,
        ]),
    `latest finished ${point} ${row.latest.value} (${row.latest.date})`,
    `peak ${row.peak.value} (${row.peak.date})`,
  ].join(", ");
}

export const getSearchTrendsTool = {
  name: "get_search_trends",
  config: {
    title: "Get search trends",
    description: `Shows whether people search 1-5 terms more or less than before in a region or country, from Google Trends. For each term: its average, its last 4 weeks (7 days in periods up to 90 days) against the ones before and, where the period reaches it, against a year before, its latest finished point, its peak with the date, and the whole series. Use it for demand, seasonality, or which of several names people prefer. Values are relative, 0 to 100 within one question: never present them as numbers of searches (get_keyword_metrics has volumes) or compare them between calls. A small region often comes back as mostly zeros; the answer then says there is too little data. Each call uses one search of this server's monthly SerpApi budget, two with related. Google AI Mode checks share that budget, so this tool stops once the month reaches ${SERPAPI_TRENDS_CEILING} of its ${SERPAPI_MONTHLY_BUDGET} searches: a call then fails with MONTHLY_BUDGET_EXHAUSTED and sends nothing. Self-hosted installs with SERPAPI_API_KEY only. Read-only.`,
    inputSchema,
    outputSchema: z.looseObject({
      provider: z.string(),
      region: z.string(),
      period: z.string(),
      terms: z.array(looseObjectOutputSchema),
      series: z.array(looseObjectOutputSchema),
      related: looseObjectOutputSchema.optional(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: Args, context) => {
    if (args.related && args.terms.length > 1) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Google gives related searches for a single term: pass one term with related.",
      );
    }
    const apiKey = await getSerpApiKey();
    if (!apiKey) throw new AppError("PROVIDER_NOT_CONFIGURED", NOT_CONFIGURED);

    const period = args.period ?? "last_12_months";
    const { date, point, stretch } = PERIODS[period];
    const region = (
      args.region ?? getIsoCountryCode(context.project.locationCode)
    ).toUpperCase();
    const question = {
      terms: args.terms,
      geo: region,
      date,
      languageCode: context.project.languageCode,
    };
    const series = await fetchSearchInterest(apiKey, question);
    // The first search is already used, so its answer outlives a failed second.
    const related = args.related
      ? await fetchRelatedSearches(apiKey, question).catch(
          (error: unknown) => ({ error: toolErrorMessage(error) }),
        )
      : undefined;

    // A point Google is still counting would read as a fall.
    const finished = series.filter((entry) => !entry.partial);
    const terms = args.terms.map((term, index) =>
      summarizeTerm(
        term,
        finished.map((entry) => ({
          date: entry.date,
          value: entry.values[index],
        })),
        stretch,
      ),
    );

    const span = `${stretch} ${point}s`;
    const lines = [
      `Google searches in ${region}, ${period.replaceAll("_", " ")}, one point per ${point}${point === "week" ? ", dated by its first day" : ""}. Values are relative, 0 to 100 within this one question (100 is its highest point). They are never numbers of searches, and another question has its own scale.`,
      ...terms.map((row) => termLine(row, span, point)),
    ];
    if (terms.some((row) => row.tooLittleData)) {
      lines.push(
        `Too little data: at least half of the points are 0, or Google returned none. Google shows 0 for few searches, which is common in a small region; it does not mean that nobody searches. Try ${args.region ? "the whole country (leave region out) or " : ""}a broader term${args.terms.length > 1 ? ", or one term per call, because terms asked together share one scale" : ""}.`,
      );
    }
    if (terms.some((row) => !row.tooLittleData && row.changePercent === null)) {
      lines.push(
        `No change (—) is given from 0, or where both averages are under ${MIN_COMPARABLE_AVERAGE}: Google rounds to whole numbers, so there it would mostly be rounding.${args.terms.length > 1 ? " One term per call gives each its own scale." : ""}`,
      );
    }
    if (period === "last_12_months") {
      lines.push(
        "This period does not reach the same weeks a year before; last_5_years does.",
      );
    }
    if (series.length > 0) {
      lines.push(
        formatMcpTable(series, [
          {
            header: "date",
            value: (entry) =>
              entry.partial ? `${entry.date} (partial)` : entry.date,
          },
          ...args.terms.map((term, index) => ({
            header: term,
            value: (entry: (typeof series)[number]) => entry.values[index],
          })),
        ]),
        "Google is still counting the points marked partial, so the averages, changes and peaks leave them out.",
      );
    }
    if (related) {
      lines.push(
        ...("error" in related
          ? [`Related searches were not read: ${related.error}`]
          : [
              `Rising related searches (growth over the period before): ${related.rising.map((row) => `${row.search} (+${row.growthPercent}%)`).join(", ") || "none"}`,
              `Top related searches (100 is the most searched): ${related.top.map((row) => `${row.search} (${row.value})`).join(", ") || "none"}`,
            ]),
      );
    }
    lines.push(
      `SerpApi budget: ${await serpApiSearchesUsed()} of ${SERPAPI_MONTHLY_BUDGET} searches used this month (resets on the 1st, UTC), shared with Google AI Mode checks. Search trends stop at ${SERPAPI_TRENDS_CEILING}.`,
      "Source: Google Trends through SerpApi, read live for this call. Google measures a sample of searches, so a small change can be noise.",
    );

    return mcpResponse({
      text: lines.join("\n"),
      meta: buildProjectMeta(
        context,
        args.projectId,
        `/p/${args.projectId}/keywords`,
      ),
      structuredContent: {
        provider: "serpapi",
        region,
        period,
        comparedOver: span,
        terms,
        series: series.map(({ partial, ...entry }) =>
          partial ? { ...entry, partial } : entry,
        ),
        related,
      },
    });
  }),
};

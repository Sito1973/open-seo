import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import {
  SERPAPI_MONTHLY_BUDGET,
  searchSerpApi,
} from "@/server/lib/serpApiAiMode";

// SerpApi's Google Trends API, on the key, budget and transport of Google AI
// Mode. `tz` is not sent: it moves only the points of periods of 7 days or
// less, and Google reports longer periods in UTC.
// https://serpapi.com/google-trends-api

/**
 * Search trends stop once the month's SerpApi searches, from any feature,
 * reach this total, so at least 100 stay for the scheduled AI Mode checks.
 */
export const SERPAPI_TRENDS_CEILING = SERPAPI_MONTHLY_BUDGET - 100;

type TrendsQuestion = {
  terms: string[];
  /** A country, such as CO, or an ISO 3166-2 region, such as CO-RIS. */
  geo: string;
  /** Google's name for the period, such as "today 12-m". */
  date: string;
  languageCode: string;
};

// A finished search for which Google had nothing to show.
const noResultsSchema = z.object({ error: z.string() });

const interestSchema = z.union([
  z.object({
    interest_over_time: z.object({
      timeline_data: z.array(
        z.object({
          timestamp: z.coerce.number(),
          // On the latest points, while Google is still counting them.
          partial_data: z.boolean().default(false),
          values: z.array(z.object({ extracted_value: z.number() })),
        }),
      ),
    }),
  }),
  noResultsSchema.transform(() => ({
    interest_over_time: { timeline_data: [] },
  })),
]);

const relatedRowsSchema = z
  .array(z.object({ query: z.string(), extracted_value: z.number() }))
  .default([]);
const relatedSchema = z.union([
  z.object({
    related_queries: z.object({
      rising: relatedRowsSchema,
      top: relatedRowsSchema,
    }),
  }),
  noResultsSchema.transform(() => ({
    related_queries: { rising: [], top: [] },
  })),
]);

async function searchTrends<T>(
  apiKey: string,
  question: TrendsQuestion,
  dataType: "TIMESERIES" | "RELATED_QUERIES",
  schema: z.ZodType<T>,
): Promise<T> {
  const body = await searchSerpApi(
    apiKey,
    {
      engine: "google_trends",
      data_type: dataType,
      q: question.terms.join(","),
      geo: question.geo,
      date: question.date,
      hl: question.languageCode,
    },
    {
      limit: SERPAPI_TRENDS_CEILING,
      usedUp: `This server has used at least ${SERPAPI_TRENDS_CEILING} of its ${SERPAPI_MONTHLY_BUDGET} SerpApi searches this month (UTC). Search trends stop there, so that the rest stay for Google AI Mode checks, and no search was sent. The count resets on the 1st.`,
    },
  );
  const answer = schema.safeParse(body);
  if (!answer.success) {
    console.warn("[serpapi] unexpected trends answer:", answer.error.message);
    throw new AppError(
      "UPSTREAM_UNAVAILABLE",
      "SerpApi returned a Google Trends answer OpenSEO could not read.",
    );
  }
  return answer.data;
}

/**
 * How much people searched each term, one point per day or week: 0 to 100 in
 * the terms' order, 100 being the highest point of the whole question. No
 * points when Google has no data.
 */
export async function fetchSearchInterest(
  apiKey: string,
  question: TrendsQuestion,
) {
  const answer = await searchTrends(
    apiKey,
    question,
    "TIMESERIES",
    interestSchema,
  );
  return answer.interest_over_time.timeline_data.map((point) => ({
    // The first day of the point's day or week: SerpApi's `date` is a text in
    // the question's language.
    date: new Date(point.timestamp * 1000).toISOString().slice(0, 10),
    values: point.values.map((value) => value.extracted_value),
    partial: point.partial_data,
  }));
}

/** What people who searched the question's one term also searched. */
export async function fetchRelatedSearches(
  apiKey: string,
  question: TrendsQuestion,
) {
  const { related_queries: related } = await searchTrends(
    apiKey,
    question,
    "RELATED_QUERIES",
    relatedSchema,
  );
  return {
    rising: related.rising.map((row) => ({
      search: row.query,
      growthPercent: row.extracted_value,
    })),
    top: related.top.map((row) => ({
      search: row.query,
      value: row.extracted_value,
    })),
  };
}

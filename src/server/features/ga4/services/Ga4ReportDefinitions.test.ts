import { expect, it } from "vitest";
import { buildGa4ReportRequest } from "./Ga4ReportDefinitions";

it("counts one event, marked as a key event or not, within the chosen channel", () => {
  const input = {
    kind: "events",
    eventName: "generate_lead",
    breakdown: "event_and_landing_page",
    startDate: "2026-07-09",
    endDate: "2026-08-05",
    limit: 100,
    offset: 0,
  } as const;
  const eventFilter = {
    filter: {
      fieldName: "eventName",
      stringFilter: { matchType: "EXACT", value: "generate_lead" },
    },
  };

  expect(
    buildGa4ReportRequest({ ...input, channel: "organic_search" }),
  ).toMatchObject({
    dimensions: [
      { name: "eventName" },
      { name: "hostName" },
      { name: "landingPage" },
    ],
    dimensionFilter: {
      andGroup: {
        expressions: [
          eventFilter,
          { filter: { fieldName: "sessionDefaultChannelGroup" } },
        ],
      },
    },
    metricFilter: undefined,
  });
  expect(buildGa4ReportRequest({ ...input, channel: "all" })).toMatchObject({
    dimensionFilter: eventFilter,
  });
});

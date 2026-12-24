import { NAME_NOT_SUPPORTED } from "@/server/mcp/tools/local-seo-shared";

type Replacement = readonly [original: string | RegExp, here: string];

const BRIGHT_DATA = "Bright Data requests from this server's monthly budget";

const AI_SEARCHES =
  "searches from this server's monthly SerpApi and Bright Data budgets; estimate_ai_visibility_cost says how many";

const WEBSITE_RESEARCH =
  "up to two Google searches from this server's monthly Bright Data budget and, with an AI model, model calls that OpenRouter bills to this server's owner";

const GOOGLE_ADS_EVERYWHERE: Replacement = [
  "No effect for countries served from Google Ads data.",
  "No effect on this server, where Google Ads serves every country.",
];

// Without DataForSEO a place ID is the only way to another business's listing.
const BUSINESS_IDENTIFIERS: readonly Replacement[] = [
  [/^Business name as it appears on Google\..*$/, NAME_NOT_SUPPORTED],
  [
    /^Google-defined business CID.*$/,
    "Google-defined business CID. On this server it finds only the project's own Business Profile locations: for any other business pass placeId.",
  ],
];

// Both answer within the call here, so there is no task to resume.
const NO_TASKS: readonly Replacement[] = [
  ...BUSINESS_IDENTIFIERS,
  [/ Usually completes within this call[^.]*\./, ""],
  [
    /^Resume a previous call that returned status "processing"\..*$/,
    "Not used on this server: every call completes.",
  ],
];

/**
 * What a tool's description or parameters say that is false where stand-ins
 * run, and what is true there. stand-ins.ts replaces the "Charges credits…"
 * sentences itself. Nothing bills credits there, so no text may ask for a
 * charge to be approved: a parameter that takes the approved maximum only
 * limits the requests a call may send to the providers.
 */
export const STAND_IN_TEXTS: Record<string, readonly Replacement[]> = {
  whoami: [
    ["token scopes, and current credit balance when", "and token scopes when"],
    [
      /Returns creditsRemaining: null[^.]*\./,
      "creditsRemaining is always null here.",
    ],
  ],
  research_project_website: [
    [
      /Requires a positive usage-credit balance[^.]*\./,
      `No credits here: it uses ${WEBSITE_RESEARCH}.`,
    ],
  ],
  save_project_website_setup: [["its first paid check", "its first check"]],
  research_keywords: [
    [
      /Adds ~\d+ credits per seed\./,
      "Adds one Keyword Planner request per seed.",
    ],
    ["DOUBLES the credit cost of each seed. ", ""],
    [/ Auto mode blends two sources[^.]*\./, ""],
    GOOGLE_ADS_EVERYWHERE,
  ],
  get_keyword_metrics: [
    ["DOUBLES the credit cost of the call. ", ""],
    [
      /For countries served from Google Ads data \(e\.g\. Iceland\)[^.]*\./,
      "KD is always null here (estimate_keyword_difficulty estimates it), and only Spanish keywords get an intent.",
    ],
    GOOGLE_ADS_EVERYWHERE,
  ],
  get_serp_results: [
    ["(default 20)", "(default 10)"],
    [
      /default 20\. Google has no offset.*$/,
      "default 10. Each additional 10 sends one more Bright Data request per keyword. Only raise it when you need ranks past the top 10.",
    ],
    [
      "Same price as a national SERP.",
      "Same number of requests as a national SERP.",
    ],
  ],
  explore_prompt: [
    [/Charges actual model usage[^.]*\. /, ""],
    ["; each uncached model uses credits", ""],
  ],
  generate_ai_visibility_prompts: [
    [
      /Uses existing usage credits[^.]*\./,
      "No credits here: with an AI model, it is one call that OpenRouter bills to this server's owner.",
    ],
  ],
  research_ai_visibility_prompts: [
    [
      /Uses usage credits[^.]*\./,
      "No credits here: it runs as the last sentences describe.",
    ],
  ],
  complete_ai_research_setup: [
    [
      /Get the user's approval first[^.]*\./,
      `No credits here: unless keywords exist, this starts research with ${WEBSITE_RESEARCH}.`,
    ],
  ],
  save_ai_visibility_tracker: [["the first paid check", "the first check"]],
  estimate_ai_visibility_cost: [
    [
      /costUsd prices each scheduled check\.[^.]*\./,
      "Nothing is billed here, so costUsd and runNowCostUsd are 0.",
    ],
    [
      /Show the customer the relevant cost[^.]*\./,
      "Show the user the searches and requests before a schedule or a check that would use a large share of them, and pass runNowCostUsd to run_ai_visibility_check as maxCostUsd.",
    ],
  ],
  set_ai_visibility_schedule: [
    [
      /Enabling spends credits.*credits run out\./,
      `No credits here: every check uses ${AI_SEARCHES}. A check that a budget cannot cover is skipped.`,
    ],
    ["instead of buying another check", "instead of starting another check"],
  ],
  run_ai_visibility_check: [
    [
      /Start an explicitly approved one-off paid AI check[^.]*\./,
      `Start a one-off AI check, preserving the schedule. No credits here: it uses ${AI_SEARCHES}.`,
    ],
    [
      /maxCostUsd is the runNowCostUsd[^.]*\./,
      "maxCostUsd is 0 here: a check costs no money.",
    ],
    [
      /The most the user approved for this one check.*$/,
      "Pass 0: a check costs no money here. This server's monthly SerpApi and Bright Data budgets limit it instead.",
    ],
  ],
  create_rank_tracker: [
    [
      "will spend credits after keywords are added",
      `will send ${BRIGHT_DATA} after keywords are added`,
    ],
    [
      /Defaults to manual so creating a tracker.*$/,
      `Defaults to manual. Scheduled checks send ${BRIGHT_DATA}.`,
    ],
  ],
  add_rank_tracking_keywords: [
    [
      "will spend credits on future recurring public Google searches",
      `will send ${BRIGHT_DATA} on every check`,
    ],
    [
      /, show the recurring estimate.*separately billed live fallback\./,
      " for how many, and pass its scheduledEstimate.costCredits as maxEstimatedScheduledCheckCredits.",
    ],
    ["tracked and billed separately", "tracked and searched separately"],
    [
      /Nominal queued credits per scheduled check.*$/,
      "scheduledEstimate.costCredits from estimate_rank_tracker_cost with additionalKeywords. Required for scheduled trackers. Nothing is billed: it limits how large each scheduled check may grow, and so the Bright Data requests it sends.",
    ],
  ],
  estimate_rank_tracker_cost: [
    [
      /Estimate rank tracker cost without spending credits.*$/,
      "Estimate the Bright Data requests a rank tracker sends, without starting a check: brightData gives them for one run_rank_tracker check and, for a scheduled tracker, for a month, against this server's monthly budget. Pass additionalKeywords before adding keywords to include them. Nothing is billed: costCredits is only the size of a check, for run_rank_tracker's maxCostCredits and, from scheduledEstimate, for add_rank_tracking_keywords' maxEstimatedScheduledCheckCredits.",
    ],
    [
      /projects its recurring per-check and monthly cost;[^.]*\./,
      "projects the requests of its scheduled checks.",
    ],
  ],
  run_rank_tracker: [
    [
      /This spends credits[^.]*\./,
      `No credits here: it sends ${BRIGHT_DATA}. Call estimate_rank_tracker_cost for how many, and pass its costCredits as maxCostCredits.`,
    ],
    [
      /Maximum credits the user approved.*$/,
      "costCredits from estimate_rank_tracker_cost. Nothing is billed: it limits the Bright Data requests the check may send. The run is rejected if keywords, devices or depth have grown since that estimate.",
    ],
  ],
  // The rest is about where the data comes from.
  get_business_profile: BUSINESS_IDENTIFIERS,
  get_business_reviews: [
    ...NO_TASKS,
    [/Billed per 10 reviews.*$/, "The price does not depend on it."],
    [
      /^Also collect the reviews Google shows.*$/,
      "No effect on this server, which reads Google reviews only.",
    ],
    [/ Ignored when includeOtherSources is true.*$/, ""],
  ],
  get_business_updates: NO_TASKS,
  get_domain_overview: [
    [
      "estimated organic traffic, organic keyword count, backlinks, and referring domains",
      "its real clicks (organicTraffic) and how many search queries show it (organicKeywords)",
    ],
    [
      /Overview metrics always cover.*$/,
      "Overview metrics cover exactly that scope.",
    ],
  ],
  get_domain_keyword_suggestions: [
    ["a competitor or reference domain", "one of the organization's own sites"],
    [
      "Competitor or reference domain or URL",
      "Domain or URL of one of the organization's own sites",
    ],
  ],
  get_ranked_keywords: [
    [
      /Accepts country-level DataForSEO Labs[^.]*\./,
      "Rows cover every country: location and language only choose the saved search volumes.",
    ],
  ],
  find_serp_competitors: [
    ["in a country-level DataForSEO Labs market", "in one country"],
  ],
  list_business_categories: [
    [
      /Lists the Google Business categories DataForSEO recognizes[^.]*\./,
      "Lists Google's own business categories from Business Profile when it is connected to the project, else the Google Places types. Neither counts businesses.",
    ],
  ],
};

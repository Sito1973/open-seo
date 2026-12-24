// Custom environment variable type definitions
// These extend the auto-generated Env interface from worker-configuration.d.ts

declare namespace Cloudflare {
  interface Env {
    R2: R2Bucket;
    // Browser Run binding for site-audit JavaScript rendering, audit worker
    // only. Inline import preserves the ambient Env augmentation.
    // oxlint-disable-next-line typescript-eslint/consistent-type-imports
    BROWSER?: import("@cloudflare/workers-types").BrowserRun;
    // Context.dev key: the rendering fallback when Browser Run fails or is
    // blocked, and the only renderer on Docker.
    CONTEXT_API_KEY?: string;
    OAUTH_KV: KVNamespace;

    // Durable Object backing the SAM in-app agent (see wrangler.jsonc).
    SAM_CHAT: DurableObjectNamespace;

    // Durable Object holding per-audit crawl scratch state (frontier, link
    // edges, page mirror). Bound ONLY in the open-seo-audit aux worker;
    // untyped here — getAuditScratchpad narrows the stub.
    AUDIT_SCRATCHPAD: DurableObjectNamespace;

    // Service binding to the audit worker's AuditEngine entrypoint (cancel +
    // GDPR erasure of scratchpad state). The inline import() is required: a
    // top-level import would turn this ambient file into a module and break
    // the global augmentation.
    // oxlint-disable-next-line typescript-eslint/consistent-type-imports
    AUDIT_ENGINE: Service<typeof import("./audit-worker").default>;

    AUTH_MODE?: "cloudflare_access" | "local_noauth" | "hosted";
    // local_noauth only: required by the web app (Basic login, any username)
    // and /mcp (Bearer or ?key=).
    SELFHOST_ACCESS_KEY?: string;
    BYPASS_EMAIL_VERIFICATION?: string;
    TEAM_DOMAIN?: string;
    POLICY_AUD?: string;
    POSTHOG_PUBLIC_KEY?: string;
    POSTHOG_HOST?: string;
    BETTER_AUTH_SECRET?: string;
    BETTER_AUTH_URL?: string;
    DATABASE_PROVIDER?: "d1" | "postgres";
    HYPERDRIVE?: {
      connectionString: string;
    };
    GOOGLE_CLIENT_ID?: string;
    GOOGLE_CLIENT_SECRET?: string;
    LOOPS_API_KEY?: string;
    LOOPS_TRANSACTIONAL_VERIFY_EMAIL_ID?: string;
    LOOPS_TRANSACTIONAL_RESET_PASSWORD_ID?: string;
    LOOPS_TRANSACTIONAL_INVITATION_ID?: string;
    AUTUMN_SECRET_KEY?: string;
    AUTUMN_WEBHOOK_SECRET?: string;
    // Dub referral conversion tracking (hosted only); all Dub code no-ops
    // when unset.
    DUB_API_KEY?: string;
    // HMAC secret for the operator-only GDPR storage-erasure endpoint.
    GDPR_ERASURE_SECRET?: string;

    // Cloudflare Turnstile — signup captcha (hosted only). Secret verifies
    // tokens server-side; site key is public and inlined into the client build.
    TURNSTILE_SECRET_KEY?: string;
    TURNSTILE_SITE_KEY?: string;

    // DataForSEO API Basic auth value (base64 of login:password)
    DATAFORSEO_API_KEY: string;
    // "backlinks" keeps DataForSEO to its Backlinks API on a self-hosted
    // install: every other feature then runs as without DATAFORSEO_API_KEY
    // (the stand-in keys below apply). Unset: DataForSEO serves everything.
    // Hosted ignores it.
    DATAFORSEO_SCOPE?: string;
    // With DATAFORSEO_SCOPE=backlinks, the Backlinks API requests allowed per
    // month (UTC), each of at most 1,000 rows. Defaults to 300.
    DATAFORSEO_BACKLINKS_MONTHLY_REQUESTS?: string;
    // Free PageSpeed Insights key, self-hosted only: the site audit's
    // Lighthouse checks while DATAFORSEO_API_KEY is unset, and the Chrome UX
    // Report (get_core_web_vitals) with or without DATAFORSEO_API_KEY.
    GOOGLE_PAGESPEED_API_KEY?: string;
    // Places API (New) key for the Maps rank grid, local SERP, business search
    // and place details. Used only on self-hosted installs without
    // DATAFORSEO_API_KEY.
    GOOGLE_PLACES_API_KEY?: string;
    // Bright Data SERP API key and zone for the live Google SERP behind rank
    // tracking, get_serp_results and find_serp_competitors. Used only on
    // self-hosted installs without DATAFORSEO_API_KEY.
    BRIGHTDATA_API_KEY?: string;
    BRIGHTDATA_SERP_ZONE?: string;
    // Google Ads API Keyword Planner for keyword volumes and ideas: its own
    // OAuth client (the Cloud project that holds the API access level), the
    // Ads account to read and, for an account reached through a manager, the
    // manager's ID. Used only on self-hosted installs without
    // DATAFORSEO_API_KEY.
    GOOGLE_ADS_CLIENT_ID?: string;
    GOOGLE_ADS_CLIENT_SECRET?: string;
    GOOGLE_ADS_CUSTOMER_ID?: string;
    GOOGLE_ADS_LOGIN_CUSTOMER_ID?: string;
    // SerpApi key for Google AI Mode answers in AI visibility tracking and for
    // search trends (Google Trends). Used only on self-hosted installs without
    // DATAFORSEO_API_KEY.
    SERPAPI_API_KEY?: string;
    // APIv3 key of a free Ahrefs account for the Backlinks tables' Domain
    // Rating column (Ahrefs' free endpoint). Unset: the column stays empty.
    AHREFS_API_KEY?: string;
    // Open PageRank key for the authority half of keyword difficulty
    // estimates. Unset: estimates use the local pack alone.
    OPENPAGERANK_API_KEY?: string;
    // treg (treg.to) key for the social network and Meta Ad Library MCP tools,
    // self-hosted only, with or without DATAFORSEO_API_KEY. treg bills its
    // prepaid balance for each call, so every call carries a cost ceiling and
    // a month stops at TREG_MONTHLY_BUDGET_USD (US dollars, default 2).
    TREG_API_KEY?: string;
    TREG_MONTHLY_BUDGET_USD?: string;
    AI_VISIBILITY_WORKFLOW: Workflow<
      (
        | { runId: string }
        | { setupProjectId: string; runSeededTracking?: boolean }
      ) & {
        customer: {
          organizationId: string;
          userId: string;
          userEmail: string;
          projectId?: string;
        };
      }
    >;

    // OpenRouter API key for the SAM in-app chat agent.
    OPENROUTER_API_KEY?: string;
    // Optional OpenRouter model slug override (defaults in openrouter.ts).
    OPENROUTER_MODEL?: string;
  }
}

interface ImportMetaEnv {
  readonly AUTH_MODE?: "cloudflare_access" | "local_noauth" | "hosted";
  readonly DATABASE_PROVIDER?: "d1" | "postgres";
  readonly BYPASS_EMAIL_VERIFICATION?: string;
  readonly POSTHOG_PUBLIC_KEY?: string;
  readonly POSTHOG_HOST?: string;
  readonly TURNSTILE_SITE_KEY?: string;
  readonly VITE_E2E_DOMAIN_FIXTURES?: string;
  readonly VITE_E2E_KEYWORD_FIXTURES?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "*.md?raw" {
  const content: string;
  export default content;
}

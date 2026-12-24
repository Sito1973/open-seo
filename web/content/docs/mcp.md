---
title: "Set up OpenSEO MCP"
description: "Connect OpenSEO MCP to Claude, Codex, and other AI clients."
---

OpenSEO MCP lets compatible AI clients call OpenSEO tools for keyword research, SERP inspection, local business research, competitive search intelligence, domain research, backlink overview, saved keywords, rank tracking, shared project context, and Google Search Console performance and URL inspection.

The hosted MCP server URL is:

```txt
https://app.openseo.so/mcp
```

The first connection sends you through OpenSEO login. After authorization, your MCP client can call OpenSEO tools with the project context and account scopes you approved. For headless environments and CI, [connect with an API key](#connect-with-an-api-key) instead.

For the most current setup UI and a copyable endpoint, open [Agent setup in OpenSEO](https://app.openseo.so/ai).

For setup prompts, plugin commands, and skill updates, see [Agent setup](/docs/agent-setup).

No account yet? Try the [free SEO tools](/tools).

## Claude Code

The [OpenSEO plugin](/docs/claude-code-plugin) is the preferred way to connect Claude Code — one install adds MCP and the public SEO skills together. Use the steps below only if you want MCP on its own.

Use user scope to make OpenSEO available across projects. Use local scope for the current repository.

```bash
claude mcp add --transport http --scope user openseo https://app.openseo.so/mcp
```

After adding the server, approve the OpenSEO login when prompted.

## Claude Desktop

1. Open Customize -> Connectors.
2. Click Add (or +), then choose Add custom connector.
3. Paste `https://app.openseo.so/mcp`.
4. Approve the OpenSEO login when prompted.

Claude Desktop custom connectors are available on Free, Pro, Max, Team, and Enterprise plans. Free plans support one custom connector.

## Cursor

1. Open Cursor Settings -> Tools & Integrations -> MCP Tools.
2. Click New MCP Server. Cursor opens `mcp.json`.
3. Add:

```json
{
  "mcpServers": {
    "openseo": {
      "url": "https://app.openseo.so/mcp"
    }
  }
}
```

4. Approve the OpenSEO login when prompted.

## Codex CLI

The [OpenSEO plugin](/docs/codex-plugin) is the preferred way to connect Codex CLI — one install adds MCP and the public SEO skills together. Use the steps below only if you want MCP on its own.

Run this in your terminal:

```bash
codex mcp add openseo --url https://app.openseo.so/mcp
```

Approve the login when prompted.

## Codex Desktop

1. Open Settings -> Integrations & MCP.
2. Click Add your own.
3. Paste `https://app.openseo.so/mcp`.
4. Approve the OpenSEO login when prompted.

## Connect with an API key

Use an API key in headless environments, CI, or clients where OAuth is inconvenient. API keys are personal: anything an agent does with your key acts as you in your workspace.

In the [OpenSEO app](https://app.openseo.so/settings), open **Settings -> API keys**, create a key, and copy it when it appears. It won't be shown again.

For Claude Code, run:

```bash
claude mcp add --transport http --scope user openseo https://app.openseo.so/mcp --header "Authorization: Bearer oseo_YOUR_KEY"
```

For Cursor, add `headers` to the server entry in `mcp.json`:

```json
{
  "mcpServers": {
    "openseo": {
      "url": "https://app.openseo.so/mcp",
      "headers": {
        "Authorization": "Bearer oseo_YOUR_KEY"
      }
    }
  }
}
```

For Codex CLI, put the key in an environment variable and reference it:

```bash
export OPENSEO_API_KEY=oseo_YOUR_KEY
codex mcp add openseo --url https://app.openseo.so/mcp --bearer-token-env-var OPENSEO_API_KEY
```

Any other client that supports custom HTTP headers can send `Authorization: Bearer oseo_YOUR_KEY` or `x-api-key: oseo_YOUR_KEY`.

## Available tools

OpenSEO MCP exposes tools for SEO research workflows:

- Research keywords with volume, difficulty, and CPC.
- Fetch live Google organic SERP results for keywords.
- Find exact keyword, page, rank, volume, CPC, intent, and traffic rows for a domain or page.
- Compare SERP competitors across a supplied keyword set.
- Search local businesses near a coordinate, filtering by rating, review count, or claimed status.
- Fetch one Maps or Local Finder SERP, and read Google Business Q&A when needed.
- Audit a Google Business Profile: categories, rating, hours, photos, and claim status.
- Collect Google reviews (including reviews from other sites) and Google Business posts.
- Look up valid Google Business category slugs. On a self-hosted install without DataForSEO, they come from your Google Business Profile connection, or from the Google Places types until you connect it.
- Check Google Maps rank at each point of a grid around a business.
- On a self-hosted install without DataForSEO, run the rank grid, Maps SERP, and local business search on the Google Places API instead, and read a competitor's Google Maps listing with up to 5 reviews. Your own listings' profile, reviews, and posts come from your Google Business Profile connection. Google Business Q&A is not available there, because Google retired it. See the [free Google APIs guide on GitHub](https://github.com/Sito1973/open-seo/blob/main/docs/SELF_HOSTING_GOOGLE_APIS.md).
- On a self-hosted install without DataForSEO, read live Google results for rank tracking, SERP results, and SERP competitors from Bright Data's SERP API, within its free monthly tier. SERP results include the first page's People Also Ask, featured snippet, AI Overview, knowledge panel, ads, and related searches. See the same guide.
- On a self-hosted install without DataForSEO, research keywords and hydrate keyword metrics with search volumes, ideas, and CPC in US dollars from your own Google Ads account's Keyword Planner, for a country or a city, with OpenSEO's own intent for Spanish keywords. Until Google approves Basic access, `research_keywords` returns your site's Search Console queries for each seed instead. See the same guide.
- On a self-hosted install without DataForSEO, get the domain overview, keyword suggestions, and ranked keywords of your own sites from their connected Search Console properties: real clicks and queries from the last 28 days, at no cost. See the same guide.
- Self-hosted only, with Bright Data: estimate keyword difficulty from a keyword's Google page (local pack reviews and, with a free Open PageRank key, the top 10's authority). Estimates are labeled "OpenSEO estimate" and also show in keyword research, saved keywords and rank trackers. See the same guide.
- Self-hosted only, with SerpApi: see whether people in a country or region search 1 to 5 terms more or less than before, from Google Trends, with related searches on request. Values are relative, from 0 to 100, never numbers of searches. See the same guide.
- Self-hosted only, with a treg key: read what a competitor publishes on Instagram, TikTok and Facebook and the ads a Facebook page runs, and follow the accounts you choose week by week. Without DataForSEO, the same key also reads other businesses' Google posts and their newest reviews. See the same guide.
- On a self-hosted install without DataForSEO, each tool's description names the provider a call uses instead of credits, or says the server has no source for it, so your assistant can skip it. `whoami` also lists what serves each section and the monthly budgets used.
- Hydrate keywords with search volume, difficulty, intent, CPC, and trends.
- List saved keywords from an OpenSEO project.
- Save useful keywords back to OpenSEO.
- Read rank tracker configs and latest keyword positions.
- Summarize a domain's organic footprint.
- Find keywords a domain already ranks for.
- Check backlink and referring-domain overview data.
- Explore a prompt in ChatGPT or compare answers and available citations across selected AI models. ChatGPT is the default; uncached answers use credits.
- Research questions about a keyword with ChatGPT's answers and cited sources (uses credits).
- Configure AI prompt tracking, preview cost, and start or pause scheduled checks.
- On a self-hosted install without DataForSEO, track Google AI Mode answers through SerpApi's free plan, with where each answer links its cited pages, and Google AI Overviews through Bright Data's free tier. See the [free Google APIs guide on GitHub](https://github.com/Sito1973/open-seo/blob/main/docs/SELF_HOSTING_GOOGLE_APIS.md).
- Read and export saved AI answers, trends, citations, and competitor appearances without using credits.
- Read first-party Google Search Console performance (clicks, impressions, CTR, position).
- Self-hosted only: compare real-user Core Web Vitals from the Chrome UX Report across your sites and competitors' with a free Google API key. See the [free Google APIs guide on GitHub](https://github.com/Sito1973/open-seo/blob/main/docs/SELF_HOSTING_GOOGLE_APIS.md).
- Self-hosted only: read your own Google Business Profile locations, reviews with your replies, daily performance and search terms. After you approve each change in chat, edit the listing, reply to reviews, publish posts and update the food menu. See the [Google Business Profile guide on GitHub](https://github.com/Sito1973/open-seo/blob/main/docs/SELF_HOSTING_GOOGLE_BUSINESS_PROFILE.md).
- Inspect index status, crawl, and canonical for specific URLs (up to 10 per call).
- Read and update a project's shared context: business, goal, positioning, writing preferences, competitors, key pages, and a research log (free, no credits).
- Save and read HTML reports on a project (free, no credits). New reports are private. On hosted OpenSEO, explicitly ask the agent to publish with `set_report_sharing` (`public: true`) or revoke the link (`public: false`). `get_report` returns `report.shareUrl` for an existing public link, or `null` when unavailable.
- List a project's report templates, and save a reusable report brief to the project (free, no credits).

## What to do after setup

See the [AI Visibility guide](/docs/ai-visibility) for supported engines, research coverage, and costs.

Once OpenSEO MCP is connected, [set up OpenSEO Agent Skills](/docs/skills/setup). MCP gives your agent access to OpenSEO data. Skills are separate `SKILL.md` files that tell your agent how to use that data for specific SEO jobs.

Start with one focused workflow instead of asking your agent to "do SEO" broadly.

- Use [SEO project setup](/docs/skills/seo-project-setup) to save your goals, positioning, competitors, and key pages to your project context, so every other skill reuses them.
- Use [SEO coach](/docs/skills/seo-coach) if you are new to SEO or are not sure which workflow to run first.
- Use [AI Prompt Research](/docs/skills/ai-prompt-research) to find questions and cited sources before choosing what to track.
- Use [AI Visibility Audit](/docs/skills/ai-visibility-audit) to investigate why competitors appear and which changes to try.
- Use [keyword research](/docs/skills/keyword-research) to discover keyword opportunities.
- Use [competitive landscape](/docs/skills/competitive-landscape) to map a market before choosing competitors or pages.
- Use [competitor analysis](/docs/skills/competitor-analysis) to study one competitor.
- Use [keyword clustering](/docs/skills/keyword-clustering) to turn keywords into page groups.
- Use [link prospecting](/docs/skills/link-prospecting) to find outreach prospects for a linkable asset.

## Troubleshooting

If your client cannot connect, check that the server URL is exactly `https://app.openseo.so/mcp`.

If Codex reports `Authorization server response missing required issuer: expected https://app.openseo.so`, upgrade Codex CLI or the Codex desktop app to 0.147.0 or later. Codex 0.143 through 0.146 drop the issuer from the OAuth callback. You can also [connect with an API key](#connect-with-an-api-key) instead of OAuth.

If authorization fails, disconnect the OpenSEO server in your client, add it again, and repeat the login flow.

If your agent cannot find a project, ask it to list OpenSEO projects first and use the returned project ID in later tool calls.

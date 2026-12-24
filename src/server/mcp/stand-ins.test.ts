import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { expect, it, vi } from "vitest";
import { createWorkersOAuthMcpProps } from "./context";
import { createOpenSeoMcpServer } from "./server";
import { STAND_IN_TEXTS } from "./stand-in-texts";

vi.mock("cloudflare:workers", () => ({
  env: {},
  waitUntil: vi.fn(),
  DurableObject: class {
    readonly ctx = null;
  },
}));

// "uses no credits", "no collection credits", "not credits".
const DENIAL = /\b(?:no|not)(?: \w+)? credits\b/gi;

// Nothing bills credits where stand-ins run, so a tool or a parameter may
// mention them only to deny them, and a tool whose section has no source here
// says so first.
it("replaces every credit claim on a server with stand-ins", async () => {
  const server = createOpenSeoMcpServer(
    createWorkersOAuthMcpProps({
      userId: "user_test",
      userEmail: "test@example.com",
      organizationId: "org_test",
      baseUrl: "https://open-seo.test",
    }),
    {
      selfHosted: true,
      standIns: {
        brightData: true,
        places: false,
        keywordPlanner: true,
        serpApi: false,
        openPageRank: false,
        pageSpeed: false,
        googleOAuth: false,
        model: false,
        ahrefs: false,
        dataforseoBacklinks: false,
        treg: false,
      },
    },
  );
  const client = new Client({ name: "stand-in-descriptions", version: "1" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const { tools } = await client.listTools();
    const description = (name: string) =>
      tools.find((tool) => tool.name === name)?.description;

    expect(
      tools
        .filter((tool) =>
          /\bcredits?\b/i.test(JSON.stringify(tool).replace(DENIAL, "")),
        )
        .map((tool) => tool.name),
    ).toEqual([]);
    // A text reworded in its tool stops matching, and its false claim is back.
    for (const [name, texts] of Object.entries(STAND_IN_TEXTS)) {
      const listed = JSON.stringify(tools.find((tool) => tool.name === name));
      for (const [, here] of texts) expect(listed).toContain(here);
    }
    expect(description("get_serp_results")).toContain(
      "one Bright Data request per 10 results of depth",
    );
    expect(description("get_domain_overview")).toContain(
      "PROVIDER_NOT_CONFIGURED",
    );
    // Whether Google Ads is connected depends on the user, unknown here.
    expect(description("get_keyword_metrics")).not.toContain(
      "PROVIDER_NOT_CONFIGURED",
    );
    expect(description("explore_prompt")).toMatch(
      /^Prompt Explorer has no source on this server/,
    );
    // Not a DataForSEO tool, but it says the same when its key is not set.
    expect(description("get_instagram_profile")).toMatch(
      /^Competitors' Instagram, TikTok, Facebook and Meta ads has no source on this server, so calls fail with PROVIDER_NOT_CONFIGURED: Set TREG_API_KEY/,
    );
    // A business name always fails without DataForSEO.
    expect(
      tools.find((tool) => tool.name === "get_business_updates"),
    ).toHaveProperty(
      "inputSchema.properties.businessName.description",
      expect.stringContaining("pass placeId instead"),
    );
    expect(client.getInstructions()).toContain("bills no credits");
  } finally {
    await client.close();
    await server.close();
  }
});

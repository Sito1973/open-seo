import { z } from "zod";
import {
  MAX_SOCIAL_ACCOUNTS,
  SocialTrackingService,
} from "@/server/features/social-tracking/services/SocialTrackingService";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import { formatMcpTable } from "@/server/mcp/table";
import {
  UNTRUSTED_TEXT_NOTE,
  accountText,
  countText,
  plural,
  requireTregKey,
} from "@/server/mcp/tools/treg-shared";
import { formatCount, formatUsd } from "@/shared/format";

// The weekly history of the social accounts a project follows. Choosing them
// and reading what was saved cost nothing: scheduledSocialChecks.ts pays treg
// for each weekly reading.

const accountSchema = z.object({
  network: z.enum(["instagram", "tiktok", "facebook"]),
  account: z
    .string()
    .min(1)
    .max(200)
    .describe(
      "Its handle, with or without @, or its profile or page URL: elasador.co. Not a business name.",
    ),
});

const updateInputSchema = {
  projectId: projectIdSchema,
  add: z
    .array(
      accountSchema.extend({
        businessName: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe(
            "The business behind it, written the same for its accounts on every network.",
          ),
        isOwn: z
          .boolean()
          .default(false)
          .describe("true for the project's own account, not a competitor's."),
      }),
    )
    .max(MAX_SOCIAL_ACCOUNTS)
    .default([])
    .describe(
      "Accounts to follow. One already followed takes this businessName and isOwn and keeps its history.",
    ),
  remove: z
    .array(accountSchema)
    .max(MAX_SOCIAL_ACCOUNTS)
    .default([])
    .describe(
      "Accounts to stop following. Their history is deleted for good. Applied before add.",
    ),
} as const;

export const updateSocialTrackingTool = {
  name: "update_social_tracking",
  config: {
    title: "Update social tracking",
    description: `Chooses the public social accounts a project follows week by week, its competitors' and its own, on Instagram, TikTok and Facebook: up to ${MAX_SOCIAL_ACCOUNTS}. OpenSEO reads each one once a week and get_social_history shows how its followers, its pace and its best posts change. No source gives past follower counts, so those start when an account is added. Removing an account also deletes its whole history, which cannot be recovered: confirm with the user first. An entry that cannot be applied comes back in errors with its reason, and the others are saved. Whether an account exists is only known at its first reading, within the hour: get_social_history then shows its figures, or the error. This call costs nothing. Each weekly reading pays treg between a tenth and a third of a US cent, from this server's monthly treg budget, and one that fails is tried again the next day; estimatedMonthlyUsd is the total for every account followed. Self-hosted installs with TREG_API_KEY only.`,
    inputSchema: updateInputSchema,
    outputSchema: z.looseObject({
      accounts: z.array(looseObjectOutputSchema),
      removed: z.array(looseObjectOutputSchema),
      errors: z.array(looseObjectOutputSchema),
      estimatedMonthlyUsd: z.number(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      // An account it adds is then read from its network every week.
      openWorldHint: true,
      // remove deletes an account's history.
      destructiveHint: true,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof updateInputSchema>>, context) => {
      // Without a key an account would never be read, but can be removed.
      if (args.add.length > 0) await requireTregKey();
      const { accounts, removed, errors, estimatedMonthlyUsd } =
        await SocialTrackingService.updateAccounts(args.projectId, args);

      const lines = [
        ...errors.map(
          ({ network, account, error }) =>
            `Not applied: ${network} "${account}". ${error}`,
        ),
        ...removed.map(
          ({ network, account }) =>
            `Removed with its history: ${network} ${account}.`,
        ),
      ];
      if (accounts.length === 0) {
        lines.push("This project follows no social accounts.");
      } else {
        lines.push(
          `This project follows ${plural(accounts.length, "social account")}. One reading of each a week costs about ${formatUsd(estimatedMonthlyUsd)} a month of this server's treg budget.`,
          formatMcpTable(accounts, [
            { header: "business", value: (row) => row.businessName },
            { header: "network", value: (row) => row.network },
            { header: "account", value: (row) => row.account },
            { header: "own", value: (row) => row.isOwn },
            { header: "last read", value: (row) => row.lastCheckedAt },
            { header: "next reading", value: (row) => row.nextCheckAt },
            {
              header: "error",
              value: (row) => row.lastError,
              format: accountText(200),
            },
          ]),
          "An account just added is read within the hour. get_social_history then shows its figures, or why it could not be read.",
        );
      }
      return mcpResponse({
        text: lines.join("\n"),
        meta: buildProjectMeta(context, args.projectId),
        structuredContent: { accounts, removed, errors, estimatedMonthlyUsd },
      });
    },
  ),
};

const historyInputSchema = {
  projectId: projectIdSchema,
  days: z
    .number()
    .int()
    .min(28)
    .max(365)
    .default(90)
    .describe("The range, in days back from today. Default 90."),
} as const;

type FollowedAccount = Awaited<
  ReturnType<typeof SocialTrackingService.getHistory>
>["accounts"][number];

const names = (accounts: FollowedAccount[]) =>
  accounts
    .map((row) => `${row.businessName} (${row.network} ${row.account})`)
    .join(", ");

type Change = NonNullable<FollowedAccount["followers"]>["range"];

const changeCell = (value: Change | undefined) =>
  value &&
  `${value.change > 0 ? "+" : ""}${formatCount(value.change)} since ${value.since}`;

type Pace = NonNullable<FollowedAccount["posts"]>["pace"]["range"];

const paceCell = (value: Pace | undefined) =>
  value && `${value.perWeek} (${value.posts} since ${value.since})`;

export const getSocialHistoryTool = {
  name: "get_social_history",
  config: {
    title: "Get social history",
    description: `Shows how the social accounts a project follows have changed, from the reading OpenSEO saves of each one every week: update_social_tracking chooses them. Per account: followers at the last reading (now, readOn) and their change over about a week, about a month and the range, and the same for the posts on its profile (totalPosts, Instagram only); posts a week over the last 4 weeks and over the range, to see who publishes more than before; average likes, comments and plays of its latest 12 posts; days between its last post and that reading; the 3 best posts of the range by likes, comments and shares, with their links; when it was last read, and lastError when a reading failed. Nothing is guessed: a change is null without a reading that far back, so an account read once (readings: 1) shows none yet, and a pace counts only from its since date, the day from which every post is known, and is null when that is one post, or fewer than 5 within a week. TikTok rounds counts from about 10,000 (12,300 or 1.2 million), so a small change in its followers reads as 0 and then as a jump: read it over the range. An Instagram reading lists the latest 12 posts: for an account that publishes more than that in a week, totalPosts tells more than the pace. Facebook gives no follower count and few posts a reading. Costs nothing: it only reads what is saved. ${UNTRUSTED_TEXT_NOTE}`,
    inputSchema: historyInputSchema,
    outputSchema: z.looseObject({
      days: z.number(),
      since: z.string(),
      accounts: z.array(looseObjectOutputSchema),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof historyInputSchema>>, context) => {
      const { since, accounts } = await SocialTrackingService.getHistory(
        args.projectId,
        args.days,
      );
      return mcpResponse({
        text: historyText(accounts, args.days, since),
        meta: buildProjectMeta(context, args.projectId),
        structuredContent: { days: args.days, since, accounts },
      });
    },
  ),
};

function historyText(
  accounts: FollowedAccount[],
  days: number,
  since: string,
): string {
  if (accounts.length === 0) {
    return "This project follows no social accounts yet. Add them with update_social_tracking.";
  }
  const lines = [
    `${plural(accounts.length, "social account")} followed, over the last ${days} days (since ${since.slice(0, 10)}):`,
    formatMcpTable(accounts, [
      { header: "business", value: (row) => row.businessName },
      { header: "network", value: (row) => row.network },
      { header: "account", value: (row) => row.account },
      { header: "own", value: (row) => row.isOwn },
      { header: "followers", value: (row) => countText(row.followers?.now) },
      {
        header: "followers in a week",
        value: (row) => changeCell(row.followers?.week),
      },
      {
        header: "followers in a month",
        value: (row) => changeCell(row.followers?.month),
      },
      {
        header: "followers in the range",
        value: (row) => changeCell(row.followers?.range),
      },
      {
        header: "posts on profile",
        value: (row) => countText(row.totalPosts?.now),
      },
      {
        header: "posts on profile in the range",
        value: (row) => changeCell(row.totalPosts?.range),
      },
      {
        header: "posts a week, last 4 weeks",
        value: (row) => paceCell(row.posts?.pace.last4Weeks),
      },
      {
        header: "posts a week, range",
        value: (row) => paceCell(row.posts?.pace.range),
      },
      {
        header: "average likes",
        value: (row) => countText(row.posts?.averages.likes),
      },
      {
        header: "average comments",
        value: (row) => countText(row.posts?.averages.comments),
      },
      {
        header: "average plays",
        value: (row) => countText(row.posts?.averages.plays),
      },
      {
        header: "days since last post",
        value: (row) => row.posts?.daysSinceLastPost,
      },
      { header: "last read", value: (row) => row.lastCheckedAt?.slice(0, 10) },
    ]),
  ];

  for (const row of accounts.filter(({ lastError }) => lastError)) {
    lines.push(
      `Could not be read in full: ${names([row])}. ${row.lastError} Next try: ${row.nextCheckAt.slice(0, 10)}.`,
    );
  }
  const unread = accounts.filter((row) => !row.readings && !row.lastError);
  if (unread.length > 0) {
    lines.push(
      `Not read yet: ${names(unread)}. The first reading comes within an hour of adding an account.`,
    );
  }
  const readOnce = accounts.filter((row) => row.readings === 1);
  if (readOnce.length > 0) {
    lines.push(
      `Read only once, so there is no change to show yet: ${names(readOnce)}.`,
    );
  }

  const best = accounts.flatMap(({ businessName, network, posts }) =>
    (posts?.best ?? []).map((post) => ({ businessName, network, ...post })),
  );
  if (best.length > 0) {
    lines.push(
      "Best posts of the range, by likes, comments and shares:",
      formatMcpTable(best, [
        { header: "business", value: (row) => row.businessName },
        { header: "network", value: (row) => row.network },
        { header: "date", value: (row) => row.publishedAt.slice(0, 10) },
        { header: "type", value: (row) => row.kind },
        { header: "likes", value: (row) => countText(row.likes) },
        { header: "comments", value: (row) => countText(row.comments) },
        { header: "shares", value: (row) => countText(row.shares) },
        { header: "plays", value: (row) => countText(row.plays) },
        { header: "url", value: (row) => row.url },
        {
          header: "text",
          value: (row) => row.text,
          format: accountText(100),
        },
      ]),
    );
  }
  return lines.join("\n");
}

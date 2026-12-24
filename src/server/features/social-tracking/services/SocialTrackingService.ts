import { groupByProp, round, sumBy } from "remeda";
import { AppError } from "@/server/lib/errors";
import {
  facebookPageUrl,
  instagramProfileUrl,
  parseFacebookPage,
  parseInstagramUsername,
  parseTiktokUsername,
  tiktokProfileUrl,
} from "@/server/lib/socialHandles";
import { scheduledChecksPerMonth } from "@/shared/rank-tracking";
import {
  SocialTrackingRepository as repo,
  type SocialAccount,
} from "../repositories/SocialTrackingRepository";
import { countHistory, postHistory } from "./socialHistory";

/** Keeps an answer readable; treg's monthly budget is what limits the spend. */
export const MAX_SOCIAL_ACCOUNTS = 25;

// checkUsd is what one check costs at treg's catalog prices, rounded up. An
// Instagram check is three calls (profile, posts and reel plays), the others
// are one.
const NETWORKS = {
  instagram: {
    parse: parseInstagramUsername,
    url: instagramProfileUrl,
    checkUsd: 0.003,
  },
  tiktok: {
    parse: parseTiktokUsername,
    url: tiktokProfileUrl,
    checkUsd: 0.001,
  },
  facebook: {
    parse: parseFacebookPage,
    url: facebookPageUrl,
    checkUsd: 0.0015,
  },
};

type AccountEntry = Pick<SocialAccount, "network"> & {
  /** A handle or a URL, as the caller wrote it. */
  account: string;
};

/**
 * Stops and starts following accounts. An entry that cannot be applied comes
 * back in `errors` with its reason, and the others are saved.
 */
async function updateAccounts(
  projectId: string,
  changes: {
    remove: AccountEntry[];
    add: (AccountEntry & Pick<SocialAccount, "businessName" | "isOwn">)[];
  },
) {
  const errors: (AccountEntry & { error: string })[] = [];
  const reject = ({ network, account }: AccountEntry, error: string) =>
    errors.push({ network, account, error });
  const readHandle = (entry: AccountEntry) => {
    try {
      return NETWORKS[entry.network].parse(entry.account);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      reject(entry, error.message);
      return null;
    }
  };

  // Removals first, so a project at its limit can swap accounts in one call.
  const removed: AccountEntry[] = [];
  for (const entry of changes.remove) {
    const { network } = entry;
    const handle = readHandle(entry);
    if (!handle) continue;
    if (await repo.removeAccount({ projectId, network, handle }))
      removed.push({ network, account: handle });
    else reject(entry, "This project does not follow this account.");
  }

  const followed = new Set(
    (await repo.listAccounts(projectId)).map(
      ({ network, handle }) => `${network} ${handle}`,
    ),
  );
  const added: Parameters<typeof repo.followAccounts>[1] = [];
  for (const entry of changes.add) {
    const { network, businessName, isOwn } = entry;
    const handle = readHandle(entry);
    if (!handle) continue;
    const key = `${network} ${handle}`;
    if (!followed.has(key) && followed.size >= MAX_SOCIAL_ACCOUNTS) {
      reject(
        entry,
        `A project can follow ${MAX_SOCIAL_ACCOUNTS} accounts. Remove one first.`,
      );
      continue;
    }
    followed.add(key);
    added.push({ network, handle, businessName, isOwn });
  }
  await repo.followAccounts(projectId, added);

  const accounts = await repo.listAccounts(projectId);
  return {
    accounts: accounts.map(describeAccount),
    removed,
    errors,
    estimatedMonthlyUsd: round(
      sumBy(accounts, ({ network }) => NETWORKS[network].checkUsd) *
        scheduledChecksPerMonth("weekly"),
      4,
    ),
  };
}

const describeAccount = (account: SocialAccount) => ({
  network: account.network,
  account: account.handle,
  url: NETWORKS[account.network].url(account.handle),
  businessName: account.businessName,
  isOwn: account.isOwn,
  lastCheckedAt: account.lastCheckedAt,
  lastError: account.lastError,
  nextCheckAt: account.nextCheckAt,
});

/** What the project's accounts did over the last `days` days. */
async function getHistory(projectId: string, days: number) {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const [accounts, allSnapshots, allPosts] = await Promise.all([
    repo.listAccounts(projectId),
    repo.listSnapshots(projectId),
    repo.listPosts(projectId, since),
  ]);
  const snapshots = groupByProp(allSnapshots, "accountId");
  const posts = groupByProp(allPosts, "accountId");
  return {
    since,
    accounts: accounts.map((account) => {
      const readings = snapshots[account.id] ?? [];
      return {
        ...describeAccount(account),
        readings: readings.length,
        followers: countHistory(readings, "followers", since),
        totalPosts: countHistory(readings, "postsCount", since),
        posts: postHistory(posts[account.id] ?? [], since),
      };
    }),
  };
}

export const SocialTrackingService = { updateAccounts, getHistory } as const;

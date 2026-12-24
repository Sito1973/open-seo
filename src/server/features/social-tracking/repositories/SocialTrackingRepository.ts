import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gte,
  isNull,
  lte,
  sql,
} from "drizzle-orm";
import { db } from "@/db";
import { runBatch } from "@/db/runBatch";
import {
  projects,
  socialAccounts,
  socialPosts,
  socialSnapshots,
} from "@/db/schema";

export type SocialAccount = typeof socialAccounts.$inferSelect;
export type SocialSnapshot = typeof socialSnapshots.$inferSelect;
export type SocialPost = typeof socialPosts.$inferSelect;

/** The project's own accounts first, then the others by business. */
async function listAccounts(projectId: string) {
  return db
    .select()
    .from(socialAccounts)
    .where(eq(socialAccounts.projectId, projectId))
    .orderBy(
      desc(socialAccounts.isOwn),
      asc(socialAccounts.businessName),
      asc(socialAccounts.network),
    );
}

/**
 * Follows accounts, their first check due at once. One already followed takes
 * the new name and owner, and keeps its history and its next check.
 */
async function followAccounts(
  projectId: string,
  accounts: Pick<
    SocialAccount,
    "network" | "handle" | "businessName" | "isOwn"
  >[],
) {
  const now = new Date().toISOString();
  await runBatch((tx) =>
    accounts.map((account) =>
      tx
        .insert(socialAccounts)
        .values({
          ...account,
          id: crypto.randomUUID(),
          projectId,
          nextCheckAt: now,
          createdAt: now,
        })
        .onConflictDoUpdate({
          target: [
            socialAccounts.projectId,
            socialAccounts.network,
            socialAccounts.handle,
          ],
          set: { businessName: account.businessName, isOwn: account.isOwn },
        }),
    ),
  );
}

/** Deletes an account and, by cascade, its history. False when it was not followed. */
async function removeAccount(
  account: Pick<SocialAccount, "projectId" | "network" | "handle">,
) {
  const removed = await db
    .delete(socialAccounts)
    .where(
      and(
        eq(socialAccounts.projectId, account.projectId),
        eq(socialAccounts.network, account.network),
        eq(socialAccounts.handle, account.handle),
      ),
    )
    .returning({ id: socialAccounts.id });
  return removed.length > 0;
}

/** Accounts of active projects whose next check has come, oldest first. */
async function listDue(now: string, limit: number) {
  return db
    .select(getTableColumns(socialAccounts))
    .from(socialAccounts)
    .innerJoin(projects, eq(projects.id, socialAccounts.projectId))
    .where(
      and(lte(socialAccounts.nextCheckAt, now), isNull(projects.archivedAt)),
    )
    .orderBy(asc(socialAccounts.nextCheckAt))
    .limit(limit);
}

/**
 * Moves the next check of a due account. False when another tick moved it
 * first, so one check is paid for once.
 */
async function claimDue(
  account: Pick<SocialAccount, "id" | "nextCheckAt">,
  claim: Pick<SocialAccount, "nextCheckAt" | "lastError">,
) {
  const claimed = await db
    .update(socialAccounts)
    .set(claim)
    .where(
      and(
        eq(socialAccounts.id, account.id),
        eq(socialAccounts.nextCheckAt, account.nextCheckAt),
      ),
    )
    .returning({ id: socialAccounts.id });
  return claimed.length > 0;
}

async function setLastError(accountId: string, lastError: string) {
  await db
    .update(socialAccounts)
    .set({ lastError })
    .where(eq(socialAccounts.id, accountId));
}

/** Saves what one check read, all of it or nothing. */
async function saveReading(input: {
  accountId: string;
  readAt: string;
  followers: number | null;
  postsCount: number | null;
  posts: Omit<SocialPost, "accountId" | "firstSeenAt" | "lastSeenAt">[];
  lastError: string | null;
  /** Left out, the check keeps the retry its claim set. */
  nextCheckAt?: string;
}) {
  const { accountId, readAt, followers, postsCount } = input;
  await runBatch((tx) => [
    tx
      .insert(socialSnapshots)
      .values({
        accountId,
        capturedOn: readAt.slice(0, 10),
        followers,
        postsCount,
      })
      .onConflictDoUpdate({
        target: [socialSnapshots.accountId, socialSnapshots.capturedOn],
        set: { followers, postsCount },
      }),
    ...input.posts.map((post) =>
      tx
        .insert(socialPosts)
        .values({ ...post, accountId, firstSeenAt: readAt, lastSeenAt: readAt })
        .onConflictDoUpdate({
          target: [socialPosts.accountId, socialPosts.postId],
          // A figure this reading lacks, such as a hidden like count or the
          // plays when only that call failed, keeps its last known value.
          set: {
            likes: sql`coalesce(excluded.likes, ${socialPosts.likes})`,
            comments: sql`coalesce(excluded.comments, ${socialPosts.comments})`,
            shares: sql`coalesce(excluded.shares, ${socialPosts.shares})`,
            plays: sql`coalesce(excluded.plays, ${socialPosts.plays})`,
            lastSeenAt: readAt,
          },
        }),
    ),
    tx
      .update(socialAccounts)
      .set({
        lastCheckedAt: readAt,
        lastError: input.lastError,
        nextCheckAt: input.nextCheckAt,
      })
      .where(eq(socialAccounts.id, accountId)),
  ]);
}

/** Every reading of the project's accounts, oldest first. */
async function listSnapshots(projectId: string) {
  return db
    .select(getTableColumns(socialSnapshots))
    .from(socialSnapshots)
    .innerJoin(socialAccounts, eq(socialAccounts.id, socialSnapshots.accountId))
    .where(eq(socialAccounts.projectId, projectId))
    .orderBy(asc(socialSnapshots.capturedOn));
}

/**
 * The posts of the project's accounts that some reading since `since` listed,
 * newest first. A post not listed since then was not published since then.
 */
async function listPosts(projectId: string, since: string) {
  return db
    .select(getTableColumns(socialPosts))
    .from(socialPosts)
    .innerJoin(socialAccounts, eq(socialAccounts.id, socialPosts.accountId))
    .where(
      and(
        eq(socialAccounts.projectId, projectId),
        gte(socialPosts.lastSeenAt, since),
      ),
    )
    .orderBy(desc(socialPosts.publishedAt));
}

export const SocialTrackingRepository = {
  listAccounts,
  followAccounts,
  removeAccount,
  listDue,
  claimDue,
  setLastError,
  saveReading,
  listSnapshots,
  listPosts,
};

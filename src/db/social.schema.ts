import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { projects } from "./app.schema";

// The public social accounts a project follows, its competitors' and its own,
// read once a week through treg (scheduledSocialChecks.ts).
//
// No Google data may ever enter these tables: ratings, reviews and listing
// figures are only read live, by the owner's decision and because Google's
// terms do not allow keeping them.
export const socialAccounts = sqliteTable(
  "social_accounts",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    network: text("network", {
      enum: ["instagram", "tiktok", "facebook"],
    }).notNull(),
    // As server/lib/socialHandles.ts reads it, so a handle and its URL are one
    // account.
    handle: text("handle").notNull(),
    businessName: text("business_name").notNull(),
    // The project's own account, not a competitor's.
    isOwn: integer("is_own", { mode: "boolean" }).notNull().default(false),
    nextCheckAt: text("next_check_at").notNull(),
    lastCheckedAt: text("last_checked_at"),
    // Why the last check failed, or what it could not read.
    lastError: text("last_error"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("social_accounts_project_network_handle_idx").on(
      t.projectId,
      t.network,
      t.handle,
    ),
    index("social_accounts_due_idx").on(t.nextCheckAt),
  ],
);

// One row per account and UTC day it was read. A figure its network does not
// give is null: TikTok's number of posts, and both on Facebook.
export const socialSnapshots = sqliteTable(
  "social_snapshots",
  {
    accountId: text("account_id")
      .notNull()
      .references(() => socialAccounts.id, { onDelete: "cascade" }),
    capturedOn: text("captured_on").notNull(),
    followers: integer("followers"),
    postsCount: integer("posts_count"),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.capturedOn] })],
);

// The posts those readings listed, with the figures of the last one that did.
export const socialPosts = sqliteTable(
  "social_posts",
  {
    accountId: text("account_id")
      .notNull()
      .references(() => socialAccounts.id, { onDelete: "cascade" }),
    // The network's own id, or Instagram's code.
    postId: text("post_id").notNull(),
    url: text("url"),
    // photo, reel, carousel or video; null on Facebook, which does not say.
    kind: text("kind"),
    publishedAt: text("published_at"),
    // Cut to 500 characters.
    text: text("text"),
    // Every reaction, on Facebook.
    likes: integer("likes"),
    comments: integer("comments"),
    shares: integer("shares"),
    plays: integer("plays"),
    firstSeenAt: text("first_seen_at").notNull(),
    lastSeenAt: text("last_seen_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.postId] })],
);

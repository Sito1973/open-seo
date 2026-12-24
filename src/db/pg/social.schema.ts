import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { projects } from "./app.schema";

// Keep these definitions structurally identical to ../social.schema.ts, which
// says what each column holds. No Google data may ever enter these tables.
export const socialAccounts = pgTable(
  "social_accounts",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    network: text("network", {
      enum: ["instagram", "tiktok", "facebook"],
    }).notNull(),
    handle: text("handle").notNull(),
    businessName: text("business_name").notNull(),
    isOwn: boolean("is_own").notNull().default(false),
    nextCheckAt: text("next_check_at").notNull(),
    lastCheckedAt: text("last_checked_at"),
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

export const socialSnapshots = pgTable(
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

export const socialPosts = pgTable(
  "social_posts",
  {
    accountId: text("account_id")
      .notNull()
      .references(() => socialAccounts.id, { onDelete: "cascade" }),
    postId: text("post_id").notNull(),
    url: text("url"),
    kind: text("kind"),
    publishedAt: text("published_at"),
    text: text("text"),
    likes: integer("likes"),
    comments: integer("comments"),
    shares: integer("shares"),
    plays: integer("plays"),
    firstSeenAt: text("first_seen_at").notNull(),
    lastSeenAt: text("last_seen_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.postId] })],
);

CREATE TABLE `social_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`network` text NOT NULL,
	`handle` text NOT NULL,
	`business_name` text NOT NULL,
	`is_own` integer DEFAULT false NOT NULL,
	`next_check_at` text NOT NULL,
	`last_checked_at` text,
	`last_error` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `social_accounts_project_network_handle_idx` ON `social_accounts` (`project_id`,`network`,`handle`);--> statement-breakpoint
CREATE INDEX `social_accounts_due_idx` ON `social_accounts` (`next_check_at`);--> statement-breakpoint
CREATE TABLE `social_posts` (
	`account_id` text NOT NULL,
	`post_id` text NOT NULL,
	`url` text,
	`kind` text,
	`published_at` text,
	`text` text,
	`likes` integer,
	`comments` integer,
	`shares` integer,
	`plays` integer,
	`first_seen_at` text NOT NULL,
	`last_seen_at` text NOT NULL,
	PRIMARY KEY(`account_id`, `post_id`),
	FOREIGN KEY (`account_id`) REFERENCES `social_accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `social_snapshots` (
	`account_id` text NOT NULL,
	`captured_on` text NOT NULL,
	`followers` integer,
	`posts_count` integer,
	PRIMARY KEY(`account_id`, `captured_on`),
	FOREIGN KEY (`account_id`) REFERENCES `social_accounts`(`id`) ON UPDATE no action ON DELETE cascade
);

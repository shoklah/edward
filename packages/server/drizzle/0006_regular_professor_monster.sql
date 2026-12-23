CREATE TABLE `summary_pages` (
	`hash` text PRIMARY KEY NOT NULL,
	`html` text NOT NULL,
	`text` text NOT NULL,
	`bytes` integer NOT NULL,
	`stored_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `imports` ADD `change_summaries` text;
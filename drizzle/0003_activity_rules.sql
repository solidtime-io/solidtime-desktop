CREATE TABLE `activity_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`priority` integer DEFAULT 0 NOT NULL,
	`app_pattern` text,
	`app_match` text DEFAULT 'equals' NOT NULL,
	`title_pattern` text,
	`title_match` text DEFAULT 'contains' NOT NULL,
	`url_pattern` text,
	`url_match` text DEFAULT 'contains' NOT NULL,
	`organization_id` text NOT NULL,
	`project_id` text,
	`task_id` text,
	`description` text,
	`billable` integer DEFAULT false NOT NULL,
	`merge_gap_minutes` integer DEFAULT 5 NOT NULL,
	`min_duration_minutes` integer DEFAULT 5 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rule_suggestion_dismissals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`rule_id` integer NOT NULL,
	`start` text NOT NULL,
	`end` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`rule_id`) REFERENCES `activity_rules`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_rule_suggestion_dismissals_rule_end` ON `rule_suggestion_dismissals` (`rule_id`,`end`);
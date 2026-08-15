ALTER TABLE `merchants` ADD `ecommercePlatform` varchar(40);--> statement-breakpoint
ALTER TABLE `merchants` ADD `shopDomain` varchar(200);--> statement-breakpoint
ALTER TABLE `merchants` ADD `connectionStatus` enum('not_connected','connected','error') DEFAULT 'not_connected' NOT NULL;--> statement-breakpoint
ALTER TABLE `merchants` ADD `webhookSecret` varchar(128);
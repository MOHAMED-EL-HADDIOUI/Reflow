ALTER TABLE `returns` ADD `externalId` varchar(128);--> statement-breakpoint
ALTER TABLE `returns` ADD `ingestionSource` varchar(40) DEFAULT 'manual' NOT NULL;
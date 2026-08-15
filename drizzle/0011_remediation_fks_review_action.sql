ALTER TABLE `returns` MODIFY COLUMN `recommendedAction` enum('refund','exchange','resale','refurbish','liquidation','review') NOT NULL;--> statement-breakpoint
ALTER TABLE `fraudRules` ADD `amountBaseline` decimal(10,2) DEFAULT '500' NOT NULL;--> statement-breakpoint
ALTER TABLE `returns` ADD `amountBaseline` decimal(10,2) DEFAULT '500' NOT NULL;--> statement-breakpoint
ALTER TABLE `pilotMetrics` ADD CONSTRAINT `pilot_metrics_merchant_period_unique` UNIQUE(`merchantId`,`periodStart`,`periodEnd`);--> statement-breakpoint
ALTER TABLE `auditLogs` ADD CONSTRAINT `auditLogs_merchantId_merchants_id_fk` FOREIGN KEY (`merchantId`) REFERENCES `merchants`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `auditLogs` ADD CONSTRAINT `auditLogs_actorUserId_users_id_fk` FOREIGN KEY (`actorUserId`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fraudRuleVersions` ADD CONSTRAINT `fraudRuleVersions_merchantId_merchants_id_fk` FOREIGN KEY (`merchantId`) REFERENCES `merchants`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fraudRules` ADD CONSTRAINT `fraudRules_merchantId_merchants_id_fk` FOREIGN KEY (`merchantId`) REFERENCES `merchants`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pilotMetrics` ADD CONSTRAINT `pilotMetrics_merchantId_merchants_id_fk` FOREIGN KEY (`merchantId`) REFERENCES `merchants`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `returnDecisions` ADD CONSTRAINT `returnDecisions_returnId_returns_id_fk` FOREIGN KEY (`returnId`) REFERENCES `returns`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `returnDecisions` ADD CONSTRAINT `returnDecisions_decidedBy_users_id_fk` FOREIGN KEY (`decidedBy`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `returnEvents` ADD CONSTRAINT `returnEvents_returnId_returns_id_fk` FOREIGN KEY (`returnId`) REFERENCES `returns`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `returns` ADD CONSTRAINT `returns_merchantId_merchants_id_fk` FOREIGN KEY (`merchantId`) REFERENCES `merchants`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `teamInvitations` ADD CONSTRAINT `teamInvitations_merchantId_merchants_id_fk` FOREIGN KEY (`merchantId`) REFERENCES `merchants`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `users` ADD CONSTRAINT `users_merchantId_merchants_id_fk` FOREIGN KEY (`merchantId`) REFERENCES `merchants`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `returns_merchant_id_idx` ON `returns` (`merchantId`);--> statement-breakpoint
CREATE INDEX `returns_merchant_created_at_idx` ON `returns` (`merchantId`,`createdAt`);
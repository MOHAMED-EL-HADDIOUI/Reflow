CREATE TABLE `auditLogs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`merchantId` int,
	`actorUserId` int,
	`requestId` varchar(64),
	`level` enum('info','error') NOT NULL DEFAULT 'info',
	`event` varchar(160) NOT NULL,
	`payload` text NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `auditLogs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `audit_logs_merchant_created_at_idx` ON `auditLogs` (`merchantId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `audit_logs_event_created_at_idx` ON `auditLogs` (`event`,`createdAt`);
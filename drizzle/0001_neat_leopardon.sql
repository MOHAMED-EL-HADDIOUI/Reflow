CREATE TABLE `merchants` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(160) NOT NULL,
	`slug` varchar(160) NOT NULL,
	`industry` varchar(120),
	`currency` varchar(3) NOT NULL DEFAULT 'EUR',
	`onboardingCompleted` int NOT NULL DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `merchants_id` PRIMARY KEY(`id`),
	CONSTRAINT `merchants_slug_unique` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `pilotMetrics` (
	`id` int AUTO_INCREMENT NOT NULL,
	`merchantId` int NOT NULL,
	`periodStart` timestamp NOT NULL,
	`periodEnd` timestamp NOT NULL,
	`returnRate` decimal(5,2) NOT NULL,
	`csat` decimal(5,2) NOT NULL,
	`repeatPurchaseRate` decimal(5,2) NOT NULL,
	`recoveredValue` decimal(12,2) NOT NULL,
	`savings` decimal(12,2) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `pilotMetrics_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `returnDecisions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`returnId` int NOT NULL,
	`action` varchar(80) NOT NULL,
	`note` text,
	`decidedBy` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `returnDecisions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `returnEvents` (
	`id` int AUTO_INCREMENT NOT NULL,
	`returnId` int NOT NULL,
	`type` varchar(80) NOT NULL,
	`label` varchar(240) NOT NULL,
	`detail` text,
	`actor` varchar(120),
	`occurredAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `returnEvents_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `returns` (
	`id` int AUTO_INCREMENT NOT NULL,
	`merchantId` int NOT NULL,
	`orderNumber` varchar(64) NOT NULL,
	`customerName` varchar(160) NOT NULL,
	`customerEmail` varchar(320),
	`productName` varchar(240) NOT NULL,
	`reason` enum('defect','change_of_mind','damaged','wrong_variant','fraud_suspected') NOT NULL,
	`status` enum('new','review','approved','processing','completed','escalated') NOT NULL DEFAULT 'new',
	`amount` decimal(10,2) NOT NULL,
	`riskScore` int NOT NULL DEFAULT 0,
	`riskBand` enum('low','review','high') NOT NULL DEFAULT 'low',
	`recommendedAction` enum('refund','exchange','resale','refurbish','liquidation') NOT NULL,
	`recoverableValue` decimal(10,2) NOT NULL DEFAULT '0',
	`recoveryChannel` varchar(80),
	`customerReturnRate` decimal(5,2) NOT NULL DEFAULT '0',
	`returnCount90d` int NOT NULL DEFAULT 0,
	`crossAccountSignal` int NOT NULL DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `returns_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `users` ADD `merchantId` int;
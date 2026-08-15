CREATE TABLE `fraudRuleVersions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`merchantId` int NOT NULL,
	`ruleName` varchar(160) NOT NULL,
	`snapshot` text NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `fraudRuleVersions_id` PRIMARY KEY(`id`)
);

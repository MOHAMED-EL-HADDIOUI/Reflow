CREATE TABLE `fraudRules` (
	`id` int AUTO_INCREMENT NOT NULL,
	`merchantId` int NOT NULL,
	`name` varchar(160) NOT NULL,
	`lowThreshold` int NOT NULL DEFAULT 34,
	`reviewThreshold` int NOT NULL DEFAULT 70,
	`customerHistoryWeight` int NOT NULL DEFAULT 35,
	`frequencyWeight` int NOT NULL DEFAULT 25,
	`valueWeight` int NOT NULL DEFAULT 15,
	`crossAccountWeight` int NOT NULL DEFAULT 15,
	`temporalWeight` int NOT NULL DEFAULT 10,
	`active` int NOT NULL DEFAULT 1,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `fraudRules_id` PRIMARY KEY(`id`)
);

import { int, mysqlEnum, mysqlTable, text, timestamp, varchar, decimal, uniqueIndex, index } from "drizzle-orm/mysql-core";

export const merchants = mysqlTable("merchants", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 160 }).notNull(),
  slug: varchar("slug", { length: 160 }).notNull().unique(),
  industry: varchar("industry", { length: 120 }),
  currency: varchar("currency", { length: 3 }).default("EUR").notNull(),
  ecommercePlatform: varchar("ecommercePlatform", { length: 40 }),
  shopDomain: varchar("shopDomain", { length: 200 }),
  connectionStatus: mysqlEnum("connectionStatus", ["not_connected", "connected", "error"]).default("not_connected").notNull(),
  webhookSecret: varchar("webhookSecret", { length: 128 }),
  onboardingCompleted: int("onboardingCompleted").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin", "analyst"]).default("user").notNull(),
  merchantId: int("merchantId").references(() => merchants.id),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export const returns = mysqlTable("returns", {

  id: int("id").autoincrement().primaryKey(),
  merchantId: int("merchantId").notNull().references(() => merchants.id),
  orderNumber: varchar("orderNumber", { length: 64 }).notNull(),
  externalId: varchar("externalId", { length: 128 }),
  ingestionSource: varchar("ingestionSource", { length: 40 }).default("manual").notNull(),
  customerName: varchar("customerName", { length: 160 }).notNull(),
  customerEmail: varchar("customerEmail", { length: 320 }),
  productName: varchar("productName", { length: 240 }).notNull(),
  reason: mysqlEnum("reason", ["defect", "change_of_mind", "damaged", "wrong_variant", "fraud_suspected"]).notNull(),
  status: mysqlEnum("status", ["new", "review", "approved", "processing", "completed", "escalated"]).default("new").notNull(),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  riskScore: int("riskScore").default(0).notNull(),
  riskBand: mysqlEnum("riskBand", ["low", "review", "high"]).default("low").notNull(),
  recommendedAction: mysqlEnum("recommendedAction", ["refund", "exchange", "resale", "refurbish", "liquidation", "review"]).notNull(),
  recoverableValue: decimal("recoverableValue", { precision: 10, scale: 2 }).default("0").notNull(),
  recoveryChannel: varchar("recoveryChannel", { length: 80 }),
  customerReturnRate: decimal("customerReturnRate", { precision: 5, scale: 2 }).default("0").notNull(),
  returnCount90d: int("returnCount90d").default(0).notNull(),
  crossAccountSignal: int("crossAccountSignal").default(0).notNull(),
  amountBaseline: decimal("amountBaseline", { precision: 10, scale: 2 }).default("500").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  merchantExternalIdUnique: uniqueIndex("returns_merchant_external_id_unique").on(table.merchantId, table.externalId),
  merchantIdIdx: index("returns_merchant_id_idx").on(table.merchantId),
  merchantCreatedAtIdx: index("returns_merchant_created_at_idx").on(table.merchantId, table.createdAt),
}));

export const returnEvents = mysqlTable("returnEvents", {
  id: int("id").autoincrement().primaryKey(),
  returnId: int("returnId").notNull().references(() => returns.id),
  type: varchar("type", { length: 80 }).notNull(),
  label: varchar("label", { length: 240 }).notNull(),
  detail: text("detail"),
  actor: varchar("actor", { length: 120 }),
  occurredAt: timestamp("occurredAt").defaultNow().notNull(),
});

export const returnDecisions = mysqlTable("returnDecisions", {
  id: int("id").autoincrement().primaryKey(),
  returnId: int("returnId").notNull().references(() => returns.id),
  action: varchar("action", { length: 80 }).notNull(),
  note: text("note"),
  decidedBy: int("decidedBy").references(() => users.id),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const pilotMetrics = mysqlTable("pilotMetrics", {
  id: int("id").autoincrement().primaryKey(),
  merchantId: int("merchantId").notNull().references(() => merchants.id),
  periodStart: timestamp("periodStart").notNull(),
  periodEnd: timestamp("periodEnd").notNull(),
  returnRate: decimal("returnRate", { precision: 5, scale: 2 }).notNull(),
  csat: decimal("csat", { precision: 5, scale: 2 }).notNull(),
  repeatPurchaseRate: decimal("repeatPurchaseRate", { precision: 5, scale: 2 }).notNull(),
  recoveredValue: decimal("recoveredValue", { precision: 12, scale: 2 }).notNull(),
  savings: decimal("savings", { precision: 12, scale: 2 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => ({
  merchantPeriodUnique: uniqueIndex("pilot_metrics_merchant_period_unique").on(table.merchantId, table.periodStart, table.periodEnd),
}));

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Return = typeof returns.$inferSelect;
export type InsertReturn = typeof returns.$inferInsert;
export type Merchant = typeof merchants.$inferSelect;
export type PilotMetric = typeof pilotMetrics.$inferSelect;
export type ReturnEvent = typeof returnEvents.$inferSelect;
export type ReturnDecision = typeof returnDecisions.$inferSelect;


export const fraudRules = mysqlTable("fraudRules", {
  id: int("id").autoincrement().primaryKey(),
  merchantId: int("merchantId").notNull().references(() => merchants.id),
  name: varchar("name", { length: 160 }).notNull(),
  lowThreshold: int("lowThreshold").default(34).notNull(),
  reviewThreshold: int("reviewThreshold").default(70).notNull(),
  customerHistoryWeight: int("customerHistoryWeight").default(35).notNull(),
  frequencyWeight: int("frequencyWeight").default(25).notNull(),
  valueWeight: int("valueWeight").default(15).notNull(),
  crossAccountWeight: int("crossAccountWeight").default(15).notNull(),
  temporalWeight: int("temporalWeight").default(10).notNull(),
  amountBaseline: decimal("amountBaseline", { precision: 10, scale: 2 }).default("500").notNull(),
  active: int("active").default(1).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type FraudRule = typeof fraudRules.$inferSelect;

export const rateLimitBuckets = mysqlTable("rateLimitBuckets", {
  key: varchar("key", { length: 255 }).primaryKey(),
  count: int("count").default(0).notNull(),
  resetAt: timestamp("resetAt").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type RateLimitBucket = typeof rateLimitBuckets.$inferSelect;

export const auditLogs = mysqlTable("auditLogs", {
  id: int("id").autoincrement().primaryKey(),
  merchantId: int("merchantId").references(() => merchants.id),
  actorUserId: int("actorUserId").references(() => users.id),
  requestId: varchar("requestId", { length: 64 }),
  level: mysqlEnum("level", ["info", "error"]).default("info").notNull(),
  event: varchar("event", { length: 160 }).notNull(),
  payload: text("payload").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => ({
  merchantCreatedAtIdx: index("audit_logs_merchant_created_at_idx").on(table.merchantId, table.createdAt),
  eventCreatedAtIdx: index("audit_logs_event_created_at_idx").on(table.event, table.createdAt),
}));

export type AuditLog = typeof auditLogs.$inferSelect;


export const teamInvitations = mysqlTable("teamInvitations", {
  id: int("id").autoincrement().primaryKey(),
  merchantId: int("merchantId").notNull().references(() => merchants.id),
  email: varchar("email", { length: 320 }).notNull(),
  role: mysqlEnum("role", ["admin", "analyst"]).default("analyst").notNull(),
  token: varchar("token", { length: 96 }).notNull().unique(),
  status: mysqlEnum("status", ["pending", "accepted", "revoked"]).default("pending").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
});


export const fraudRuleVersions = mysqlTable("fraudRuleVersions", {
  id: int("id").autoincrement().primaryKey(),
  merchantId: int("merchantId").notNull().references(() => merchants.id),
  ruleName: varchar("ruleName", { length: 160 }).notNull(),
  snapshot: text("snapshot").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

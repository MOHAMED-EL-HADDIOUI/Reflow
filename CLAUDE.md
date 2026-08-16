# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Reflow is a merchant-facing returns-intelligence SaaS: return triage, explainable fraud scoring, and value-recovery recommendations. The UI is in **French** (labels, error messages, and tRPC error strings live in French — keep it that way). Built from a Manus template: React 19 + Vite client, Express 5 + tRPC 11 server, Drizzle ORM, Manus OAuth auth.

## Commands

Package manager is **pnpm** (pinned via `packageManager`); scripts use POSIX shell syntax (`NODE_ENV=...` prefix) — on Windows run them under Git Bash or the Bash tool, not PowerShell cmdlets.

```bash
pnpm install                # deps
pnpm dev                    # dev server: NODE_ENV=development tsx watch server/_core/index.ts
pnpm check                  # tsc --noEmit (tests excluded from tsconfig)
pnpm test                   # vitest run — all tests (server/**/*.test.ts + client)
pnpm test server/returns.rules.test.ts   # single test file
pnpm test -t "score"        # filter by test name
pnpm build                  # vite build → dist/public + esbuild server → dist/index.js
pnpm start                  # production: NODE_ENV=production node dist/index.js
pnpm format                 # prettier --write .
pnpm db:push                # drizzle-kit generate && drizzle-kit migrate
npx drizzle-kit push --force  # fresh-DB fallback: committed chain omits 0000_*.sql, so migrate fails on an empty database; this syncs the schema directly
pnpm fraud:evaluate         # fraud-scoring benchmark (tsx scripts/fraud-evaluation.ts)
pnpm e2e:smoke              # HTTP smoke; requires running server + BASE_URL=http://127.0.0.1:3000
./scripts/run-functional-load.sh   # authenticated multi-instance load test — reads private .env only, never commit its inputs
```

Full CI parity (per `docs/ci-validation.md`): `pnpm check && pnpm test && pnpm build && pnpm fraud:evaluate`, then start `pnpm dev` and run `BASE_URL=http://127.0.0.1:3000 pnpm e2e:smoke`. The smoke accepts `/healthz` 200 **or 503** — 503 means degraded database availability, not a failure of the endpoint contract. The Shopify live smoke test is intentionally skipped.

## Architecture

### Layout

- `server/_core/` — **template-managed infrastructure** (auth/context, oauth, express bootstrap, observability). Application routers compose on top of it; treat it as read-mostly.
- `server/routers.ts` — the entire business API (`appRouter`: `auth`, `dashboard`, `returns`, `ingestion`, `rules`, `team`, `integration`, `audit`, plus `system` and `commerce` sub-routers). One large file by design — procedure definitions, role checks, rate limits, and audit calls all live here.
- `server/routers/commerce.ts` — Shopify Storefront integration (separate file).
- `server/db.ts` — **the only Drizzle access point**. All queries are exported functions returning `{ persisted, reason }`-style results; routers throw when `persisted` is false.
- `server/ingestion.ts` — CSV parsing, webhook payload parsing (native `reflow` + `shopify` providers), HMAC signature verification (`verifyWebhookSignature` / `verifyShopifyWebhookSignature`), and `toRowInsert` normalization.
- `shared/` — isomorphic domain logic imported by both sides via `@shared/*`: `returns.ts` holds the fraud-score math (`calculateFraudScore`, `recommendAction`, `estimateRecovery`), `commerce/types.ts`, `metrics.ts`.
- `client/src/` — Vite root is `client/` (see `vite.config.ts`); `@/*` → `client/src/*`. Routing is **wouter** (patched via `patches/wouter@3.7.1.patch`), pages lazy-loaded from `App.tsx`, shadcn/Radix UI kit in `components/`, tRPC react-query client.
- `drizzle/schema.ts` — Drizzle schema source (MySQL via `mysql2`); `drizzle/000N_*.sql` are committed migrations, `drizzle/migrations/` is a gitkeep placeholder.

### Domain flow

Returns arrive via webhook (`ingestion.webhook` procedure: per-merchant rate limit → secret lookup → provider-specific signature check → parse → `importReturnsForMerchant`) or CSV import. Fraud scoring combines five weighted signals (customer history 35, 90-day frequency 25, order value 15, cross-account 15, temporal anomaly 10) with merchant-configurable weights that **must sum to 100** and thresholds that must be strictly increasing (`lowThreshold < reviewThreshold`) — enforced in `rules.updateFraud`. `enrichReturn` in `routers.ts` renders the score breakdown and timeline for the UI and must stay consistent with the shared scoring functions.

### Cross-cutting server conventions

- Procedures use `requestId()` + `assertDistributedRateLimit(key, limit, windowMs)` + `audit()`/`auditError()` from `_core/observability`; audits persist to the `auditLogs` table via `db.ts`.
- Roles: `admin`, `analyst` (see `shared`); role gates are inline in procedures, not middleware. `protectedProcedure` requires a session user (`@shared/const` `COOKIE_NAME` cookie, JWT via `JWT_SECRET`).
- Multi-tenancy: every merchant-scoped query takes `ctx.user.merchantId ?? null` and filters at the DB layer; never expose cross-merchant rows.
- Persistence failures must throw (router contract) — do not return silent `persisted: false`.

### Environment

`server/_core/env.ts` centralizes env vars; production requires `JWT_SECRET` (≥32 chars), `DATABASE_URL`, `OAUTH_SERVER_URL`, `VITE_APP_ID`, `BUILT_IN_FORGE_API_URL`, `BUILT_IN_FORGE_API_KEY`. Optional `OWNER_OPEN_ID`: the OAuth openId granted `admin` at first upsert (`upsertUser` in `db.ts`). Optional Shopify probe vars: `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_STOREFRONT_API_ACCESS_TOKEN`. `.env.example` documents all of these — copy it to `.env` when setting up. `.env*` is gitignored — never commit env, session cookies, merchant ids, or webhook secrets.

### Docker local stack

`docker compose up` starts MySQL 8 (`db`, database `reflow`) plus the app (`app`) on port 3000 from the multi-stage `Dockerfile`. Migrations are **not** auto-applied — run `pnpm db:push` against the stack's database once it is healthy.

## Conventions

- Prettier: 80-col, double quotes, semicolons, es5 trailing commas, LF, arrow parens avoided (`pnpm format`).
- Strict TypeScript, `moduleResolution: bundler`; path aliases `@/*` and `@shared/*` must be used in imports (configured in `tsconfig.json`, `vite.config.ts`, and `vitest.config.ts` — keep all three in sync if changed).
- `tsconfig.json` excludes `**/*.test.ts`, so tests aren't checked by `pnpm check` — vitest compiles them on run.
- The repo **is a git repository** since the 2026-08 audit (baseline + 7 remediation commits on `main`, ending in `ci(ops)`); commit messages end with `Co-Authored-By: Claude <noreply@anthropic.com>`. GitHub/branch-protection setup guidance lives in `docs/github-setup.md`.

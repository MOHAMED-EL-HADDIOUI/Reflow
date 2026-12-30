 <div align="center">
  <img src="assets/logo.svg" width="88" height="88" alt="Reflow logo" />

  <h1>Reflow</h1>
  <p><strong>Returns intelligence for modern commerce.</strong></p>
  <p>Catch risk. Route returns. Recover more value.</p>

  <p>
    <a href="#why-reflow">Why Reflow</a> ·
    <a href="#capabilities">Capabilities</a> ·
    <a href="#how-it-works">How it works</a> ·
    <a href="#getting-started">Get started</a> ·
    <a href="#security">Security</a>
  </p>

  [![CI](https://github.com/MOHAMED-EL-HADDIOUI/Reflow/actions/workflows/ci.yml/badge.svg)](https://github.com/MOHAMED-EL-HADDIOUI/Reflow/actions/workflows/ci.yml)
  ![Node.js 24](https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white)
  ![pnpm 10](https://img.shields.io/badge/pnpm-10-F69220?logo=pnpm&logoColor=white)
  [![License: MIT](https://img.shields.io/badge/License-MIT-6658f5.svg)](LICENSE)
</div>

---

## Why Reflow?

A return is more than a refund. It is an operational decision involving customer experience, fraud exposure, inventory condition, and recoverable value.

Most teams see the refund. Reflow helps them see the decision behind it.

**Reflow is a returns decision-support platform** that brings intake, explainable risk scoring, disposition recommendations, and value-recovery estimates into one merchant workspace.

> **The idea:** make every return understandable, every recommendation actionable, and every human decision traceable.

## Capabilities

| Capability | What it does |
| --- | --- |
| **Unified intake** | Import returns from CSV or receive signed webhooks. French and English return-reason labels are supported. |
| **Explainable risk scoring** | Evaluate five configurable signals and show the contribution of each signal to the final score. |
| **Smart disposition** | Recommend refund, exchange, resale, refurbishment, liquidation, or human review. |
| **Value recovery** | Estimate the value that may be recovered based on the proposed action and item condition. |
| **Merchant workspace** | Track return status, risk bands, KPIs, decision history, and operational activity. |
| **Team governance** | Separate Admin and Analyst roles, email-bound invitations, merchant-scoped data access, and an audit trail. |
| **Shopify Storefront adapter** | Read products and collections, and create or manage carts through the Storefront API. |

The merchant remains in control: high-risk returns are routed to human review rather than being automatically approved for a refund.

## How it works

```mermaid
flowchart LR
    A["CSV import / signed webhook"] --> B["Validate & normalize"]
    B --> C["Five-signal risk score"]
    C --> D["Disposition recommendation"]
    D --> E{"High risk?"}
    E -->|Yes| F["Human review"]
    E -->|No| G["Merchant workflow"]
    F --> H["Decision & audit event"]
    G --> H
    H --> I["Recovery estimate"]
    I --> J["Dashboard & return timeline"]
```

### The scoring model

Reflow uses a **deterministic, explainable rules engine**. It is not a trained machine-learning model, and it does not hide its reasoning behind an opaque prediction.

Default signal weights:

| Signal | Default weight |
| --- | ---: |
| Customer return history | 35% |
| Return frequency over 90 days | 25% |
| Order value | 15% |
| Cross-account activity | 15% |
| Timing anomaly | 10% |
| **Total** | **100%** |

Merchants can configure weights and risk thresholds. The score is bounded from 0 to 100, with default low-risk and human-review thresholds of 34 and 70.

**Important:** this score is a configurable heuristic, not a guarantee that a transaction is fraudulent. It should be validated and tuned against each merchant's historical outcomes before being used for operational decisions.

### Recovery estimates, not accounting results

Reflow estimates recoverable value using action-specific planning multipliers and an item-condition factor. These multipliers are assumptions in the current implementation, not measured outcomes from live merchants. Treat the resulting figures as decision-support estimates until they are calibrated against actual resale, exchange, refurbishment, and liquidation results.

## Technology

| Layer | Technologies |
| --- | --- |
| Frontend | React 19 · Vite · TypeScript · Tailwind CSS 4 · Radix / shadcn/ui · wouter |
| API | Express 5 · tRPC 11 · Zod · TanStack Query · SuperJSON |
| Persistence | MySQL 8 · Drizzle ORM |
| Commerce | Shopify Storefront API |
| Quality | Vitest · Prettier · strict TypeScript |
| Delivery | Docker · Docker Compose · GitHub Actions · pnpm |

## Architecture

The application keeps the user interface, API contracts, domain rules, and persistence concerns separated.

```text
client/
  React workspace, merchant dashboard, return workflows
       |
       v
server/
  Express + tRPC routers
  ingestion, authentication, team, audit, commerce
       |
       +------ shared/
       |       fraud scoring, recommendations, metrics, domain types
       |
       +------ server/_core/
       |       sessions, environment, Shopify adapter, observability
       |
       v
drizzle/
  MySQL schema and versioned migrations
```

Useful entry points:

- `client/src/pages/` — merchant-facing screens.
- `server/routers.ts` and `server/routers/` — API procedures.
- `server/ingestion.ts` — CSV parsing and signed webhook verification.
- `shared/returns.ts` — fraud scoring, recommendations, recovery estimates.
- `drizzle/schema.ts` — persistence model.
- `docs/` — audit reports, validation notes, and integration documentation.

## Getting started

### Requirements

- Node.js 24 (the version used by the Docker image and CI).
- pnpm 10.4.1 (pinned through `packageManager`).
- MySQL 8.

### 1. Clone and install

```bash
git clone https://github.com/MOHAMED-EL-HADDIOUI/Reflow.git
cd Reflow

corepack enable
pnpm install --frozen-lockfile
```

### 2. Configure the environment

```bash
cp .env.example .env
```

Set at least a MySQL `DATABASE_URL` and a strong `JWT_SECRET` (32 characters or more). Configure the OAuth and Forge API values required by the flows you intend to run. For Docker Compose's MySQL service, also set `MYSQL_ROOT_PASSWORD` and `MYSQL_PASSWORD` in `.env`.

Do not commit `.env` or real credentials.

### 3. Start MySQL

You can use an existing MySQL 8 instance, or start the database service from the Compose file:

```bash
docker compose up -d db
```

Make sure `DATABASE_URL` points to that database and uses the `reflow_app` credentials configured in Compose.

### 4. Apply migrations and run the app

```bash
pnpm db:push   # generate pending Drizzle migrations and apply them
pnpm dev       # http://localhost:3000
```

### Production build

```bash
pnpm build
pnpm start
```

Production startup validates the required configuration, including `JWT_SECRET`, `DATABASE_URL`, `OAUTH_SERVER_URL`, `VITE_APP_ID`, `BUILT_IN_FORGE_API_URL`, and `BUILT_IN_FORGE_API_KEY`. See [`.env.example`](.env.example) and `server/_core/env.ts`.

A multi-stage Node 24 Dockerfile is included. The Compose app service must receive the required application secrets as well as its database connection before it can start in production mode.

## Validation

Run the same core checks used by the GitHub Actions workflow:

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm build
pnpm fraud:evaluate
```

The CI workflow also runs a dependency audit and uses a MySQL 8 service for database-backed tests.

For a local HTTP smoke test, start the app first and then run:

```bash
BASE_URL=http://127.0.0.1:3000 pnpm e2e:smoke
```

The authenticated functional-load script is separate and reads private configuration from `.env` only. Run it only against an environment you control.

## Security

Security controls implemented in the codebase include:

- Constant-time HMAC verification for signed webhooks.
- AES-256-GCM encryption for webhook secrets at rest.
- SHA-256 hashing for invitation tokens.
- Merchant-scoped data access and database-backed role checks.
- Rate limiting, secure session-cookie settings, and production security headers.
- Least-privilege database credentials in the Docker and CI configurations.

**Security status:** the repository includes a [security audit report](docs/security-audit-report.md) dated 15 August 2026. That report records dependency and deployment-validation findings requiring follow-up. It is historical evidence, not a current security certification. Re-run dependency and security checks, review the findings, and validate the deployed configuration before using real merchant data.

## Contributing

Contributions are welcome.

1. Create a feature branch from `main`.
2. Keep merchant-facing UI copy in French, consistent with the current product.
3. Run `pnpm check`, `pnpm test`, `pnpm build`, and `pnpm fraud:evaluate`.
4. Open a pull request with a clear description and relevant test evidence.

Never commit environment files, session cookies, merchant identifiers, access tokens, or webhook secrets.

## License

Reflow is distributed under the [MIT License](LICENSE).

## Author

**Mohamed El Haddioui**

- Portfolio: [mohamedelhaddioui.netlify.app](https://mohamedelhaddioui.netlify.app/)
- LinkedIn: [mohamed-el-haddioui](https://www.linkedin.com/in/mohamed-el-haddioui-ba8ba8170/)
- GitHub: [@MOHAMED-EL-HADDIOUI](https://github.com/MOHAMED-EL-HADDIOUI)

---

<div align="center">

**Reflow** — because a return should trigger a better decision, not just another refund.

</div>

<div align="center">
  <img width="128" height="128" alt="logo" src="https://github.com/user-attachments/assets/11b9cd6d-edd9-4aa4-ae06-f6d49e320dc8" /><svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8a7dff"/>
      <stop offset="1" stop-color="#5749e7"/>
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="120" height="120" rx="30" fill="url(#g)"/>
  <g fill="none" stroke="#ffffff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round">
    <path d="M38 52 A30 30 0 0 1 90 52"/>
    <path d="M90 76 A30 30 0 0 1 38 76"/>
  </g>
  <g fill="#ffffff">
    <path d="M90 36 L104 54 L82 58 Z"/>
    <path d="M38 92 L24 74 L46 70 Z"/>
  </g>
  <circle cx="64" cy="64" r="9" fill="#ffffff"/>
</svg>



# Reflow

**Returns intelligence for modern merchants.**
Every return triaged in seconds. Every fraud signal explained. Every euro recovered.

[![CI](https://github.com/MOHAMED-EL-HADDIOUI/Reflow/actions/workflows/ci.yml/badge.svg)](https://github.com/MOHAMED-EL-HADDIOUI/Reflow/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%3E%3D18-5FA04E?logo=node.js&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-10.4.1-F69220?logo=pnpm&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-6658f5.svg)](LICENSE)

</div>

---

Returns are where e-commerce quietly loses margin — and where most teams fly blind. **Reflow turns that blind spot into a decision engine**: it ingests every return, scores its fraud risk with a transparent formula you control, and tells you exactly what to do with it — refund, resell, refurbish, or escalate to a human.

> **Built with explainability first.** A score is useless if nobody trusts it, so Reflow shows *why* — every signal, every weight, every threshold. Your analysts see the reasoning, not just the verdict.

## ✨ Features

- 📥 **Unified ingestion** — CSV import (French & English headers) or signed webhooks, with a native `reflow` format and a Shopify provider out of the box.
- 🧠 **Explainable fraud scoring** — five weighted signals (customer return history 35, 90-day frequency 25, order value 15, cross-account activity 15, temporal anomaly 10) with merchant-configurable weights and thresholds. Nothing is a black box.
- ⚖️ **Actionable recommendations** — every return lands on a decision: `refund`, `resale`, `refurbish`, `liquidation`, or `review`. Suspicious returns are routed to humans, never auto-refunded.
- 💶 **Value recovery engine** — estimates the recoverable value of every return and the channel to get it back.
- 🛡️ **Security by default** — constant-time HMAC verification, AES-256-GCM webhook-secret encryption at rest, hashed invite tokens, rate limiting, CSP/HSTS, multi-tenant isolation at the query layer, and a full security-audit remediation history.
- 👥 **Team & roles** — `admin` / `analyst` roles, email-bound invitations, and a complete audit trail of every action.
- 📊 **Merchant dashboard** — live KPIs, risk bands, status tracking, and a detail view with score breakdown and return timeline. UI in French 🇫🇷.
- 🔌 **Shopify Storefront integration** — optional live probe of your storefront connection.

## 🏗️ Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19 · Vite · TypeScript · Tailwind CSS 4 · shadcn/ui (Radix) · wouter routing · tRPC client + react-query |
| Backend | Express 5 · tRPC 11 (superjson) · Node 18+ |
| Data | MySQL 8 · Drizzle ORM (migrations committed) |
| Auth & sessions | Manus OAuth · JWT (HS256, 24h TTL) in HttpOnly cookies |
| Quality | Vitest · Prettier · strict TypeScript (`pnpm check`) |
| Ops | Docker Compose · GitHub Actions CI · Dependabot |

## 🚀 Getting started

### Prerequisites

- **Node.js 18+** and **pnpm** (the repo pins `pnpm@10.4.1` via `packageManager` — corepack will use the right version)
- A **MySQL 8** instance — or just Docker, and the compose stack below provides it

### Option A — Docker (fastest)

```bash
# 1. Clone
git clone https://github.com/MOHAMED-EL-HADDIOUI/Reflow.git
cd Reflow

# 2. Configure — copy the template and fill in your secrets
cp .env.example .env        # Windows: copy .env.example .env

# 3. Start MySQL + the app on port 3000
docker compose up

# 4. Apply the schema once the db container is healthy
pnpm db:push
```

> Docker credentials come from your environment (`MYSQL_ROOT_PASSWORD`, `MYSQL_PASSWORD`) — nothing is hardcoded. See `.env.example` for the full list of required variables.

### Option B — local Node + your own MySQL

```bash
git clone https://github.com/MOHAMED-EL-HADDIOUI/Reflow.git
cd Reflow
pnpm install

cp .env.example .env        # set DATABASE_URL, JWT_SECRET, OAuth/Forge vars

pnpm db:push                # create the schema (or: drizzle-kit generate && migrate)
pnpm dev                    # http://localhost:3000
```

On a **fresh database**, `pnpm db:push` syncs the schema directly (the committed migration chain omits the initial `0000_*.sql`, so a plain migrate expects an already-initialized database).

### Production

```bash
pnpm build      # Vite client → dist/public · esbuild server → dist/index.js
pnpm start      # NODE_ENV=production node dist/index.js
```

Production boot **fails fast** unless `JWT_SECRET` (≥32 chars), `DATABASE_URL`, `OAUTH_SERVER_URL`, `VITE_APP_ID`, and the Forge API variables are set — see `server/_core/env.ts`.

## 🧪 Validation & tests

The full CI-parity chain:

```bash
pnpm check                 # strict TypeScript
pnpm test                  # Vitest unit + integration suite
pnpm build                 # production bundle
pnpm fraud:evaluate        # fraud-scoring benchmark (must exit 0)
pnpm dev                   # then, with the server running:
BASE_URL=http://127.0.0.1:3000 pnpm e2e:smoke
```

> Scripts use POSIX shell syntax — on Windows, run them in Git Bash, WSL, or the Claude Code Bash tool rather than PowerShell cmdlets. The smoke test accepts `/healthz` returning **200 or 503** (503 = degraded database availability, not a broken endpoint).

An authenticated multi-instance load test lives at `./scripts/run-functional-load.sh`; it reads private values from `.env` only.

## 📁 Project structure

```
client/src/        React 19 app (wouter pages, shadcn/ui kit, tRPC client)
server/_core/      template-managed infrastructure (auth, oauth, bootstrap, observability)
server/routers.ts  the business API (auth, dashboard, returns, ingestion, rules, team…)
server/db.ts       the single Drizzle access point (all queries live here)
server/ingestion.ts CSV + webhook parsing, HMAC verification
shared/            isomorphic domain logic (fraud math, metrics, types)
drizzle/           schema source + committed migrations
docs/              audit reports, CI validation, GitHub setup guides
scripts/           benchmarks & load tests
```

## 🔒 Security

Security is treated as non-negotiable in this project. Highlights of the hardened posture:

- HMAC webhook signatures verified in **constant time**; malformed signatures pay a dummy comparison; missing secrets burn a dummy HMAC (no merchant-enumeration timing oracle)
- Webhook secrets encrypted at rest with **AES-256-GCM**; invite tokens stored only as **SHA-256 hashes**
- Sessions: **24-hour** JWT in an `HttpOnly; Secure` cookie; Bearer-token fallback disabled in production; roles always sourced from the database, never the token claim
- **CSP + HSTS** in production; CSRF origin enforcement on all mutating API routes
- Rate limiting on every mutating procedure; least-privilege DB user in Docker/CI; `pnpm audit` gate + Dependabot in CI

Full details in [`docs/security-audit-report.md`](docs/security-audit-report.md) and [`docs/ci-validation.md`](docs/ci-validation.md).

## 🤝 Contributing

1. Fork the repository and create your branch (`git checkout -b feat/amazing-feature`)
2. Make your changes — the UI language is **French**; keep user-facing strings in French
3. Run the validation chain (`pnpm check && pnpm test && pnpm build && pnpm fraud:evaluate`)
4. Commit with a clear message and open a pull request against `main`

Never commit `.env`, session cookies, merchant identifiers, or webhook secrets.

## 📜 License

Distributed under the [MIT License](LICENSE).

## 👤 Author

**Mohamed El Haddioui** — building Reflow end-to-end: from fraud math to pixel-perfect UI.

| | |
| --- | --- |
| 🌐 Portfolio | [mohamedelhaddioui.netlify.app](https://mohamedelhaddioui.netlify.app/) |
| 💼 LinkedIn | [mohamed-el-haddioui](https://www.linkedin.com/in/mohamed-el-haddioui-ba8ba8170/) |
| ✉️ Email | [mohamedelhaddiouioffcile@gmail.com](mailto:mohamedelhaddiouioffcile@gmail.com) |
| 🐙 GitHub | [@MOHAMED-EL-HADDIOUI](https://github.com/MOHAMED-EL-HADDIOUI) |

---

<div align="center">

Built with ☕ and rigor · **Reflow** — because a return is not a loss, it's a decision.

</div>

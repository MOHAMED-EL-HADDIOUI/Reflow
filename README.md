# Reflow — AI-Agent Returns Intelligence Platform

<!-- Replace OWNER/REPO with the actual GitHub owner and repository name after export. -->

[![CI](https://github.com/OWNER/REPO/actions/workflows/ci.yml/badge.svg)](https://github.com/OWNER/REPO/actions/workflows/ci.yml)

Reflow is a merchant workspace for return triage, explainable fraud signals, and value-recovery decisions. The application uses React, tRPC, Express, Drizzle, and Manus authentication.

## Validation

```bash
pnpm check
pnpm test
pnpm build
pnpm fraud:evaluate
pnpm dev
BASE_URL=http://127.0.0.1:3000 pnpm e2e:smoke
```

The authenticated multi-instance load test is intentionally separate and reads private values from the final `.env` only:

```bash
./scripts/run-functional-load.sh
```

Do not commit `.env`, session cookies, merchant identifiers, or webhook secrets.

## Docker

`docker compose up` starts the local development stack: a MySQL 8 database (`db`) and the Reflow app (`app`) on port 3000. The image is built from the multi-stage `Dockerfile`. Database migrations are not applied automatically — run `pnpm db:push` against the stack's database before first use. Copy `.env.example` to `.env` and fill in the production secrets the app requires.

## GitHub branch protection

The badge uses an `OWNER/REPO` placeholder in its Actions URL; replace it with the real GitHub owner and repository name after export and it becomes live automatically. Configure the default branch to require pull requests, require the `CI / validate` status check, require branches to be up to date, dismiss stale approvals, and block force pushes and branch deletion. At least one approving review and CODEOWNERS ownership should be required for changes under `server/`, `drizzle/`, and `.github/workflows/`.

The protected branch should also require the repository’s secret-scanning and dependency-review controls when those features are available. The workflow is validated locally with actionlint and runs typecheck, tests, build, fraud evaluation, and the public E2E smoke test.

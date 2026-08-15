# Reflow — AI-Agent Returns Intelligence Platform

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)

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

## GitHub branch protection

The badge uses a repository-relative Actions URL and becomes live automatically after export to GitHub. Configure the default branch to require pull requests, require the `CI / validate` status check, require branches to be up to date, dismiss stale approvals, and block force pushes and branch deletion. At least one approving review and CODEOWNERS ownership should be required for changes under `server/`, `drizzle/`, and `.github/workflows/`.

The protected branch should also require the repository’s secret-scanning and dependency-review controls when those features are available. The workflow is validated locally with actionlint and runs typecheck, tests, build, fraud evaluation, and the public E2E smoke test.

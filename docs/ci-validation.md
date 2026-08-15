# CI validation

The repository workflow is `.github/workflows/ci.yml`. It runs on every push to `main` and on every pull request. The `validate` job runs on `ubuntu-latest` with a MySQL 8 service container (`mysql:8.0`, database `reflow_ci`) and exports `DATABASE_URL=mysql://root:root@127.0.0.1:3306/reflow_ci`, so the database-backed tests run against a real MySQL instance — there are no silent database skips. It sets up pnpm (version read from the `packageManager` field in `package.json`) and Node 24, then runs, as separate visible steps: `pnpm install --frozen-lockfile`, `pnpm check`, `pnpm test`, `pnpm build`, and `pnpm fraud:evaluate`.

The CI badge in the README points at `.github/workflows/ci.yml`; its URL uses an `OWNER/REPO` placeholder that must be replaced with the real GitHub owner and repository name after export.

## Local reproduction

From the project root, run:

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm build
pnpm fraud:evaluate
pnpm dev > /tmp/reflow-ci-server.log 2>&1 &
sleep 5
BASE_URL=http://127.0.0.1:3000 pnpm e2e:smoke
```

The current reference run completed with `check=0`, `test=0`, `build=0`, `fraud=0`, and `e2e=0`. The suite comprises 16 test files (15 under `server/` plus 1 under `client/`), including one intentionally skipped live Shopify smoke test. The E2E smoke accepted healthz status 200 or 503 because the endpoint contract distinguishes healthy from degraded database availability; the active development environment returned 200.

## Workflow validation note

`prettier --check .github/workflows/ci.yml` passes locally. `actionlint` is not installed in the sandbox, so a GitHub-hosted workflow run remains the authoritative validation of Actions-specific expression and runner semantics. The public E2E smoke test stays a local/start-server step rather than a workflow step; the workflow does not require merchant secrets, and the authenticated load test remains a separate `.env`-only operation.

## Dedicated workflow lint

The workflow was also validated with the official `rhysd/actionlint` v1.7.12 Linux AMD64 release. The downloaded archive matched SHA-256 `8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8`, and actionlint returned exit code 0 for `.github/workflows/ci.yml`.

Source: https://github.com/rhysd/actionlint/releases/tag/v1.7.12

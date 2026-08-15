# CI validation

The repository workflow is `.github/workflows/ci.yml`. It installs Node 22 and pnpm, then runs the typecheck, Vitest suite, production build, fraud evaluation benchmark, and public HTTP smoke test.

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

The current reference run completed with `check=0`, `test=0`, `build=0`, `fraud=0`, and `e2e=0`. The test suite reported 48 passing tests and one intentionally skipped live Shopify smoke test. The E2E smoke accepted healthz status 200 or 503 because the endpoint contract distinguishes healthy from degraded database availability; the active development environment returned 200.

## Workflow validation note

`prettier --check .github/workflows/ci.yml` passes locally. `actionlint` is not installed in the sandbox, so a GitHub-hosted workflow run remains the authoritative validation of Actions-specific expression and runner semantics. The workflow deliberately keeps the E2E smoke public and does not require merchant secrets; the authenticated load test remains a separate `.env`-only operation.

## Dedicated workflow lint

The workflow was also validated with the official `rhysd/actionlint` v1.7.12 Linux AMD64 release. The downloaded archive matched SHA-256 `8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8`, and actionlint returned exit code 0 for `.github/workflows/ci.yml`.

Source: https://github.com/rhysd/actionlint/releases/tag/v1.7.12

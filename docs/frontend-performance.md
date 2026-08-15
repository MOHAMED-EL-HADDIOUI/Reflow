# Frontend performance

The workspace pages are now loaded with React dynamic imports. The landing page remains in the initial bundle, while Dashboard, ReturnDetail, Onboarding, PilotReport, Integrations, Team, FraudRules, and AuditLogs are emitted as separate route chunks.

The production build measured the principal JavaScript bundle at **729.01 kB** (209.52 kB gzip), down from the previously observed **881.21 kB**. The largest deferred page chunks are Team at 38.15 kB, Dashboard at 30.72 kB, and ReturnDetail at 30.12 kB. TypeScript, tests, and the production build pass after the change.

The README includes the standard GitHub Actions badge template, but the current project remote is an internal Manus artifact repository rather than a GitHub repository. Replace `OWNER/REPOSITORY` after exporting the project to GitHub; no real GitHub badge URL can be generated before that repository exists.

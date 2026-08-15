# GitHub CI setup

The CI workflow is present at `.github/workflows/ci.yml` and has been validated with actionlint v1.7.12. The current project remote is an internal Manus artifact repository, so a real GitHub Actions badge cannot resolve until the project is exported to a GitHub repository.

After export, replace `OWNER/REPOSITORY` in `README.md` with the GitHub owner and repository name. The badge URL should then be:

```text
https://github.com/OWNER/REPOSITORY/actions/workflows/ci.yml/badge.svg
```

In **Settings → Branches → Branch protection rules**, protect the default branch and require pull requests, one approval, dismissal of stale approvals, branch up-to-date checks, and the `CI / validate` status check. Disable force pushes and branch deletion. Require CODEOWNERS review for `server/`, `drizzle/`, and `.github/workflows/`. Enable secret scanning, push protection, and dependency review where available.

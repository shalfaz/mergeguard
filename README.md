# MergeGuard — Stage 3

MergeGuard reviews GitHub pull requests with a deterministic security scanner
and a Gemini-powered bug/logic review. Findings, scores, review comments, and
repository configuration are stored in MongoDB. When Gemini is not configured
in development, reviews use deterministic findings only. GitHub comments are
skipped with a log message until GitHub App credentials and installation are
available.

## Local setup

1. Install Node.js 20.9 or newer and start a local MongoDB server.
2. Copy `.env.example` to `.env.local` and set `MONGODB_URI` if needed.
3. Install dependencies and start the app:

   ```powershell
   npm.cmd install
   npm.cmd run dev
   ```

4. Open <http://localhost:3000>. Use **Simulate PR event** to run both review
   layers against a sample PR and verify the database/dashboard integration.

For AI reviews, configure `GEMINI_API_KEY`. To receive real GitHub webhooks,
configure the GitHub App ID, private key, and webhook secret, then expose
`/api/webhooks/github` to GitHub. Grant the app pull request read access and
contents write access for commits to PR branches, and issues write access so
MergeGuard can post PR comments. Subscribe the app to `pull_request` and
`issue_comment` webhook events.

The deterministic scanner checks changed lines for credential-like values,
dynamic code execution, raw HTML insertion, shell/SQL interpolation, and weak
password hashing. Credential-like values are redacted before the diff is sent
to Gemini. Configure per-repository review rules by creating a `RepoConfig`
document with that repository's `repoFullName` and `customRules`.

## API

- `GET /api/health` — application and MongoDB connection status.
- `POST /api/webhooks/github` — signed GitHub webhook receiver.
- `GET /api/reviews` — recent reviews and status summary.
- `POST /api/reviews/simulate` — development-only sample review and scan.
- `POST /api/reviews/{id}/run` — run or re-run a stored pull request review.
- `POST /api/reviews/{id}/fix` — dashboard fix request; production requests
  require the operator token configured as `MERGEGUARD_FIX_TOKEN`.

On a reviewed pull request, a repository owner/member/collaborator or the PR
author can comment `/fix`, `/fix all`, `/fix <finding-id>`, or `/fix #1`.
MergeGuard refuses protected branches (`main`, `master`, `production`, `prod`),
fork head branches, stale review heads, and files outside the current PR diff.
Generated patches are limited to existing text files, checked for unrelated
rewrites, and committed to the verified PR head branch.

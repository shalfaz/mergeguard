# MergeGuard

MergeGuard reviews GitHub pull requests for security issues, bugs, performance
problems, and repository-specific team rules. It combines deterministic
security checks with a Gemini-powered review, stores review and auto-fix
history in MongoDB, and provides a dashboard for review health and repository
configuration.

## Architecture and review flow

```mermaid
flowchart TD
    GH[GitHub pull_request webhook] --> WH[Webhook signature and delivery validation]
    WH --> FETCH[Fetch PR metadata and changed-file patches]
    FETCH --> DB[(MongoDB: PullRequestReview)]
    DB --> ENGINE[Review engine]
    ENGINE --> SCAN[Deterministic security scanner]
    ENGINE --> CFG[(RepoConfig: custom rules and review options)]
    SCAN --> AI[Gemini review of sanitized diff and custom rules]
    CFG --> AI
    AI --> FINDINGS[Merge findings and calculate security score]
    FINDINGS --> SAVE[(MongoDB: review results)]
    FINDINGS --> COMMENT[Optional GitHub PR comment]
    FINDINGS --> STATUS[Optional critical-findings commit status]
    UI[Next.js dashboard] --> API[Reviews, repositories, analytics, and fix APIs]
    API --> DB
    API --> CFG
    API --> JOBS[(MongoDB: AutoFixJob)]
    FIX[Authorized /fix request] --> JOBS
    JOBS --> PATCH[Validate PR head and changed files, then commit safe patch]
    PATCH --> GH
```

The deterministic scanner checks changed lines for credential-like values,
dynamic code execution, raw HTML insertion, shell/SQL interpolation, and weak
password hashing. Credential-like values are redacted before a diff is sent to
Gemini. Gemini receives repository rules as untrusted data and is instructed
to report only evidence-backed violations. Configured custom rules require
`GEMINI_API_KEY`; a review fails explicitly rather than silently skipping those
rules when Gemini is unavailable. Without configured custom rules, development
mode can run the deterministic scanner alone.

## Local setup

Requirements: Node.js 20.9 or newer and MongoDB.

1. Copy `.env.example` to `.env.local` and set at least `MONGODB_URI`.
2. Install dependencies and start the development server:

   ```powershell
   npm.cmd install
   npm.cmd run dev
   ```

3. Open <http://localhost:3000>. Use **Simulate PR event** to run a sample
   review and verify the database/dashboard integration.

Use `npm.cmd run typecheck` for a TypeScript check and `npm.cmd run build` for
a production build.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB connection URI. Defaults to local `mergeguard` database for development. |
| `GEMINI_API_KEY` | For AI reviews and custom rules | Google Gemini API key. |
| `GITHUB_APP_ID` | For GitHub integration | Numeric GitHub App ID. |
| `GITHUB_PRIVATE_KEY` | For GitHub integration | GitHub App private key in PEM format; preserve line breaks or encode them as `\n`. |
| `GITHUB_WEBHOOK_SECRET` | For webhooks | Secret configured on the GitHub App webhook. |
| `MERGEGUARD_FIX_TOKEN` | For production dashboard fixes | Operator token sent as a Bearer token to the dashboard fix endpoint. |

Never commit `.env.local` or real credentials. The local unsigned-webhook
bypass is enabled only in development when no webhook secret is configured.

## GitHub App setup

Create a GitHub App, generate a private key, configure a webhook secret, and
install it on the repositories MergeGuard should review.

Required repository permissions:

| Permission | Access | Used for |
| --- | --- | --- |
| Metadata | Read-only | Repository access and installation lookup. |
| Pull requests | Read-only | Read pull request metadata and changed files. |
| Issues | Read and write | Post review comments and process `/fix` issue comments. |
| Contents | Read and write | Read changed files and commit generated auto-fixes to PR branches. |
| Commit statuses | Read and write | Publish the optional `MergeGuard / critical findings` status. |

Subscribe to the `pull_request` and `issue_comment` webhook events. MergeGuard
processes opened, reopened, and synchronized pull requests. The webhook URL is
`https://<public-host>/api/webhooks/github`.

To enforce `blockOnCritical`, enable it for that repository in **Custom rules &
behavior**, then add **MergeGuard / critical findings** as a required status
check in the repository's branch protection/ruleset. Without branch protection
requiring this context, the status is informational and does not prevent merges.
Repositories without an enabled `blockOnCritical` setting do not receive this
status from MergeGuard.

## Local GitHub webhook testing

You can test the dashboard and database without a GitHub App using the
development-only **Simulate PR event** action.

For end-to-end webhook testing, run the app locally and expose port 3000 with
either ngrok or smee.io:

**ngrok**

```powershell
ngrok http 3000
```

Set the GitHub App webhook URL to the HTTPS forwarding address ending in
`/api/webhooks/github`; configure the same webhook secret in `.env.local`.

**smee.io**

Create a channel at <https://smee.io/new>, then forward its events to the local
webhook:

```powershell
npx smee-client --url https://smee.io/<your-channel> --target http://localhost:3000/api/webhooks/github
```

Set the GitHub App webhook URL to the smee.io channel and use the matching
webhook secret locally. Keep the forwarding client running while testing.

## Dashboard and repository rules

The dashboard provides recent PR review activity, finding details, auto-fix
activity, code-quality analytics, and per-repository controls. Add rules such
as “Require try/catch in API routes” or “Disallow console.log in production” in
the repository manager. Rules are applied by the Gemini review for the matching
`owner/repository`; rule changes affect subsequent review runs.

`blockOnCritical` publishes a failing commit status when a critical finding is
present and a passing status otherwise. GitHub branch protection must require
that status context to block merges.

## API

- `GET /api/health` — application and MongoDB connection status.
- `POST /api/webhooks/github` — signed GitHub webhook receiver.
- `GET /api/reviews` — recent reviews and status summary.
- `POST /api/reviews/simulate` — development-only sample review and scan.
- `POST /api/reviews/{id}/run` — run or re-run a stored pull request review.
- `POST /api/reviews/{id}/fix` — queue a dashboard fix request; production
  requests require `MERGEGUARD_FIX_TOKEN`.
- `GET /api/repos` — list repository settings.
- `POST /api/repos` — create settings for a repository.
- `PATCH /api/repos` — update custom rules and review behavior.
- `GET /api/analytics` — aggregated review, finding, auto-fix, and trend metrics.

## Request an auto-fix with `/fix`

On a reviewed pull request, a repository owner/member/collaborator or the PR
author can comment with one of:

- `/fix` or `/fix all` — attempt to fix all findings.
- `/fix <finding-id>` — target a MergeGuard finding ID, such as `/fix MG-abc123`.
- `/fix #1` — target the numbered finding in the review report.

In production, dashboard-triggered fix requests require the operator token;
trusted GitHub comment requests are authorized against the commenter and PR.
MergeGuard refuses protected branches (`main`, `master`, `production`, `prod`),
fork head branches, stale review heads, and files outside the current PR diff.
Generated patches are limited to existing text files, checked for unrelated
rewrites, and committed to the verified PR head branch. Review generated
changes before merging.

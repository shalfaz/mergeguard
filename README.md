# MergeGuard

**AI-Powered GitHub Pull Request Reviewer & Auto-Fixer**

MergeGuard is a webhook-driven developer console and GitHub App backend that automatically reviews Pull Requests for security vulnerabilities, bugs, performance issues, and custom team rules—and generates safe, branch-protected `/fix` commits.

## Key Features
- **Webhook-Driven Pipeline:** Receives GitHub PR events, verifies webhook signatures, fetches diffs via Octokit, and persists review history in MongoDB.
- **Security & AI Code Review:** Combines static security pattern scanning with Google Gemini API analysis to score PRs (0–100) and surface actionable findings.
- **Safe Auto-Fix (`/fix`):** Generates targeted code patches and commits fixes directly to PR head branches while strictly blocking protected branches (`main`, `master`, `prod`).
- **Custom Rules & Repo Controls:** Configure per-repository rules, PR comment posting, and optional status check blocking for critical findings.
- **Analytics Dashboard:** Tracks total PRs, average security scores, findings by severity/category, auto-fix success rates, and score trends.
- **Dry-Run Simulation:** Built-in local simulation mode (`+ Simulate PR event`) to test the full pipeline end-to-end without live credentials.

## Tech Stack
- **Frontend & API:** Next.js (App Router), TypeScript, Tailwind CSS
- **Database:** MongoDB (Mongoose)
- **Integrations:** GitHub App / Octokit, Google Gemini API

## Getting Started

1. Clone the repository and install dependencies:
   ```bash
   git clone [https://github.com/shalfaz/mergeguard.git](https://github.com/shalfaz/mergeguard.git)
   cd mergeguard
   npm install

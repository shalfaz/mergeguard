import { createAppAuth } from "@octokit/auth-app";
import { Octokit } from "@octokit/rest";
import { env } from "@/lib/env";

export type PullRequestData = {
  repoFullName: string;
  prNumber: number;
  prTitle: string;
  prUrl: string;
  author: string;
  headSha: string;
  baseBranch: string;
  headBranch: string;
  filesChangedCount: number;
  diffSnippet: string;
};

export class GitHubRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GitHubRequestError";
  }
}

const sampleDiff = `diff --git a/src/example.ts b/src/example.ts
index 12ab34c..56de78f 100644
--- a/src/example.ts
+++ b/src/example.ts
@@ -1,3 +1,5 @@
-export const enabled = false;
+export const enabled = true;
+export const reviewMode = "sample";
`;

export async function fetchPullRequest(
  owner: string,
  repo: string,
  prNumber: number,
  installationId?: number,
): Promise<PullRequestData> {
  const repoFullName = `${owner}/${repo}`;
  const appId = env.GITHUB_APP_ID;
  const privateKey = env.GITHUB_PRIVATE_KEY;

  if (!appId || !privateKey) {
    return {
      repoFullName,
      prNumber,
      prTitle: "Sample pull request for local development",
      prUrl: `https://github.com/${repoFullName}/pull/${prNumber}`,
      author: "mergeguard-demo",
      headSha: "sample-head-sha",
      baseBranch: "main",
      headBranch: "feature/sample-change",
      filesChangedCount: 1,
      diffSnippet: sampleDiff,
    };
  }

  if (!installationId) {
    throw new GitHubRequestError(
      "GitHub App credentials are configured, but the webhook has no installation ID.",
    );
  }

  try {
    const octokit = new Octokit({
      authStrategy: createAppAuth,
      auth: {
        appId,
        privateKey,
        installationId,
      },
    });

    const [pullRequest, files] = await Promise.all([
      octokit.rest.pulls.get({
        owner,
        repo,
        pull_number: prNumber,
      }),
      octokit.paginate(octokit.rest.pulls.listFiles, {
        owner,
        repo,
        pull_number: prNumber,
        per_page: 100,
      }),
    ]);

    const diffSnippet = files
      .filter((file) => Boolean(file.patch))
      .map((file) => {
        const path = file.filename;
        return [
          `diff --git a/${path} b/${path}`,
          `--- a/${path}`,
          `+++ b/${path}`,
          file.patch,
        ].join("\n");
      })
      .join("\n")
      .slice(0, 12_000);

    return {
      repoFullName,
      prNumber,
      prTitle: pullRequest.data.title,
      prUrl: pullRequest.data.html_url,
      author: pullRequest.data.user?.login ?? "unknown",
      headSha: pullRequest.data.head.sha,
      baseBranch: pullRequest.data.base.ref,
      headBranch: pullRequest.data.head.ref,
      filesChangedCount: files.length,
      diffSnippet,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown GitHub API error.";
    throw new GitHubRequestError(`Unable to fetch pull request: ${message}`);
  }
}

export async function postPullRequestComment(
  repoFullName: string,
  prNumber: number,
  markdownBody: string,
): Promise<boolean> {
  const appId = env.GITHUB_APP_ID;
  const privateKey = env.GITHUB_PRIVATE_KEY;

  if (!appId || !privateKey) {
    console.info(
      `[github] Skipping PR comment for ${repoFullName}#${prNumber}; GitHub App credentials are not configured (local simulation mode).`,
    );
    return false;
  }

  const [owner, repo, extra] = repoFullName.split("/");
  if (!owner || !repo || extra) {
    throw new GitHubRequestError("Repository name must use the owner/repository format.");
  }

  try {
    const appOctokit = new Octokit({
      authStrategy: createAppAuth,
      auth: { appId, privateKey },
    });
    const { data: installation } =
      await appOctokit.rest.apps.getRepoInstallation({ owner, repo });
    const installationOctokit = new Octokit({
      authStrategy: createAppAuth,
      auth: {
        appId,
        privateKey,
        installationId: installation.id,
      },
    });

    await installationOctokit.rest.issues.createComment({
      owner,
      repo,
      issue_number: prNumber,
      body: markdownBody,
    });
    return true;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown GitHub API error.";
    console.error(
      `[github] Unable to post review comment to ${repoFullName}#${prNumber}: ${message}`,
    );
    return false;
  }
}

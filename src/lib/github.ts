import { createAppAuth } from "@octokit/auth-app";
import { Octokit, type Octokit as OctokitClient } from "@octokit/rest";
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

export async function getInstallationOctokit(
  repoFullName: string,
): Promise<OctokitClient> {
  const appId = env.GITHUB_APP_ID;
  const privateKey = env.GITHUB_PRIVATE_KEY;
  if (!appId || !privateKey) {
    throw new GitHubRequestError(
      "GitHub App credentials are required to modify pull request branches.",
    );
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
    return new Octokit({
      authStrategy: createAppAuth,
      auth: {
        appId,
        privateKey,
        installationId: installation.id,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown GitHub API error.";
    throw new GitHubRequestError(`Unable to authorize GitHub App installation: ${message}`);
  }
}

export async function getPullRequestFixContext(
  octokit: OctokitClient,
  owner: string,
  repo: string,
  prNumber: number,
): Promise<{
  state: string;
  headRepoFullName: string | null;
  headBranch: string;
  headSha: string;
  baseBranch: string;
  changedFilePaths: string[];
}> {
  try {
    const [pullRequest, files] = await Promise.all([
      octokit.rest.pulls.get({ owner, repo, pull_number: prNumber }),
      octokit.paginate(octokit.rest.pulls.listFiles, {
        owner,
        repo,
        pull_number: prNumber,
        per_page: 100,
      }),
    ]);

    return {
      state: pullRequest.data.state,
      headRepoFullName: pullRequest.data.head.repo?.full_name ?? null,
      headBranch: pullRequest.data.head.ref,
      headSha: pullRequest.data.head.sha,
      baseBranch: pullRequest.data.base.ref,
      changedFilePaths: files.map((file) => file.filename),
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown GitHub API error.";
    throw new GitHubRequestError(`Unable to verify pull request head: ${message}`);
  }
}

export async function getBranchHeadSha(
  octokit: OctokitClient,
  owner: string,
  repo: string,
  branch: string,
): Promise<string> {
  try {
    const { data } = await octokit.rest.repos.getBranch({
      owner,
      repo,
      branch,
    });
    return data.commit.sha;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown GitHub API error.";
    throw new GitHubRequestError(`Unable to verify branch head: ${message}`);
  }
}

export async function getFileContentFromBranch(
  octokit: OctokitClient,
  owner: string,
  repo: string,
  filePath: string,
  branch: string,
): Promise<{ content: string; sha: string; size: number }> {
  try {
    const { data } = await octokit.rest.repos.getContent({
      owner,
      repo,
      path: filePath,
      ref: branch,
    });
    if (Array.isArray(data) || data.type !== "file" || data.encoding !== "base64") {
      throw new GitHubRequestError(
        `Auto-fix only supports regular text files: ${filePath}`,
      );
    }

    return {
      content: Buffer.from(data.content, "base64").toString("utf8"),
      sha: data.sha,
      size: data.size,
    };
  } catch (error) {
    if (error instanceof GitHubRequestError) throw error;
    const message =
      error instanceof Error ? error.message : "Unknown GitHub API error.";
    throw new GitHubRequestError(`Unable to fetch ${filePath} from the PR branch: ${message}`);
  }
}

export async function commitFileToBranch(
  octokit: OctokitClient,
  input: {
    owner: string;
    repo: string;
    filePath: string;
    branch: string;
    message: string;
    content: string;
    sha: string;
  },
): Promise<{ commitSha: string; commitUrl: string | null }> {
  try {
    const { data } = await octokit.rest.repos.createOrUpdateFileContents({
      owner: input.owner,
      repo: input.repo,
      path: input.filePath,
      branch: input.branch,
      message: input.message,
      content: Buffer.from(input.content, "utf8").toString("base64"),
      sha: input.sha,
    });
    if (!data.commit.sha) {
      throw new GitHubRequestError("GitHub did not return a commit SHA.");
    }
    return {
      commitSha: data.commit.sha,
      commitUrl: data.commit.html_url ?? null,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown GitHub API error.";
    throw new GitHubRequestError(`Unable to commit ${input.filePath}: ${message}`);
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
    const installationOctokit = await getInstallationOctokit(repoFullName);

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

export async function postCriticalFindingsStatus(
  repoFullName: string,
  headSha: string,
  hasCriticalFindings: boolean,
): Promise<boolean> {
  const [owner, repo, extra] = repoFullName.split("/");
  if (!owner || !repo || extra) {
    throw new GitHubRequestError("Repository name must use the owner/repository format.");
  }
  if (!env.GITHUB_APP_ID || !env.GITHUB_PRIVATE_KEY) {
    console.info(
      `[github] Skipping critical-findings status for ${repoFullName}; GitHub App credentials are not configured.`,
    );
    return false;
  }

  try {
    const octokit = await getInstallationOctokit(repoFullName);
    await octokit.rest.repos.createCommitStatus({
      owner,
      repo,
      sha: headSha,
      state: hasCriticalFindings ? "failure" : "success",
      context: "MergeGuard / critical findings",
      description: hasCriticalFindings
        ? "Critical findings require changes before merging."
        : "No critical findings detected.",
    });
    return true;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown GitHub API error.";
    console.error(
      `[github] Unable to publish critical-findings status for ${repoFullName}: ${message}`,
    );
    return false;
  }
}

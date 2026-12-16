import { createHmac, timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { env } from "@/lib/env";
import { fetchPullRequest } from "@/lib/github";
import {
  handleFixComment,
  parseFixCommand,
  processAutoFixJob,
} from "@/lib/auto-fix";
import { runPullRequestReview } from "@/lib/review-engine";
import PullRequestReview from "@/models/PullRequestReview";
import WebhookEvent from "@/models/WebhookEvent";

export const runtime = "nodejs";
export const maxDuration = 300;

type GitHubPayload = {
  action?: unknown;
  installation?: { id?: unknown };
  repository?: { full_name?: unknown; name?: unknown; owner?: { login?: unknown } };
  issue?: {
    number?: unknown;
    pull_request?: unknown;
    user?: { login?: unknown };
  };
  comment?: {
    body?: unknown;
    author_association?: unknown;
    user?: { login?: unknown };
  };
  sender?: { type?: unknown; login?: unknown };
  pull_request?: {
    number?: unknown;
    title?: unknown;
    html_url?: unknown;
    user?: { login?: unknown };
    head?: { sha?: unknown; ref?: unknown };
    base?: { ref?: unknown };
  };
};

function isValidSignature(rawBody: string, signature: string | null): boolean {
  if (process.env.NODE_ENV === "development" && !env.GITHUB_WEBHOOK_SECRET) {
    console.warn(
      "[webhook] Accepting unsigned local webhook because the development-only bypass is enabled.",
    );
    return true;
  }

  if (
    !env.GITHUB_WEBHOOK_SECRET ||
    !signature ||
    !/^sha256=[a-f0-9]{64}$/i.test(signature)
  ) {
    return false;
  }

  const received = Buffer.from(signature.slice("sha256=".length), "hex");
  const expected = createHmac("sha256", env.GITHUB_WEBHOOK_SECRET)
    .update(rawBody)
    .digest();

  return received.length === expected.length && timingSafeEqual(received, expected);
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function positiveInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : null;
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (
    !isValidSignature(
      rawBody,
      request.headers.get("x-hub-signature-256"),
    )
  ) {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  const deliveryId = request.headers.get("x-github-delivery");
  const eventName = request.headers.get("x-github-event");
  if (!deliveryId || !eventName) {
    return NextResponse.json(
      { error: "Missing GitHub delivery or event headers." },
      { status: 400 },
    );
  }

  let payload: GitHubPayload;
  try {
    payload = JSON.parse(rawBody) as GitHubPayload;
  } catch {
    return NextResponse.json({ error: "Malformed JSON payload." }, { status: 400 });
  }

  const action = stringValue(payload.action);
  const repoFullName = stringValue(payload.repository?.full_name);
  const prNumber =
    positiveInteger(payload.pull_request?.number) ??
    positiveInteger(payload.issue?.number);
  const supportedAction =
    eventName === "pull_request" &&
    ["opened", "synchronize", "reopened"].includes(action ?? "");
  const isIssueCommentCreated =
    eventName === "issue_comment" && action === "created";

  try {
    await connectToDatabase();

    let claimed = false;
    try {
      await WebhookEvent.create({
        deliveryId,
        eventName,
        action,
        repoFullName,
        prNumber,
        status: "processing",
      });
      claimed = true;
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === 11000
      ) {
        // The unique delivery ID prevents concurrent duplicate processing. Failed attempts can be claimed for GitHub retries.
        const previousEvent = await WebhookEvent.findOne({ deliveryId });
        if (previousEvent?.status === "failed") {
          const retriedEvent = await WebhookEvent.findOneAndUpdate(
            { _id: previousEvent._id, status: "failed" },
            {
              $set: {
                eventName,
                action,
                repoFullName,
                prNumber,
                status: "processing",
                processedAt: null,
              },
            },
            { new: true },
          );
          claimed = Boolean(retriedEvent);
        }
        if (!claimed) {
          return NextResponse.json({ received: true, duplicate: true });
        }
      } else {
        throw error;
      }
    }

    if (!claimed) {
      return NextResponse.json(
        { error: "Unable to claim webhook delivery." },
        { status: 503 },
      );
    }

    if (isIssueCommentCreated) {
      try {
        const commentBody = stringValue(payload.comment?.body) ?? "";
        const command = parseFixCommand(commentBody);
        const isPullRequestComment = Boolean(payload.issue?.pull_request);
        const senderType = stringValue(payload.sender?.type);
        const senderLogin =
          stringValue(payload.sender?.login) ??
          stringValue(payload.comment?.user?.login);
        const isBot =
          senderType?.toLowerCase() === "bot" ||
          Boolean(senderLogin?.toLowerCase().endsWith("[bot]"));
        const association = stringValue(
          payload.comment?.author_association,
        )?.toUpperCase();
        const isTrusted =
          association === "OWNER" ||
          association === "MEMBER" ||
          association === "COLLABORATOR" ||
          Boolean(
            senderLogin &&
              senderLogin.toLowerCase() ===
                stringValue(payload.issue?.user?.login)?.toLowerCase(),
          );

        if (!isPullRequestComment || !command || isBot || !isTrusted) {
          await WebhookEvent.updateOne(
            { deliveryId },
            { $set: { status: "processed", processedAt: new Date() } },
          );
          return NextResponse.json({ received: true, ignored: true });
        }

        if (!repoFullName || !prNumber || !senderLogin) {
          await WebhookEvent.updateOne(
            { deliveryId },
            { $set: { status: "failed" } },
          );
          return NextResponse.json(
            { error: "Pull request comment is missing repository or author details." },
            { status: 400 },
          );
        }

        const result = await handleFixComment({
          repoFullName,
          prNumber,
          commentBody,
          requestedBy: senderLogin,
          deferProcessing: true,
        });
        if (result.queued && result.jobId) {
          const jobId = result.jobId;
          after(async () => {
            try {
              await processAutoFixJob(jobId);
            } catch (error) {
              console.error(`[auto-fix:${jobId}] Background job failed:`, error);
            }
          });
        }
        await WebhookEvent.updateOne(
          { deliveryId },
          { $set: { status: "processed", processedAt: new Date() } },
        );
        return NextResponse.json({
          received: true,
          fixCommand: !result.ignored,
          jobId: result.jobId,
        });
      } catch (error) {
        await WebhookEvent.updateOne(
          { deliveryId },
          { $set: { status: "failed" } },
        );
        console.error("[webhook] Failed to process PR comment command:", error);
        return NextResponse.json(
          { error: "Unable to process pull request comment." },
          { status: 500 },
        );
      }
    }

    if (!supportedAction) {
      await WebhookEvent.updateOne(
        { deliveryId },
        { $set: { status: "processed", processedAt: new Date() } },
      );
      return NextResponse.json({ received: true, ignored: true });
    }

    const owner = stringValue(payload.repository?.owner?.login);
    const repoName =
      stringValue(payload.repository?.name) ??
      repoFullName?.split("/").at(-1) ??
      null;
    const installationId = positiveInteger(payload.installation?.id);

    if (!owner || !repoName || !prNumber || !repoFullName) {
      await WebhookEvent.updateOne(
        { deliveryId },
        { $set: { status: "failed" } },
      );
      return NextResponse.json(
        { error: "Pull request payload is missing repository or PR details." },
        { status: 400 },
      );
    }

    try {
      const pr = await fetchPullRequest(
        owner,
        repoName,
        prNumber,
        installationId ?? undefined,
      );
      const savedReview = await PullRequestReview.findOneAndUpdate(
        { repoFullName: pr.repoFullName, prNumber: pr.prNumber, headSha: pr.headSha },
        {
          $set: {
            prTitle: pr.prTitle,
            prUrl: pr.prUrl,
            author: pr.author,
            baseBranch: pr.baseBranch,
            headBranch: pr.headBranch,
            filesChangedCount: pr.filesChangedCount,
            diffSnippet: pr.diffSnippet,
            status: "pending",
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
      if (!savedReview) {
        throw new Error("Unable to save the pull request review record.");
      }
      await runPullRequestReview(savedReview._id.toString());
      await WebhookEvent.updateOne(
        { deliveryId },
        { $set: { status: "processed", processedAt: new Date() } },
      );
      return NextResponse.json({ received: true, processed: true });
    } catch (error) {
      await WebhookEvent.updateOne(
        { deliveryId },
        { $set: { status: "failed" } },
      );
      console.error("[webhook] Failed to process pull request delivery:", error);
      return NextResponse.json(
        { error: "Unable to process pull request webhook." },
        { status: 500 },
      );
    }
  } catch (error) {
    console.error("[webhook] Failed to persist webhook delivery:", error);
    return NextResponse.json(
      { error: "Unable to persist webhook delivery." },
      { status: 503 },
    );
  }
}

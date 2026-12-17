import { createHash } from "node:crypto";
import { Types } from "mongoose";
import { reviewDiffWithGemini } from "@/lib/ai-reviewer";
import { connectToDatabase } from "@/lib/db";
import {
  postCriticalFindingsStatus,
  postPullRequestComment,
} from "@/lib/github";
import { scanPullRequestDiff } from "@/lib/security-scanner";
import PullRequestReview from "@/models/PullRequestReview";
import RepoConfig from "@/models/RepoConfig";
import type {
  FindingSeverity,
  ReviewAnalysis,
  ReviewFinding,
} from "@/types/review";

export class ReviewNotFoundError extends Error {
  constructor() {
    super("Pull request review was not found.");
    this.name = "ReviewNotFoundError";
  }
}

export class ReviewInProgressError extends Error {
  constructor() {
    super("A review is already running for this pull request.");
    this.name = "ReviewInProgressError";
  }
}

const scorePenalty: Record<FindingSeverity, number> = {
  critical: 35,
  high: 20,
  medium: 8,
  low: 3,
};

function normalizedTitle(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function mergeFindings(findings: ReviewFinding[]): ReviewFinding[] {
  const unique = new Map<string, ReviewFinding>();

  for (const finding of findings) {
    const key = [
      finding.category,
      finding.filePath.toLowerCase(),
      finding.lineHint ?? "unknown",
      normalizedTitle(finding.title),
    ].join(":");
    const existing = unique.get(key);
    if (existing) {
      existing.description ||= finding.description;
      existing.suggestedFix ||= finding.suggestedFix;
      existing.snippetPreview ||= finding.snippetPreview;
      continue;
    }

    const id = `MG-${createHash("sha256")
      .update(key)
      .digest("hex")
      .slice(0, 10)}`;
    unique.set(key, { ...finding, id });
  }

  return [...unique.values()];
}

function calculateSecurityScore(findings: ReviewFinding[]): number {
  const deduction = findings.reduce(
    (total, finding) => total + scorePenalty[finding.severity],
    0,
  );
  return Math.max(0, Math.min(100, 100 - deduction));
}

function escapeMarkdown(value: string): string {
  return value
    .replace(/\r?\n/g, " ")
    .replace(/([\\`*_{}\[\]()#+.!|>])/g, "\\$1")
    .slice(0, 600);
}

function formatReviewMarkdown(
  findings: ReviewFinding[],
  securityScore: number,
  mockMode: boolean,
  blockOnCritical: boolean,
): string {
  const counts = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  };
  findings.forEach((finding) => {
    counts[finding.severity] += 1;
  });

  const lines = [
    "## MergeGuard pull request review",
    "",
    `**Security score: ${securityScore}/100**`,
    "",
    `| Critical | High | Medium | Low | Total |`,
    `| ---: | ---: | ---: | ---: | ---: |`,
    `| ${counts.critical} | ${counts.high} | ${counts.medium} | ${counts.low} | ${findings.length} |`,
    "",
  ];

  if (blockOnCritical) {
    lines.push(
      `**MergeGuard check: ${counts.critical > 0 ? "BLOCKED - critical findings detected" : "passed"}**`,
      "",
    );
  }

  if (mockMode) {
    lines.push(
      "_Gemini is not configured in this development environment; this report contains deterministic scanner findings only._",
      "",
    );
  }

  if (findings.length === 0) {
    lines.push("No actionable findings were detected.", "");
  } else {
    lines.push("### Findings", "");
    findings.slice(0, 50).forEach((finding, index) => {
      const location = `${finding.filePath}${finding.lineHint ? `:${finding.lineHint}` : ""}`;
      lines.push(
        `${index + 1}. **${finding.severity.toUpperCase()} · ${escapeMarkdown(finding.title)}** \`${location.replace(/`/g, "'")}\``,
        `   ${escapeMarkdown(finding.description)}`,
        `   **Suggested fix:** ${escapeMarkdown(finding.suggestedFix)}`,
        `   **Finding ID:** \`${finding.id}\``,
        "",
      );
    });
    if (findings.length > 50) {
      lines.push(`_Showing the first 50 of ${findings.length} findings._`, "");
    }
  }

  lines.push(
    "---",
    "To request an automated patch in a later MergeGuard stage, comment `/fix <finding-id>` or `/fix all`.",
  );
  return lines.join("\n");
}

export async function runPullRequestReview(
  reviewId: string,
): Promise<ReviewAnalysis> {
  if (!Types.ObjectId.isValid(reviewId)) {
    throw new ReviewNotFoundError();
  }
  await connectToDatabase();

  const staleBefore = new Date(Date.now() - 10 * 60 * 1000);
  const review = await PullRequestReview.findOneAndUpdate(
    {
      _id: reviewId,
      $or: [
        { status: { $ne: "reviewing" } },
        { status: "reviewing", updatedAt: { $lt: staleBefore } },
      ],
    },
    { $set: { status: "reviewing" } },
    { new: true },
  );

  if (!review) {
    const existing = await PullRequestReview.exists({ _id: reviewId });
    if (!existing) throw new ReviewNotFoundError();
    throw new ReviewInProgressError();
  }

  try {
    const config = await RepoConfig.findOne({
      repoFullName: review.repoFullName,
    }).lean();
    const scan = scanPullRequestDiff(review.diffSnippet);
    const aiResult = await reviewDiffWithGemini(
      scan.sanitizedDiff,
      config?.customRules ?? [],
    );
    const findings = mergeFindings([
      ...scan.findings,
      ...aiResult.findings,
    ]);
    const securityScore = calculateSecurityScore(findings);
    const reviewedAt = new Date();
    const reviewMarkdown = formatReviewMarkdown(
      findings,
      securityScore,
      aiResult.mode === "mock",
      config?.blockOnCritical ?? false,
    );

    await PullRequestReview.findByIdAndUpdate(review._id, {
      $set: {
        findings,
        securityScore,
        reviewMarkdown,
        reviewedAt,
        status: "reviewed",
      },
    });

    if (config?.blockOnCritical) {
      const statusPublished = await postCriticalFindingsStatus(
        review.repoFullName,
        review.headSha,
        findings.some((finding) => finding.severity === "critical"),
      );
      if (!statusPublished) {
        throw new Error("Unable to publish the required critical-findings status.");
      }
    }

    if (config?.autoComment ?? true) {
      await postPullRequestComment(
        review.repoFullName,
        review.prNumber,
        reviewMarkdown,
      );
    }

    return { findings, securityScore, reviewMarkdown, reviewedAt };
  } catch (error) {
    await PullRequestReview.findByIdAndUpdate(review._id, {
      $set: { status: "failed" },
    });
    throw error;
  }
}

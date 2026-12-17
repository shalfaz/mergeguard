import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import AutoFixJob from "@/models/AutoFixJob";
import PullRequestReview from "@/models/PullRequestReview";
import {
  FINDING_CATEGORIES,
  FINDING_SEVERITIES,
  type FindingCategory,
  type FindingSeverity,
} from "@/types/review";

export const runtime = "nodejs";

type CountRow = { _id: string; count: number };
type FixSummary = {
  completed: number;
  successful: number;
  commits: number;
};

export async function GET() {
  try {
    await connectToDatabase();
    const [reviewSummary, severityRows, categoryRows, fixRows, recentReviews] =
      await Promise.all([
        PullRequestReview.aggregate<{
          averageSecurityScore: number;
          reviewedPRs: number;
        }>([
          { $match: { status: "reviewed" } },
          {
            $group: {
              _id: null,
              averageSecurityScore: { $avg: "$securityScore" },
              reviewedPRs: { $sum: 1 },
            },
          },
        ]),
        PullRequestReview.aggregate<CountRow>([
          { $match: { status: "reviewed" } },
          { $unwind: "$findings" },
          { $group: { _id: "$findings.severity", count: { $sum: 1 } } },
        ]),
        PullRequestReview.aggregate<CountRow>([
          { $match: { status: "reviewed" } },
          { $unwind: "$findings" },
          { $group: { _id: "$findings.category", count: { $sum: 1 } } },
        ]),
        AutoFixJob.aggregate<FixSummary>([
          {
            $group: {
              _id: null,
              completed: {
                $sum: {
                  $cond: [
                    { $in: ["$status", ["committed", "failed", "skipped"]] },
                    1,
                    0,
                  ],
                },
              },
              successful: { $sum: { $cond: [{ $eq: ["$status", "committed"] }, 1, 0] } },
              commits: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $eq: ["$status", "committed"] },
                        { $ne: ["$commitSha", null] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
            },
          },
          { $project: { _id: 0, completed: 1, successful: 1, commits: 1 } },
        ]),
        PullRequestReview.find({ status: "reviewed", reviewedAt: { $ne: null } })
          .sort({ reviewedAt: -1 })
          .limit(30)
          .select("repoFullName prNumber securityScore findings reviewedAt")
          .lean(),
      ]);

    const findingsBySeverity: Record<FindingSeverity, number> = {
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
    };
    for (const row of severityRows) {
      if (FINDING_SEVERITIES.includes(row._id as FindingSeverity)) {
        findingsBySeverity[row._id as FindingSeverity] = row.count;
      }
    }

    const findingsByCategory: Record<FindingCategory, number> = {
      security: 0,
      bug: 0,
      performance: 0,
      style: 0,
    };
    for (const row of categoryRows) {
      if (FINDING_CATEGORIES.includes(row._id as FindingCategory)) {
        findingsByCategory[row._id as FindingCategory] = row.count;
      }
    }

    const fixes = fixRows[0] ?? { completed: 0, successful: 0, commits: 0 };
    const trend = recentReviews.reverse().map((review) => ({
      repoFullName: review.repoFullName,
      prNumber: review.prNumber,
      reviewedAt: review.reviewedAt?.toISOString() ?? null,
      securityScore: review.securityScore,
      findingsCount: review.findings.length,
    }));

    return NextResponse.json({
      averageSecurityScore:
        typeof reviewSummary[0]?.averageSecurityScore === "number"
          ? Math.round(reviewSummary[0].averageSecurityScore * 10) / 10
          : null,
      reviewedPRs: reviewSummary[0]?.reviewedPRs ?? 0,
      findingsBySeverity,
      findingsByCategory,
      autoFixSuccessRate:
        fixes.completed > 0
          ? Math.round((fixes.successful / fixes.completed) * 1000) / 10
          : null,
      totalCommitsPushed: fixes.commits,
      trend,
    });
  } catch (error) {
    console.error("[analytics] Failed to compute review analytics:", error);
    return NextResponse.json(
      { error: "Unable to load analytics. Check the MongoDB connection." },
      { status: 503 },
    );
  }
}

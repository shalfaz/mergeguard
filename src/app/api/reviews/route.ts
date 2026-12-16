import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { env } from "@/lib/env";
import AutoFixJob from "@/models/AutoFixJob";
import PullRequestReview from "@/models/PullRequestReview";

export const runtime = "nodejs";

const statuses = ["pending", "reviewing", "reviewed", "failed"] as const;

export async function GET() {
  try {
    await connectToDatabase();
    const [reviews, total, ...statusCounts] = await Promise.all([
      PullRequestReview.find({})
        .sort({ updatedAt: -1 })
        .limit(50)
        .select("-diffSnippet")
        .lean(),
      PullRequestReview.countDocuments(),
      ...statuses.map((status) =>
        PullRequestReview.countDocuments({ status }),
      ),
    ]);

    const summary: Record<string, number> = { total };
    statuses.forEach((status, index) => {
      summary[status] = statusCounts[index];
    });

    const jobs = await AutoFixJob.find({
      reviewId: { $in: reviews.map((review) => review._id) },
    })
      .sort({ createdAt: -1 })
      .select(
        "reviewId repoFullName prNumber targetFindingIds requestedBy status commitSha commitUrl errorMessage createdAt updatedAt",
      )
      .lean();
    const jobsByReview = new Map<string, typeof jobs>();
    for (const job of jobs) {
      const reviewId = job.reviewId.toString();
      const reviewJobs = jobsByReview.get(reviewId) ?? [];
      reviewJobs.push(job);
      jobsByReview.set(reviewId, reviewJobs);
    }

    return NextResponse.json({
      reviews: reviews.map((review) => ({
        ...review,
        autoFixJobs: jobsByReview.get(review._id.toString()) ?? [],
      })),
      summary,
      fixTriggerEnabled:
        process.env.NODE_ENV === "development" ||
        Boolean(env.MERGEGUARD_FIX_TOKEN),
      fixTokenRequired: process.env.NODE_ENV !== "development",
    });
  } catch (error) {
    console.error("[reviews] Failed to load pull request reviews:", error);
    return NextResponse.json(
      { error: "Unable to load reviews. Check the MongoDB connection." },
      { status: 503 },
    );
  }
}

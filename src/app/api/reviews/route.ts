import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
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

    return NextResponse.json({ reviews, summary });
  } catch (error) {
    console.error("[reviews] Failed to load pull request reviews:", error);
    return NextResponse.json(
      { error: "Unable to load reviews. Check the MongoDB connection." },
      { status: 503 },
    );
  }
}

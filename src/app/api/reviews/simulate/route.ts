import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { runPullRequestReview } from "@/lib/review-engine";
import PullRequestReview from "@/models/PullRequestReview";

export const runtime = "nodejs";

export async function POST() {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json(
      { error: "Simulation is available only in development." },
      { status: 404 },
    );
  }

  try {
    await connectToDatabase();
    const now = Date.now();
    const review = await PullRequestReview.create({
      repoFullName: "mergeguard/demo-repository",
      prNumber: Math.floor(now / 1000) % 100000,
      prTitle: "Harden session token validation",
      prUrl: "https://github.com/mergeguard/demo-repository/pulls",
      author: "demo-contributor",
      headSha: `demo-${now}`,
      baseBranch: "main",
      headBranch: "fix/session-validation",
      filesChangedCount: 3,
      status: "pending",
      diffSnippet: [
        "diff --git a/src/auth/session.ts b/src/auth/session.ts",
        "--- a/src/auth/session.ts",
        "+++ b/src/auth/session.ts",
        "@@ -1,2 +1,2 @@",
        "-  return token.length > 0;",
        "+  validateSessionToken(token);",
      ].join("\n"),
    });
    const analysis = await runPullRequestReview(review._id.toString());

    return NextResponse.json({ reviewId: review._id, analysis }, { status: 201 });
  } catch (error) {
    console.error("[reviews/simulate] Failed to create sample review:", error);
    return NextResponse.json(
      { error: "Unable to create a sample review. Check the MongoDB connection." },
      { status: 503 },
    );
  }
}

import { NextResponse } from "next/server";
import {
  ReviewInProgressError,
  ReviewNotFoundError,
  runPullRequestReview,
} from "@/lib/review-engine";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(_request: Request, context: RouteContext) {
  const { id } = await context.params;

  try {
    const analysis = await runPullRequestReview(id);
    return NextResponse.json({ analysis });
  } catch (error) {
    if (error instanceof ReviewNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof ReviewInProgressError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }

    console.error(`[reviews/${id}/run] Review execution failed:`, error);
    return NextResponse.json(
      { error: "Unable to run the pull request review." },
      { status: 500 },
    );
  }
}

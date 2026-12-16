import { timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import {
  processAutoFixJob,
  requestAutoFixForReview,
} from "@/lib/auto-fix";
import { env } from "@/lib/env";
import AutoFixJob from "@/models/AutoFixJob";

export const runtime = "nodejs";
export const maxDuration = 300;

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const isDevelopment = process.env.NODE_ENV === "development";
  const providedToken = request.headers
    .get("authorization")
    ?.match(/^Bearer\s+(.+)$/i)?.[1];
  const expected = Buffer.from(env.MERGEGUARD_FIX_TOKEN, "utf8");
  const provided = Buffer.from(providedToken ?? "", "utf8");
  const isAuthorized =
    isDevelopment ||
    (expected.length > 0 &&
      expected.length === provided.length &&
      timingSafeEqual(expected, provided));

  if (!isAuthorized) {
    return NextResponse.json(
      {
        error: "Dashboard auto-fix requires a valid operator token.",
      },
      { status: 401 },
    );
  }

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const requestedIds =
    typeof body === "object" && body !== null && "targetFindingIds" in body
      ? body.targetFindingIds
      : undefined;
  if (
    requestedIds !== undefined &&
    (!Array.isArray(requestedIds) ||
      requestedIds.length > 50 ||
      !requestedIds.every((findingId) => typeof findingId === "string"))
  ) {
    return NextResponse.json(
      { error: "targetFindingIds must be an array of at most 50 finding IDs." },
      { status: 400 },
    );
  }

  try {
    const result = await requestAutoFixForReview(
      id,
      requestedIds as string[] | undefined,
      true,
    );
    const job = await AutoFixJob.findById(result.jobId).lean();
    if (result.queued) {
      after(async () => {
        try {
          await processAutoFixJob(result.jobId);
        } catch (error) {
          console.error(`[auto-fix:${result.jobId}] Background job failed:`, error);
        }
      });
    }
    return NextResponse.json({ job }, { status: 202 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to queue auto-fix.";
    const status = message.includes("not found") || message.includes("invalid")
      ? 404
      : message.includes("completed review")
        ? 409
        : 500;
    console.error(`[reviews/${id}/fix] Auto-fix request failed:`, error);
    return NextResponse.json(
      { error: status === 404 ? message : "Unable to generate an auto-fix." },
      { status },
    );
  }
}

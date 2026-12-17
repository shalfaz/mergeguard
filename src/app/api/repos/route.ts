import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import RepoConfig from "@/models/RepoConfig";

export const runtime = "nodejs";

type RepoConfigInput = {
  repoFullName?: unknown;
  customRules?: unknown;
  autoComment?: unknown;
  blockOnCritical?: unknown;
};

function isRecord(value: unknown): value is RepoConfigInput {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validRepoFullName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/.test(value)
  );
}

function validRules(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= 50 &&
    value.every(
      (rule) =>
        typeof rule === "string" &&
        rule.trim().length > 0 &&
        rule.trim().length <= 500,
    ) &&
    new Set(value.map((rule) => rule.trim().toLowerCase())).size === value.length
  );
}

function validSettings(input: RepoConfigInput): boolean {
  return (
    (input.customRules === undefined || validRules(input.customRules)) &&
    (input.autoComment === undefined || typeof input.autoComment === "boolean") &&
    (input.blockOnCritical === undefined ||
      typeof input.blockOnCritical === "boolean")
  );
}

function responseError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET() {
  try {
    await connectToDatabase();
    const repos = await RepoConfig.find({})
      .sort({ repoFullName: 1 })
      .select("repoFullName customRules autoComment blockOnCritical createdAt updatedAt")
      .lean();
    return NextResponse.json({ repos });
  } catch (error) {
    console.error("[repos] Failed to list repository configurations:", error);
    return responseError("Unable to load repository settings.", 503);
  }
}

export async function POST(request: Request) {
  let input: RepoConfigInput;
  try {
    const body: unknown = await request.json();
    if (!isRecord(body)) return responseError("Request body must be an object.", 400);
    input = body;
  } catch {
    return responseError("Request body must be valid JSON.", 400);
  }

  if (!validRepoFullName(input.repoFullName)) {
    return responseError("repoFullName must use the owner/repository format.", 400);
  }
  if (!validSettings(input)) {
    return responseError(
      "Settings must contain at most 50 unique rules (1-500 characters each) and boolean options.",
      400,
    );
  }

  try {
    await connectToDatabase();
    const existing = await RepoConfig.exists({ repoFullName: input.repoFullName });
    if (existing) {
      return responseError("Repository settings already exist; update them instead.", 409);
    }

    const repo = await RepoConfig.create({
      repoFullName: input.repoFullName,
      customRules: (input.customRules as string[] | undefined)?.map((rule) => rule.trim()),
      autoComment: input.autoComment,
      blockOnCritical: input.blockOnCritical,
    });
    return NextResponse.json({ repo }, { status: 201 });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 11000
    ) {
      return responseError("Repository settings already exist; update them instead.", 409);
    }
    console.error("[repos] Failed to create repository configuration:", error);
    return responseError("Unable to create repository settings.", 503);
  }
}

export async function PATCH(request: Request) {
  let input: RepoConfigInput;
  try {
    const body: unknown = await request.json();
    if (!isRecord(body)) return responseError("Request body must be an object.", 400);
    input = body;
  } catch {
    return responseError("Request body must be valid JSON.", 400);
  }

  if (!validRepoFullName(input.repoFullName)) {
    return responseError("repoFullName must use the owner/repository format.", 400);
  }
  if (!validSettings(input)) {
    return responseError(
      "Settings must contain at most 50 unique rules (1-500 characters each) and boolean options.",
      400,
    );
  }

  const updates: {
    customRules?: string[];
    autoComment?: boolean;
    blockOnCritical?: boolean;
  } = {};
  if (input.customRules !== undefined) {
    updates.customRules = (input.customRules as string[]).map((rule) => rule.trim());
  }
  if (input.autoComment !== undefined) updates.autoComment = input.autoComment as boolean;
  if (input.blockOnCritical !== undefined) {
    updates.blockOnCritical = input.blockOnCritical as boolean;
  }
  if (Object.keys(updates).length === 0) {
    return responseError("Provide at least one setting to update.", 400);
  }

  try {
    await connectToDatabase();
    const repo = await RepoConfig.findOneAndUpdate(
      { repoFullName: input.repoFullName },
      { $set: updates },
      { new: true, runValidators: true },
    ).lean();
    if (!repo) return responseError("Repository settings were not found.", 404);
    return NextResponse.json({ repo });
  } catch (error) {
    console.error("[repos] Failed to update repository configuration:", error);
    return responseError("Unable to update repository settings.", 503);
  }
}

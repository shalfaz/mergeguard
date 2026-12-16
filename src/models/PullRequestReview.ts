import { model, models, Schema, type InferSchemaType } from "mongoose";
import {
  FINDING_CATEGORIES,
  FINDING_SEVERITIES,
} from "@/types/review";

const findingSchema = new Schema(
  {
    id: { type: String, required: true },
    severity: {
      type: String,
      enum: FINDING_SEVERITIES,
      required: true,
    },
    category: {
      type: String,
      enum: FINDING_CATEGORIES,
      required: true,
    },
    filePath: { type: String, required: true },
    lineHint: { type: Number, default: null },
    title: { type: String, required: true },
    description: { type: String, required: true },
    suggestedFix: { type: String, required: true },
    snippetPreview: { type: String, default: null },
  },
  { _id: false },
);

const pullRequestReviewSchema = new Schema(
  {
    repoFullName: { type: String, required: true, index: true },
    prNumber: { type: Number, required: true },
    prTitle: { type: String, required: true },
    prUrl: { type: String, required: true },
    author: { type: String, required: true },
    headSha: { type: String, required: true },
    baseBranch: { type: String, required: true },
    headBranch: { type: String, required: true },
    filesChangedCount: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ["pending", "reviewing", "reviewed", "failed"],
      required: true,
      default: "pending",
    },
    diffSnippet: { type: String, required: true, maxlength: 12000 },
    findings: { type: [findingSchema], default: [] },
    securityScore: { type: Number, min: 0, max: 100, default: null },
    reviewMarkdown: { type: String, default: "" },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

pullRequestReviewSchema.index(
  { repoFullName: 1, prNumber: 1, headSha: 1 },
  { unique: true },
);

export type PullRequestReviewDocument = InferSchemaType<
  typeof pullRequestReviewSchema
>;

const PullRequestReview =
  models.PullRequestReview ||
  model("PullRequestReview", pullRequestReviewSchema, "pullrequestreviews");

export default PullRequestReview;

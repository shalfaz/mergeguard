import { model, models, Schema, type InferSchemaType } from "mongoose";

const autoFixJobSchema = new Schema(
  {
    reviewId: {
      type: Schema.Types.ObjectId,
      ref: "PullRequestReview",
      required: true,
      index: true,
    },
    repoFullName: { type: String, required: true, index: true },
    prNumber: { type: Number, required: true },
    headBranch: { type: String, required: true },
    baseBranch: { type: String, required: true },
    targetFindingIds: { type: [String], required: true, default: [] },
    requestedBy: { type: String, required: true },
    status: {
      type: String,
      enum: ["queued", "generating", "committed", "failed", "skipped"],
      required: true,
      default: "queued",
      index: true,
    },
    commitSha: { type: String, default: null },
    commitUrl: { type: String, default: null },
    errorMessage: { type: String, default: null },
  },
  { timestamps: true },
);

autoFixJobSchema.index({ reviewId: 1, createdAt: -1 });

export type AutoFixJobDocument = InferSchemaType<typeof autoFixJobSchema>;

const AutoFixJob =
  models.AutoFixJob ||
  model("AutoFixJob", autoFixJobSchema, "autofixjobs");

export default AutoFixJob;

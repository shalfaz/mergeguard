import { model, models, Schema, type InferSchemaType } from "mongoose";

const repoConfigSchema = new Schema(
  {
    repoFullName: { type: String, required: true, unique: true, index: true },
    customRules: { type: [String], default: [] },
    autoComment: { type: Boolean, default: true },
    blockOnCritical: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export type RepoConfigDocument = InferSchemaType<typeof repoConfigSchema>;

const RepoConfig =
  models.RepoConfig ||
  model("RepoConfig", repoConfigSchema, "repoconfigs");

export default RepoConfig;

import { model, models, Schema, type InferSchemaType } from "mongoose";

const webhookEventSchema = new Schema(
  {
    deliveryId: { type: String, required: true, unique: true, index: true },
    eventName: { type: String, required: true },
    action: { type: String, default: null },
    repoFullName: { type: String, default: null },
    prNumber: { type: Number, default: null },
    status: {
      type: String,
      enum: ["processing", "processed", "failed"],
      required: true,
      default: "processing",
    },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export type WebhookEventDocument = InferSchemaType<typeof webhookEventSchema>;

const WebhookEvent =
  models.WebhookEvent ||
  model("WebhookEvent", webhookEventSchema, "webhookevents");

export default WebhookEvent;

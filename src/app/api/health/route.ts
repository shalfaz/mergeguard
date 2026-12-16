import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  try {
    await connectToDatabase();
    return NextResponse.json({
      status: "ok",
      services: { database: mongoose.connection.readyState === 1 ? "connected" : "disconnected" },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[health] MongoDB connection failed:", error);
    return NextResponse.json(
      {
        status: "degraded",
        services: { database: "disconnected" },
        timestamp: new Date().toISOString(),
      },
      { status: 503 },
    );
  }
}

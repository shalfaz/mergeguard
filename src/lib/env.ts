type AppEnvironment = {
  MONGODB_URI: string;
  GITHUB_WEBHOOK_SECRET: string;
  GITHUB_APP_ID: number | null;
  GITHUB_PRIVATE_KEY: string;
  GEMINI_API_KEY: string;
  MERGEGUARD_FIX_TOKEN: string;
};

const readAppId = (value: string | undefined): number | null => {
  if (!value?.trim()) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

const environment: AppEnvironment = {
  MONGODB_URI:
    process.env.MONGODB_URI?.trim() ||
    "mongodb://127.0.0.1:27017/mergeguard",
  GITHUB_WEBHOOK_SECRET: process.env.GITHUB_WEBHOOK_SECRET?.trim() || "",
  GITHUB_APP_ID: readAppId(process.env.GITHUB_APP_ID),
  GITHUB_PRIVATE_KEY: (process.env.GITHUB_PRIVATE_KEY || "").replace(
    /\\n/g,
    "\n",
  ),
  GEMINI_API_KEY: process.env.GEMINI_API_KEY?.trim() || "",
  MERGEGUARD_FIX_TOKEN: process.env.MERGEGUARD_FIX_TOKEN?.trim() || "",
};

if (typeof window === "undefined") {
  if (!process.env.MONGODB_URI) {
    console.warn(
      "[MergeGuard] MONGODB_URI is not set; using the local development URI.",
    );
  }
  if (!environment.GITHUB_WEBHOOK_SECRET) {
    console.warn(
      "[MergeGuard] GITHUB_WEBHOOK_SECRET is not set; signed webhooks are disabled except for the explicit development-only bypass.",
    );
  }
  if (!environment.GITHUB_APP_ID || !environment.GITHUB_PRIVATE_KEY) {
    console.warn(
      "[MergeGuard] GitHub App credentials are incomplete; PR fetching uses sample data.",
    );
  }
  if (!environment.GEMINI_API_KEY) {
    console.warn(
      "[MergeGuard] GEMINI_API_KEY is not set; AI review and patch generation are unavailable.",
    );
  }
  if (
    process.env.NODE_ENV === "production" &&
    !environment.MERGEGUARD_FIX_TOKEN
  ) {
    console.warn(
      "[MergeGuard] MERGEGUARD_FIX_TOKEN is not set; dashboard-triggered auto-fixes are disabled in production.",
    );
  }
  if (process.env.GITHUB_APP_ID && !environment.GITHUB_APP_ID) {
    console.warn("[MergeGuard] GITHUB_APP_ID must be a positive integer.");
  }
}

export const env = Object.freeze(environment);

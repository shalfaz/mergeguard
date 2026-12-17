"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  PullRequestReviewStatus,
  ReviewFinding,
} from "@/types/review";
import AnalyticsPanel from "@/app/components/AnalyticsPanel";
import BrandLogo from "@/app/components/BrandLogo";
import RepoRulesManager from "@/app/components/RepoRulesManager";

type DatabaseStatus = "checking" | "connected" | "unavailable";

type Review = {
  _id: string;
  repoFullName: string;
  prNumber: number;
  prTitle: string;
  prUrl: string;
  author: string;
  filesChangedCount: number;
  status: PullRequestReviewStatus;
  updatedAt: string;
  findings?: ReviewFinding[];
  securityScore?: number | null;
  reviewedAt?: string | null;
  autoFixJobs?: FixJob[];
};

type FixJob = {
  _id: string;
  targetFindingIds: string[];
  requestedBy: string;
  status: "queued" | "generating" | "committed" | "failed" | "skipped";
  commitSha: string | null;
  commitUrl: string | null;
  errorMessage: string | null;
  createdAt: string;
};

type ReviewResponse = {
  reviews: Review[];
  summary: Record<string, number>;
  fixTriggerEnabled?: boolean;
  fixTokenRequired?: boolean;
};

function isDatabaseError(message: string): boolean {
  return /mongodb|database connection/i.test(message);
}

const statusStyles: Record<Review["status"], string> = {
  pending: "bg-amber-50 text-amber-700 ring-amber-200",
  reviewing: "bg-blue-50 text-blue-700 ring-blue-200",
  reviewed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  failed: "bg-rose-50 text-rose-700 ring-rose-200",
};

const severityStyles: Record<ReviewFinding["severity"], string> = {
  critical: "bg-rose-100 text-rose-800 ring-rose-200",
  high: "bg-orange-100 text-orange-800 ring-orange-200",
  medium: "bg-amber-100 text-amber-800 ring-amber-200",
  low: "bg-slate-100 text-slate-700 ring-slate-200",
};

const fixStatusStyles: Record<FixJob["status"], string> = {
  queued: "bg-slate-100 text-slate-700",
  generating: "bg-blue-50 text-blue-700",
  committed: "bg-emerald-50 text-emerald-700",
  failed: "bg-rose-50 text-rose-700",
  skipped: "bg-amber-50 text-amber-700",
};

export default function Dashboard() {
  const [data, setData] = useState<ReviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [databaseStatus, setDatabaseStatus] =
    useState<DatabaseStatus>("checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedReview, setSelectedReview] = useState<Review | null>(null);
  const [runningReviewId, setRunningReviewId] = useState<string | null>(null);
  const [fixingKey, setFixingKey] = useState<string | null>(null);
  const [fixTriggerEnabled, setFixTriggerEnabled] = useState(false);
  const [fixTokenRequired, setFixTokenRequired] = useState(false);
  const [fixToken, setFixToken] = useState("");

  const checkDatabase = useCallback(async () => {
    setDatabaseStatus("checking");
    try {
      const response = await fetch("/api/health", { cache: "no-store" });
      const result = (await response.json()) as {
        services?: { database?: string };
      };
      setDatabaseStatus(
        response.ok && result.services?.database === "connected"
          ? "connected"
          : "unavailable",
      );
    } catch {
      setDatabaseStatus("unavailable");
    }
  }, []);

  const loadReviews = useCallback(async () => {
    setError("");
    setLoadError("");
    void checkDatabase();
    try {
      const response = await fetch("/api/reviews", { cache: "no-store" });
      const result = (await response.json()) as
        | ReviewResponse
        | { error?: string };
      if (!response.ok || !("reviews" in result)) {
        throw new Error("error" in result ? result.error : "Unable to load reviews.");
      }
      setData(result);
      setDatabaseStatus("connected");
      setFixTriggerEnabled(result.fixTriggerEnabled ?? false);
      setFixTokenRequired(result.fixTokenRequired ?? false);
      setSelectedReview((selected) =>
        selected
          ? result.reviews.find((review) => review._id === selected._id) ?? null
          : null,
      );
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Unable to load reviews.";
      setLoadError(message);
      if (isDatabaseError(message)) setDatabaseStatus("unavailable");
    } finally {
      setLoading(false);
    }
  }, [checkDatabase]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  const hasActiveAutoFix = Boolean(
    data?.reviews.some((review) =>
      review.autoFixJobs?.some(
        (job) => job.status === "queued" || job.status === "generating",
      ),
    ),
  );

  useEffect(() => {
    if (!hasActiveAutoFix) return;
    const timer = window.setTimeout(() => {
      void loadReviews();
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [hasActiveAutoFix, loadReviews, data]);

  async function simulateEvent() {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const response = await fetch("/api/reviews/simulate", { method: "POST" });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(result.error ?? "Unable to simulate a pull request.");
      }
      setNotice("Sample pull request added to the review queue.");
      await loadReviews();
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Simulation failed.";
      if (isDatabaseError(message)) {
        setDatabaseStatus("unavailable");
        setError("");
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function rerunReview(reviewId: string) {
    setRunningReviewId(reviewId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/reviews/${reviewId}/run`, {
        method: "POST",
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(result.error ?? "Unable to re-run the review.");
      }
      setNotice("Review completed and the findings were refreshed.");
      await loadReviews();
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Review rerun failed.";
      if (isDatabaseError(message)) {
        setDatabaseStatus("unavailable");
        setError("");
      } else {
        setError(message);
      }
    } finally {
      setRunningReviewId(null);
    }
  }

  async function generateAutoFix(
    reviewId: string,
    targetFindingIds?: string[],
  ) {
    const key = `${reviewId}:${targetFindingIds?.join(",") ?? "all"}`;
    setFixingKey(key);
    setError("");
    setNotice("");
    try {
      const headers: Record<string, string> = {
        "content-type": "application/json",
      };
      if (fixTokenRequired) {
        headers.authorization = `Bearer ${fixToken}`;
      }
      const response = await fetch(`/api/reviews/${reviewId}/fix`, {
        method: "POST",
        headers,
        body: JSON.stringify({ targetFindingIds }),
      });
      const result = (await response.json()) as {
        error?: string;
        job?: FixJob;
      };
      if (!response.ok || !result.job) {
        throw new Error(result.error ?? "Unable to generate the auto-fix.");
      }
      setNotice(`Auto-fix job ${result.job.status}.`);
      await loadReviews();
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Auto-fix request failed.";
      if (isDatabaseError(message)) {
        setDatabaseStatus("unavailable");
        setError("");
      } else {
        setError(message);
      }
    } finally {
      setFixingKey(null);
    }
  }

  const summary = data?.summary ?? {};

  return (
    <main className="min-h-screen bg-[#f6f8fa] text-[#1f2328]">
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-6 lg:px-8">
          <a className="flex min-w-0 items-center gap-3" href="/" aria-label="MergeGuard home">
            <BrandLogo />
            <span className="text-lg font-semibold leading-tight tracking-tight text-slate-950 sm:text-xl">
              MergeGuard
            </span>
          </a>
          <nav aria-label="Dashboard sections" className="ml-auto flex w-full flex-nowrap items-center justify-end gap-1 whitespace-nowrap text-xs sm:w-auto sm:gap-2 sm:text-sm">
            <span className="mr-1 inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-600">
              <span className={`h-1.5 w-1.5 rounded-full ${databaseStatus === "connected" ? "bg-emerald-500" : databaseStatus === "unavailable" ? "bg-amber-500" : "animate-pulse bg-slate-400"}`} />
              {databaseStatus === "connected" ? "Live data" : databaseStatus === "unavailable" ? "Offline" : "Connecting"}
            </span>
            <a className="shrink-0 rounded-md px-2.5 py-2 font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-950" href="#reviews">Reviews</a>
            <a className="shrink-0 rounded-md px-2.5 py-2 font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-950" href="#analytics">Analytics</a>
            <a className="shrink-0 rounded-md px-2.5 py-2 font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-950" href="#repositories">Rules</a>
          </nav>
        </div>
      </header>
      <div className="mx-auto max-w-7xl px-4 py-7 sm:px-6 sm:py-9 lg:px-8">
        <section className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end" id="overview">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">MergeGuard / Workspace</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">
              Pull request reviews
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">
              Security, code quality, and review activity across your connected repositories.
            </p>
          </div>
          <button
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={busy}
            onClick={simulateEvent}
            type="button"
          >
            <span aria-hidden="true" className="text-lg leading-none">+</span>
            {busy ? "Creating sample..." : "Simulate PR event"}
          </button>
        </section>

        {databaseStatus === "unavailable" && (
          <aside
            aria-live="polite"
            className="mt-6 flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between sm:px-5"
            role="status"
          >
            <div>
              <p className="font-semibold">MongoDB is unavailable</p>
              <p className="mt-1 leading-5 text-amber-900">
                For local development, start MongoDB with{" "}
                <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-xs">Start-Service MongoDB</code>
                {" "}or run <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-xs">mongod</code>, then check
                the connection. Once connected, use Simulate PR event to add sample activity.
              </p>
            </div>
            <button
              className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100"
              onClick={() => void loadReviews()}
              type="button"
            >
              Check connection
            </button>
          </aside>
        )}
        {databaseStatus === "checking" && (
          <p aria-live="polite" className="mt-5 text-xs font-medium text-slate-500" role="status">
            Checking MongoDB connection...
          </p>
        )}

        {(error || notice) && databaseStatus !== "unavailable" && (
          <div
            aria-live="polite"
            className={`mt-5 rounded-lg border px-4 py-3 text-sm ${error ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}
            role={error ? "alert" : "status"}
          >
            {error || notice}
          </div>
        )}

        <section aria-label="Review metrics" className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: "Total pull requests", value: summary.total ?? "—", tone: "text-slate-950" },
            { label: "Pending review", value: summary.pending ?? "—", tone: "text-amber-700" },
            { label: "Reviewed", value: summary.reviewed ?? "—", tone: "text-emerald-700" },
            { label: "Failed", value: summary.failed ?? "—", tone: "text-rose-700" },
          ].map((metric) => (
            <article key={metric.label} className="surface-card p-4 sm:p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{metric.label}</p>
              <p className={`mt-3 text-3xl font-semibold tracking-tight tabular-nums ${metric.tone}`}>
                {loading ? "..." : metric.value}
              </p>
            </article>
          ))}
        </section>

        <AnalyticsPanel databaseStatus={databaseStatus} />
        <RepoRulesManager databaseStatus={databaseStatus} />

        <section className="surface-card mt-8 overflow-hidden" id="reviews">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">Reviews</p>
              <h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-950">Recent pull requests</h2>
              <p className="mt-1 text-sm text-slate-500">Latest activity from your repositories</p>
            </div>
            <button
              className="rounded-md px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              disabled={loading}
              onClick={() => void loadReviews()}
              type="button"
            >
              Refresh reviews
            </button>
          </div>

          <div className="overflow-x-auto">
            {loadError && databaseStatus === "connected" && (
              <p className="border-b border-rose-100 bg-rose-50/70 px-4 py-3 text-sm text-rose-800" role="alert">
                {loadError}
              </p>
            )}
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50/80 text-[11px] uppercase tracking-[0.12em] text-slate-500">
                <tr>
                  <th className="px-6 py-3 font-semibold">Pull request</th>
                  <th className="px-6 py-3 font-semibold">Author</th>
                  <th className="px-6 py-3 font-semibold">Files</th>
                  <th className="px-6 py-3 font-semibold">Security score</th>
                  <th className="px-6 py-3 font-semibold">Findings</th>
                  <th className="px-6 py-3 font-semibold">Status</th>
                  <th className="px-6 py-3 font-semibold">Updated</th>
                  <th className="px-6 py-3 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data?.reviews.map((review) => (
                  <tr className="transition-colors hover:bg-blue-50/40" key={review._id}>
                    <td className="px-6 py-4">
                      <a
                        className="font-semibold text-slate-900 hover:text-blue-700"
                        href={review.prUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        {review.repoFullName} <span className="text-slate-400">#{review.prNumber}</span>
                      </a>
                      <p className="mt-1 max-w-md truncate text-slate-500">{review.prTitle}</p>
                    </td>
                    <td className="px-6 py-4 text-slate-600">{review.author}</td>
                    <td className="px-6 py-4 tabular-nums text-slate-600">{review.filesChangedCount}</td>
                    <td className="px-6 py-4 font-semibold tabular-nums text-slate-900">
                      {typeof review.securityScore === "number"
                        ? `${review.securityScore}/100`
                        : "—"}
                    </td>
                    <td className="px-6 py-4 text-slate-600">
                      <span className="inline-flex min-w-7 justify-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-700">
                        {review.findings?.length ?? 0}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ring-1 ring-inset ${statusStyles[review.status]}`}>
                        {review.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 tabular-nums text-slate-500">
                      {new Date(review.updatedAt).toLocaleString()}
                    </td>
                    <td className="px-6 py-4">
                      <button
                        className="font-medium text-accent hover:text-blue-800"
                        onClick={() => setSelectedReview(review)}
                        type="button"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
                {!loading && databaseStatus === "unavailable" && (
                  <tr>
                    <td className="px-6 py-14 text-center" colSpan={8}>
                      <p className="font-medium text-slate-700">Review data is temporarily unavailable</p>
                      <p className="mt-1 text-sm text-slate-500">Reconnect MongoDB to load persisted pull request reviews.</p>
                    </td>
                  </tr>
                )}
                {!loading && databaseStatus === "connected" && data?.reviews.length === 0 && (
                  <tr>
                    <td className="px-6 py-14 text-center" colSpan={8}>
                      <p className="font-medium text-slate-800">No pull requests yet</p>
                      <p className="mt-1 text-sm text-slate-500">
                        Simulate a PR event to add sample activity to MongoDB.
                      </p>
                    </td>
                  </tr>
                )}
                {loading && (
                  <tr>
                    <td className="px-6 py-14 text-center text-slate-500" colSpan={8}>
                      Loading review activity...
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {selectedReview && (
          <section
            aria-labelledby="review-detail-title"
            className="mt-6 rounded-xl border border-slate-200 bg-white shadow-sm"
          >
            <div className="flex flex-col justify-between gap-4 border-b border-slate-200 px-5 py-5 sm:flex-row sm:items-center sm:px-6">
              <div>
                <p className="text-sm font-medium text-accent">
                  {selectedReview.repoFullName} #{selectedReview.prNumber}
                </p>
                <h2 className="mt-1 text-lg font-semibold" id="review-detail-title">
                  {selectedReview.prTitle}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Score: {typeof selectedReview.securityScore === "number"
                    ? `${selectedReview.securityScore}/100`
                    : "Not reviewed"}
                  {" · "}
                  {selectedReview.findings?.length ?? 0} findings
                </p>
              </div>
              <div className="flex items-center gap-2">
                {fixTriggerEnabled && (
                  <button
                    className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-accent hover:bg-blue-100 disabled:opacity-60"
                    disabled={
                      fixingKey !== null ||
                      (fixTokenRequired && !fixToken) ||
                      selectedReview.status !== "reviewed"
                    }
                    onClick={() => void generateAutoFix(selectedReview._id)}
                    type="button"
                  >
                    {fixingKey === `${selectedReview._id}:all`
                      ? "Generating fix..."
                      : "Generate Auto-Fix"}
                  </button>
                )}
                <button
                  className="rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={runningReviewId !== null}
                  onClick={() => void rerunReview(selectedReview._id)}
                  type="button"
                >
                  {runningReviewId === selectedReview._id
                    ? "Reviewing..."
                    : "Re-run Review"}
                </button>
                <button
                  aria-label="Close review details"
                  className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
                  onClick={() => setSelectedReview(null)}
                  type="button"
                >
                  Close
                </button>
              </div>
            </div>
            {fixTokenRequired && fixTriggerEnabled && (
              <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
                <label className="block max-w-md text-sm font-medium text-slate-700">
                  Operator token
                  <input
                    autoComplete="off"
                    className="mt-1.5 block w-full rounded-md border border-slate-300 px-3 py-2 font-normal shadow-sm outline-none focus:border-accent focus:ring-2 focus:ring-blue-100"
                    onChange={(event) => setFixToken(event.target.value)}
                    placeholder="Required for dashboard-triggered fixes"
                    type="password"
                    value={fixToken}
                  />
                </label>
                <p className="mt-1 text-xs text-slate-500">
                  Sent only in the authorization header; the token is not stored in the browser.
                </p>
              </div>
            )}
            <div className="space-y-4 p-5 sm:p-6">
              {(selectedReview.findings ?? []).length === 0 && (
                <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
                  No findings are available yet. Run a review to scan this pull request.
                </p>
              )}
              {(selectedReview.findings ?? []).map((finding) => (
                <article
                  className="rounded-lg border border-slate-200 p-4"
                  key={finding.id}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold uppercase ring-1 ring-inset ${severityStyles[finding.severity]}`}>
                      {finding.severity}
                    </span>
                    <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      {finding.category}
                    </span>
                    <code className="text-xs text-slate-600">
                      {finding.filePath}{finding.lineHint ? `:${finding.lineHint}` : ""}
                    </code>
                    <code className="ml-auto text-xs text-slate-400">{finding.id}</code>
                  </div>
                  <h3 className="mt-3 font-semibold text-ink">{finding.title}</h3>
                  <p className="mt-1 text-sm leading-6 text-slate-600">
                    {finding.description}
                  </p>
                  {finding.snippetPreview && (
                    <pre className="mt-3 overflow-x-auto rounded-md bg-slate-950 p-3 text-xs text-slate-100">
                      <code>{finding.snippetPreview}</code>
                    </pre>
                  )}
                  <p className="mt-3 text-sm leading-6">
                    <span className="font-semibold text-slate-700">Suggested fix: </span>
                    <span className="text-slate-600">{finding.suggestedFix}</span>
                  </p>
                  {fixTriggerEnabled && (
                    <button
                      className="mt-4 rounded-md border border-blue-200 px-3 py-2 text-sm font-semibold text-accent hover:bg-blue-50 disabled:opacity-60"
                      disabled={
                        fixingKey !== null ||
                        (fixTokenRequired && !fixToken) ||
                        selectedReview.status !== "reviewed"
                      }
                      onClick={() =>
                        void generateAutoFix(selectedReview._id, [finding.id])
                      }
                      type="button"
                    >
                      {fixingKey === `${selectedReview._id}:${finding.id}`
                        ? "Generating fix..."
                        : "Generate Auto-Fix"}
                    </button>
                  )}
                </article>
              ))}
            </div>
          </section>
        )}

        {selectedReview && (
          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
              <div>
                <h2 className="font-semibold">Auto-fix activity</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Fixes are limited to changed files on the PR head branch; protected branches are refused.
                </p>
              </div>
              {!fixTriggerEnabled && (
                <span className="text-xs text-slate-500">
                  Configure MERGEGUARD_FIX_TOKEN for dashboard fixes in production; authorized PR comments are also supported.
                </span>
              )}
            </div>
            <div className="mt-4 space-y-3">
              {(selectedReview.autoFixJobs ?? []).map((job) => (
                <article
                  className="rounded-lg border border-slate-200 p-4"
                  key={job._id}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold uppercase ${fixStatusStyles[job.status]}`}>
                      {job.status}
                    </span>
                    <span className="text-sm text-slate-500">
                      Requested by {job.requestedBy}
                    </span>
                    <span className="text-xs text-slate-400">
                      {new Date(job.createdAt).toLocaleString()}
                    </span>
                  </div>
                  {job.commitSha && (
                    <p className="mt-2 text-sm">
                      Commit:{" "}
                      {job.commitUrl ? (
                        <a
                          className="font-mono text-accent hover:underline"
                          href={job.commitUrl}
                          rel="noreferrer"
                          target="_blank"
                        >
                          {job.commitSha.slice(0, 12)}
                        </a>
                      ) : (
                        <code>{job.commitSha.slice(0, 12)}</code>
                      )}
                    </p>
                  )}
                  {job.errorMessage && (
                    <p className="mt-2 text-sm text-slate-600">{job.errorMessage}</p>
                  )}
                  <p className="mt-2 text-xs text-slate-400">
                    Safety: {job.status === "committed"
                      ? "head branch and changed-file checks passed"
                      : "protected branches are never modified"}
                  </p>
                </article>
              ))}
              {(selectedReview.autoFixJobs ?? []).length === 0 && (
                <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
                  No auto-fix jobs for this review yet.
                </p>
              )}
            </div>
          </section>
        )}

        <p className="mt-5 text-xs text-slate-400">
          Local development mode: sample event simulation writes to MongoDB.
        </p>
      </div>
    </main>
  );
}

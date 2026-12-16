"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  PullRequestReviewStatus,
  ReviewFinding,
} from "@/types/review";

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
};

type ReviewResponse = {
  reviews: Review[];
  summary: Record<string, number>;
};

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

export default function Dashboard() {
  const [data, setData] = useState<ReviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedReview, setSelectedReview] = useState<Review | null>(null);
  const [runningReviewId, setRunningReviewId] = useState<string | null>(null);

  const loadReviews = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/reviews", { cache: "no-store" });
      const result = (await response.json()) as
        | ReviewResponse
        | { error?: string };
      if (!response.ok || !("reviews" in result)) {
        throw new Error("error" in result ? result.error : "Unable to load reviews.");
      }
      setData(result);
      setSelectedReview((selected) =>
        selected
          ? result.reviews.find((review) => review._id === selected._id) ?? null
          : null,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load reviews.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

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
      setError(cause instanceof Error ? cause.message : "Simulation failed.");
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
      setError(cause instanceof Error ? cause.message : "Review rerun failed.");
    } finally {
      setRunningReviewId(null);
    }
  }

  const summary = data?.summary ?? {};

  return (
    <main className="min-h-screen bg-slate-50 text-ink">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5 lg:px-8">
          <a className="flex items-center gap-3" href="/" aria-label="MergeGuard home">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-lg font-bold text-white shadow-sm">
              M
            </span>
            <span className="text-xl font-bold tracking-tight">MergeGuard</span>
            <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-accent ring-1 ring-blue-100">
              BETA
            </span>
          </a>
          <div className="hidden items-center gap-2 text-sm text-slate-500 sm:flex">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            PR security overview
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-6 py-10 lg:px-8">
        <section className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div>
            <p className="text-sm font-semibold text-accent">WORKSPACE OVERVIEW</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
              Pull request reviews
            </h1>
            <p className="mt-2 max-w-2xl text-slate-500">
              Security and bug review activity across your connected repositories.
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

        <section aria-label="Review metrics" className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: "Total pull requests", value: summary.total ?? 0, tone: "text-ink" },
            { label: "Pending review", value: summary.pending ?? 0, tone: "text-amber-600" },
            { label: "Reviewed", value: summary.reviewed ?? 0, tone: "text-emerald-600" },
            { label: "Failed", value: summary.failed ?? 0, tone: "text-rose-600" },
          ].map((metric) => (
            <article key={metric.label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-sm font-medium text-slate-500">{metric.label}</p>
              <p className={`mt-3 text-3xl font-bold tracking-tight ${metric.tone}`}>
                {loading ? "—" : metric.value}
              </p>
            </article>
          ))}
        </section>

        {(error || notice) && (
          <div
            aria-live="polite"
            className={`mt-6 rounded-lg px-4 py-3 text-sm ${error ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200" : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"}`}
            role={error ? "alert" : "status"}
          >
            {error || notice}
            {error.toLowerCase().includes("mongodb") && (
              <span className="ml-1">Start MongoDB, then refresh.</span>
            )}
          </div>
        )}

        <section className="mt-8 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-6">
            <div>
              <h2 className="font-semibold">Recent pull requests</h2>
              <p className="mt-1 text-sm text-slate-500">Latest activity from your repositories</p>
            </div>
            <button
              className="rounded-md px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              disabled={loading}
              onClick={() => void loadReviews()}
              type="button"
            >
              Refresh
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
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
                  <tr className="hover:bg-slate-50/70" key={review._id}>
                    <td className="px-6 py-4">
                      <a
                        className="font-semibold text-ink hover:text-accent"
                        href={review.prUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        {review.repoFullName} <span className="text-slate-400">#{review.prNumber}</span>
                      </a>
                      <p className="mt-1 max-w-md truncate text-slate-500">{review.prTitle}</p>
                    </td>
                    <td className="px-6 py-4 text-slate-600">{review.author}</td>
                    <td className="px-6 py-4 text-slate-600">{review.filesChangedCount}</td>
                    <td className="px-6 py-4 font-semibold text-ink">
                      {typeof review.securityScore === "number"
                        ? `${review.securityScore}/100`
                        : "—"}
                    </td>
                    <td className="px-6 py-4 text-slate-600">
                      {review.findings?.length ?? 0}
                    </td>
                    <td className="px-6 py-4">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ring-1 ring-inset ${statusStyles[review.status]}`}>
                        {review.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-slate-500">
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
                {!loading && data?.reviews.length === 0 && (
                  <tr>
                    <td className="px-6 py-14 text-center" colSpan={8}>
                      <p className="font-medium text-slate-700">No pull requests yet</p>
                      <p className="mt-1 text-slate-500">
                        Simulate an event to see a sample review appear here.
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
                </article>
              ))}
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

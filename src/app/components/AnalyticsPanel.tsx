"use client";

import { useCallback, useEffect, useState } from "react";
import {
  FINDING_CATEGORIES,
  FINDING_SEVERITIES,
  type FindingCategory,
  type FindingSeverity,
} from "@/types/review";

type AnalyticsData = {
  averageSecurityScore: number | null;
  reviewedPRs: number;
  findingsBySeverity: Record<FindingSeverity, number>;
  findingsByCategory: Record<FindingCategory, number>;
  autoFixSuccessRate: number | null;
  totalCommitsPushed: number;
  trend: {
    repoFullName: string;
    prNumber: number;
    reviewedAt: string | null;
    securityScore: number | null;
    findingsCount: number;
  }[];
};

type DatabaseStatus = "checking" | "connected" | "unavailable";

const severityColors: Record<FindingSeverity, string> = {
  critical: "bg-rose-500",
  high: "bg-orange-500",
  medium: "bg-amber-400",
  low: "bg-slate-400",
};

export default function AnalyticsPanel({
  databaseStatus,
}: {
  databaseStatus: DatabaseStatus;
}) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadAnalytics = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/analytics", { cache: "no-store" });
      const result = (await response.json()) as AnalyticsData | { error?: string };
      if (!response.ok || !("trend" in result)) {
        const message = "error" in result ? result.error : undefined;
        throw new Error(message ?? "Unable to load analytics.");
      }
      setData(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load analytics.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const scores = (data?.trend ?? []).filter(
    (review): review is typeof review & { securityScore: number } =>
      typeof review.securityScore === "number",
  );
  const chartWidth = 640;
  const chartHeight = 180;
  const chartPoints = scores.map((review, index) => {
    const x = scores.length === 1 ? chartWidth / 2 : 18 + (index * (chartWidth - 36)) / (scores.length - 1);
    const y = 12 + ((100 - review.securityScore) / 100) * (chartHeight - 36);
    return { x, y, review };
  });
  const maxFindings = Math.max(
    1,
    ...FINDING_CATEGORIES.map((category) => data?.findingsByCategory[category] ?? 0),
  );
  const visibleError = databaseStatus !== "unavailable" ? error : "";

  return (
    <section
      aria-labelledby="analytics-title"
      className="surface-card mt-8 p-4 sm:p-6"
      id="analytics"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">Analytics</p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-slate-950" id="analytics-title">
            Code quality analytics
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Aggregated metrics from completed reviews and auto-fix jobs.
          </p>
        </div>
        <button
          className="rounded-md px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          disabled={loading}
          onClick={() => void loadAnalytics()}
          type="button"
        >
          Refresh
        </button>
      </div>

      {visibleError && (
        <p aria-live="polite" className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
          {visibleError}
        </p>
      )}
      {!data && databaseStatus === "unavailable" && (
        <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
          Reconnect MongoDB to load persisted code quality metrics.
        </p>
      )}

      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: "Average security score",
            value: data?.averageSecurityScore === null || !data
              ? "—"
              : `${data.averageSecurityScore}/100`,
          },
          { label: "Reviewed pull requests", value: data?.reviewedPRs ?? "—" },
          {
            label: "Auto-fix success rate",
            value: data?.autoFixSuccessRate === null || !data
              ? "—"
              : `${data.autoFixSuccessRate}%`,
          },
          { label: "Commits pushed", value: data?.totalCommitsPushed ?? "—" },
        ].map((metric) => (
          <article className="rounded-lg border border-slate-200 bg-slate-50/70 p-4" key={metric.label}>
            <p className="text-xs font-medium text-slate-500">{metric.label}</p>
            <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-slate-950">
              {loading ? "…" : metric.value}
            </p>
          </article>
        ))}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <article className="rounded-xl border border-slate-200 p-4">
          <h3 className="text-sm font-semibold text-slate-900">Findings by severity</h3>
          <div className="mt-3 grid grid-cols-2 gap-3">
            {FINDING_SEVERITIES.map((severity) => (
              <div className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-2" key={severity}>
                <span className="flex items-center gap-2 text-sm capitalize text-slate-600">
                  <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${severityColors[severity]}`} />
                  {severity}
                </span>
                <span className="font-semibold text-slate-800">
                  {loading ? "..." : data?.findingsBySeverity[severity] ?? "—"}
                </span>
              </div>
            ))}
          </div>
        </article>

        <article className="rounded-xl border border-slate-200 p-4">
          <h3 className="text-sm font-semibold text-slate-900">Findings by category</h3>
          <div className="mt-3 space-y-3">
            {FINDING_CATEGORIES.map((category) => {
              const count = data?.findingsByCategory[category] ?? 0;
              return (
                <div key={category}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="capitalize text-slate-600">{category}</span>
                    <span className="font-medium tabular-nums text-slate-700">
                      {loading ? "..." : data ? count : "—"}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-accent transition-[width]"
                      style={{ width: `${(count / maxFindings) * 100}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </article>
      </div>

      <article className="mt-5 rounded-xl border border-slate-200 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">Security score trend</h3>
          <p className="text-xs text-slate-500">Most recent {data?.trend.length ?? 0} reviews, oldest to newest</p>
        </div>
        {loading || databaseStatus === "checking" ? (
          <p className="py-12 text-center text-sm text-slate-500">Loading review trends...</p>
        ) : databaseStatus === "unavailable" && !data ? (
          <p className="py-12 text-center text-sm text-slate-500">
            Reconnect MongoDB to view review trends.
          </p>
        ) : chartPoints.length === 0 ? (
          <p className="py-12 text-center text-sm text-slate-500">
            No completed reviews yet. Score trends will appear after the first review.
          </p>
        ) : (
          <>
            <svg
              aria-label="Security scores across recent pull request reviews, scaled from 0 to 100"
              className="mt-3 h-44 w-full overflow-visible"
              preserveAspectRatio="none"
              role="img"
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
            >
              {[0, 50, 100].map((score) => {
                const y = 12 + ((100 - score) / 100) * (chartHeight - 36);
                return (
                  <g key={score}>
                    <line stroke="#e2e8f0" strokeDasharray="4 4" x1="18" x2={chartWidth - 18} y1={y} y2={y} />
                    <text fill="#64748b" fontSize="11" x="0" y={y + 4}>{score}</text>
                  </g>
                );
              })}
              {chartPoints.length > 1 && (
                <polyline
                  fill="none"
                  points={chartPoints.map(({ x, y }) => `${x},${y}`).join(" ")}
                  stroke="#2563eb"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="3"
                />
              )}
              {chartPoints.map(({ x, y, review }) => (
                <circle
                  cx={x}
                  cy={y}
                  fill="#2563eb"
                  key={`${review.repoFullName}-${review.prNumber}`}
                  r="4"
                >
                  <title>{`${review.repoFullName} #${review.prNumber}: ${review.securityScore}/100`}</title>
                </circle>
              ))}
            </svg>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
              {chartPoints.length <= 8 && chartPoints.map(({ review }) => (
                <span key={`${review.repoFullName}-${review.prNumber}`}>
                  {review.repoFullName} #{review.prNumber}
                  {review.reviewedAt
                    ? ` · ${new Date(review.reviewedAt).toLocaleDateString()}`
                    : ""}
                </span>
              ))}
            </div>
          </>
        )}
      </article>
    </section>
  );
}

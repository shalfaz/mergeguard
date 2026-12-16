export const FINDING_SEVERITIES = [
  "critical",
  "high",
  "medium",
  "low",
] as const;

export const FINDING_CATEGORIES = [
  "security",
  "bug",
  "performance",
  "style",
] as const;

export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];
export type FindingCategory = (typeof FINDING_CATEGORIES)[number];
export type PullRequestReviewStatus =
  | "pending"
  | "reviewing"
  | "reviewed"
  | "failed";

export interface ReviewFinding {
  id: string;
  severity: FindingSeverity;
  category: FindingCategory;
  filePath: string;
  lineHint: number | null;
  title: string;
  description: string;
  suggestedFix: string;
  snippetPreview?: string;
}

export interface ReviewAnalysis {
  findings: ReviewFinding[];
  securityScore: number;
  reviewMarkdown: string;
  reviewedAt: Date;
}

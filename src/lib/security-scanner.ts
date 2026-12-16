import { createHash } from "node:crypto";
import type {
  FindingCategory,
  FindingSeverity,
  ReviewFinding,
} from "@/types/review";

export type SecurityScanResult = {
  findings: ReviewFinding[];
  sanitizedDiff: string;
};

type Rule = {
  pattern: RegExp;
  severity: FindingSeverity;
  category: FindingCategory;
  title: string;
  description: string;
  suggestedFix: string;
};

const secretAssignment =
  /(\b(?:api[_-]?key|secret|token|auth[_-]?token|authorization|bearer|jwt|password|passwd|credential|client[_-]?secret|access[_-]?key|private[_-]?key)\b\s*[:=]\s*["'`]?(?:Bearer\s+)?)(?:((?:\\.|[^"'`\s,;]){4,}))/i;
const obviousSecret =
  /\b(?:AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{30,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|Bearer\s+[A-Za-z0-9._~+/-]{12,})\b/i;
const placeholderValues =
  /^(?:(?:process\.)?env(?:\.[A-Za-z_][A-Za-z0-9_]*)?|example|placeholder|changeme|undefined|null|false|true|none|not[_-]?set|your[_-].*|<.*>|\*+)$/i;

const rules: Rule[] = [
  {
    pattern: /\beval\s*\(/i,
    severity: "high",
    category: "security",
    title: "Dynamic code execution with eval()",
    description:
      "Evaluating a runtime string as code can execute attacker-controlled input.",
    suggestedFix:
      "Remove eval() and use explicit parsing or a fixed dispatch table for supported operations.",
  },
  {
    pattern: /\bnew\s+Function\s*\(/i,
    severity: "high",
    category: "security",
    title: "Dynamic code generation with Function()",
    description:
      "The Function constructor compiles a string as executable code and can enable injection.",
    suggestedFix:
      "Replace dynamic code generation with ordinary functions and validated data.",
  },
  {
    pattern: /\bdangerouslySetInnerHTML\b/,
    severity: "high",
    category: "security",
    title: "Raw HTML inserted into the page",
    description:
      "Raw HTML insertion can create cross-site scripting if the value is not safely sanitized.",
    suggestedFix:
      "Prefer React text rendering; if HTML is required, sanitize it with a vetted allowlist sanitizer.",
  },
  {
    pattern: /\bchild_process\s*(?:\.\s*exec|\[\s*["']exec["']\s*\])|\bexec\s*\(\s*(?:`[^`]*\$\{|["'][^"']*["']\s*\+)/i,
    severity: "high",
    category: "security",
    title: "Shell command execution may include dynamic input",
    description:
      "Shell execution with interpolated or concatenated input can permit command injection.",
    suggestedFix:
      "Avoid shell execution; use a fixed executable with an argument array and validate every argument.",
  },
  {
    pattern:
      /\b(?:query|execute)\s*\(\s*(?:`[^`]*(?:SELECT|INSERT|UPDATE|DELETE)[^`]*\$\{|["'][^"']*(?:SELECT|INSERT|UPDATE|DELETE)[^"']*["']\s*\+)/i,
    severity: "high",
    category: "security",
    title: "SQL statement appears to interpolate user-controlled data",
    description:
      "Building SQL with string interpolation or concatenation can lead to SQL injection.",
    suggestedFix:
      "Use parameterized queries or the database client's query builder instead of composing SQL strings.",
  },
  {
    pattern:
      /\b(?:SELECT|INSERT|UPDATE|DELETE)\b.*(?:\$\{|["']\s*\+\s*[A-Za-z_$])/i,
    severity: "high",
    category: "security",
    title: "SQL text is composed with interpolation",
    description:
      "Interpolated values in SQL text can be interpreted as executable SQL.",
    suggestedFix:
      "Replace string interpolation with bound parameters.",
  },
  {
    pattern:
      /\b(?:exec|execSync|spawn|spawnSync)\s*\(\s*(?:`[^`]*\$\{|["'][^"']*["']\s*\+)/i,
    severity: "high",
    category: "security",
    title: "Command arguments are assembled dynamically",
    description:
      "Interpolated shell commands can let input alter the command being executed.",
    suggestedFix:
      "Use a fixed executable with an argument array and avoid shell parsing.",
  },
  {
    pattern:
      /(?=.*\b(?:password|passwd|credential)\b)(?=.*\b(?:md5|sha1)\b)|createHash\s*\(\s*["'](?:md5|sha1)["']/i,
    severity: "high",
    category: "security",
    title: "Weak hash used for password or sensitive data",
    description:
      "MD5 and SHA-1 are unsuitable for password hashing and collision-resistant security checks.",
    suggestedFix:
      "Use Argon2id, scrypt, or bcrypt for passwords; use SHA-256 or stronger for non-password integrity needs.",
  },
];

function stableFindingId(
  filePath: string,
  lineHint: number,
  title: string,
): string {
  const digest = createHash("sha256")
    .update(`${filePath}:${lineHint}:${title}`)
    .digest("hex")
    .slice(0, 10);
  return `SEC-${digest}`;
}

function hasSecret(line: string): boolean {
  const assignment = secretAssignment.exec(line);
  if (assignment?.[2] && !placeholderValues.test(assignment[2])) return true;
  return /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(line) || obviousSecret.test(line);
}

function sanitizeLine(line: string): string {
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(line)) {
    return "[REDACTED PRIVATE KEY]";
  }

  let sanitized = line.replace(secretAssignment, (match, prefix: string, value: string) =>
    !value || placeholderValues.test(value) ? match : `${prefix}[REDACTED]`,
  );
  sanitized = sanitized.replace(obviousSecret, "[REDACTED TOKEN]");
  return sanitized;
}

function parsePatchLine(line: string): {
  filePath: string | null;
  lineHint: number | null;
} {
  const file = line.match(/^\+\+\+ b\/(.+)$/);
  if (file) return { filePath: file[1], lineHint: null };
  return { filePath: null, lineHint: null };
}

function sanitizeDiff(diff: string): string {
  let insidePrivateKey = false;
  return diff
    .split(/\r?\n/)
    .map((line) => {
      if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(line)) {
        insidePrivateKey = true;
        const prefix = line.startsWith("+") ? "+" : line.startsWith("-") ? "-" : "";
        return `${prefix}[REDACTED PRIVATE KEY]`;
      }
      if (insidePrivateKey) {
        const prefix = line.startsWith("+") ? "+" : line.startsWith("-") ? "-" : "";
        const sanitized = `${prefix}[REDACTED PRIVATE KEY MATERIAL]`;
        if (/-----END [A-Z ]*PRIVATE KEY-----/.test(line)) {
          insidePrivateKey = false;
        }
        return sanitized;
      }
      return sanitizeLine(line);
    })
    .join("\n");
}

export function redactSensitiveText(text: string): string {
  return sanitizeDiff(text);
}

export function scanPullRequestDiff(diff: string): SecurityScanResult {
  const findings: ReviewFinding[] = [];
  let filePath = "";
  let newLineNumber: number | null = null;

  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith("+++ ")) {
      const parsed = parsePatchLine(line);
      filePath = parsed.filePath === "/dev/null" ? "" : parsed.filePath ?? "";
      continue;
    }

    const hunk = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      newLineNumber = Number(hunk[1]);
      continue;
    }

    if (!filePath || newLineNumber === null || line.startsWith("\\ ")) continue;
    if (line.startsWith("+") && !line.startsWith("+++")) {
      const code = line.slice(1);
      const safePreview = sanitizeLine(code).trim().slice(0, 180);

      if (hasSecret(code)) {
        findings.push({
          id: stableFindingId(filePath, newLineNumber, "Hardcoded secret or credential"),
          severity: "critical",
          category: "security",
          filePath,
          lineHint: newLineNumber,
          title: "Possible hardcoded secret or credential",
          description:
            "A credential-like value is added in this change. The matched value has been redacted from previews and the AI review input.",
          suggestedFix:
            "Remove the credential, rotate it if it was real, and load it from a managed secret store or environment variable.",
          snippetPreview: safePreview,
        });
      }

      for (const rule of rules) {
        if (!rule.pattern.test(code)) continue;
        findings.push({
          id: stableFindingId(filePath, newLineNumber, rule.title),
          severity: rule.severity,
          category: rule.category,
          filePath,
          lineHint: newLineNumber,
          title: rule.title,
          description: rule.description,
          suggestedFix: rule.suggestedFix,
          snippetPreview: safePreview,
        });
      }
      newLineNumber += 1;
    } else if (line.startsWith(" ")) {
      newLineNumber += 1;
    }
  }

  return { findings, sanitizedDiff: sanitizeDiff(diff) };
}

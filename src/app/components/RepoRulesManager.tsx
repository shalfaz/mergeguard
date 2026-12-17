"use client";

import { useCallback, useEffect, useState } from "react";

type RepoConfig = {
  repoFullName: string;
  customRules: string[];
  autoComment: boolean;
  blockOnCritical: boolean;
};

type RepoListResponse = { repos: RepoConfig[] };
type DatabaseStatus = "checking" | "connected" | "unavailable";

const emptyForm = {
  repoFullName: "",
  customRules: [] as string[],
  autoComment: true,
  blockOnCritical: false,
};

export default function RepoRulesManager({
  databaseStatus,
}: {
  databaseStatus: DatabaseStatus;
}) {
  const [repos, setRepos] = useState<RepoConfig[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [ruleInput, setRuleInput] = useState("");
  const [editingRepo, setEditingRepo] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [serviceUnavailable, setServiceUnavailable] = useState(false);
  const [notice, setNotice] = useState("");

  const loadRepos = useCallback(async () => {
    setError("");
    setServiceUnavailable(false);
    try {
      const response = await fetch("/api/repos", { cache: "no-store" });
      const result = (await response.json()) as
        | RepoListResponse
        | { error?: string };
      if (!response.ok || !("repos" in result)) {
        const message = "error" in result ? result.error : undefined;
        if (response.status >= 500) setServiceUnavailable(true);
        throw new Error(message ?? "Unable to load repository settings.");
      }
      setRepos(result.repos);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load repository settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRepos();
  }, [loadRepos]);

  function startNew() {
    setEditingRepo(null);
    setForm(emptyForm);
    setRuleInput("");
    setError("");
    setNotice("");
  }

  function startEditing(repo: RepoConfig) {
    setEditingRepo(repo.repoFullName);
    setForm({
      repoFullName: repo.repoFullName,
      customRules: [...repo.customRules],
      autoComment: repo.autoComment,
      blockOnCritical: repo.blockOnCritical,
    });
    setRuleInput("");
    setError("");
    setNotice("");
  }

  function addRule() {
    const rule = ruleInput.trim();
    if (!rule) return;
    if (form.customRules.some((existing) => existing.toLowerCase() === rule.toLowerCase())) {
      setError("That custom rule is already in the list.");
      return;
    }
    if (form.customRules.length >= 50) {
      setError("A repository can have at most 50 custom rules.");
      return;
    }
    setForm((current) => ({ ...current, customRules: [...current.customRules, rule] }));
    setRuleInput("");
    setError("");
  }

  async function saveRepo(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setServiceUnavailable(false);
    setNotice("");
    try {
      const response = await fetch("/api/repos", {
        method: editingRepo ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        if (response.status >= 500) setServiceUnavailable(true);
        throw new Error(result.error ?? "Unable to save repository settings.");
      }
      setNotice(editingRepo ? "Repository settings updated." : "Repository added.");
      setEditingRepo(form.repoFullName);
      await loadRepos();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save repository settings.");
    } finally {
      setSaving(false);
    }
  }

  const visibleError =
    databaseStatus === "unavailable" &&
    (serviceUnavailable || /mongodb|database|network|fetch failed/i.test(error))
      ? ""
      : error;

  return (
    <section
      aria-labelledby="repo-rules-title"
      className="surface-card mt-8 p-4 sm:p-6"
      id="repositories"
    >
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">Rules</p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-slate-950" id="repo-rules-title">
            Custom rules &amp; behavior
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Rules are included in each review for the matching repository.
          </p>
        </div>
        <button
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          onClick={startNew}
          type="button"
        >
          Add repository
        </button>
      </div>

      {(visibleError || notice) && (
        <p
          aria-live="polite"
          className={`mt-4 rounded-lg border px-3 py-2 text-sm ${visibleError ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}
          role={visibleError ? "alert" : "status"}
        >
          {visibleError || notice}
        </p>
      )}

      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div>
          <h3 className="text-sm font-semibold text-slate-700">Configured repositories</h3>
          <div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {loading ? (
              <p className="p-4 text-sm text-slate-500">Loading repository settings...</p>
            ) : databaseStatus === "checking" && repos.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">Checking MongoDB connection...</p>
            ) : databaseStatus === "unavailable" && repos.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">Repository settings are unavailable until MongoDB reconnects.</p>
            ) : repos.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">No repositories configured yet.</p>
            ) : (
              repos.map((repo) => (
                <article
                  className="flex flex-wrap items-center justify-between gap-3 p-4"
                  key={repo.repoFullName}
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-800">{repo.repoFullName}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {repo.customRules.length} rules
                      {" · "}
                      {repo.autoComment ? "comments on" : "comments off"}
                      {" · "}
                      {repo.blockOnCritical ? "critical block on" : "critical block off"}
                    </p>
                  </div>
                  <button
                    className="rounded-md px-3 py-1.5 text-sm font-medium text-accent hover:bg-blue-50"
                    onClick={() => startEditing(repo)}
                    type="button"
                  >
                    Edit
                  </button>
                </article>
              ))
            )}
          </div>
        </div>

        <form className="space-y-4 rounded-lg bg-slate-50 p-4" onSubmit={saveRepo}>
          <h3 className="font-semibold text-slate-800">
            {editingRepo ? "Edit settings" : "New repository"}
          </h3>
          {databaseStatus === "unavailable" && (
            <p className="text-sm text-slate-600">
              Reconnect MongoDB before saving repository settings.
            </p>
          )}
          <label className="block text-sm font-medium text-slate-700">
            Repository (owner/name)
            <input
              autoComplete="off"
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100"
              disabled={Boolean(editingRepo)}
              maxLength={140}
              onChange={(event) =>
                setForm((current) => ({ ...current, repoFullName: event.target.value.trim() }))
              }
              placeholder="acme/service"
              required
              value={form.repoFullName}
            />
          </label>

          <div>
            <label className="block text-sm font-medium text-slate-700" htmlFor="custom-rule">
              Custom team rules
            </label>
            <div className="mt-1 flex gap-2">
              <input
                className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-blue-100"
                id="custom-rule"
                maxLength={500}
                onChange={(event) => setRuleInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addRule();
                  }
                }}
                placeholder="e.g. Require try/catch in API routes"
                value={ruleInput}
              />
              <button
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                onClick={addRule}
                type="button"
              >
                Add
              </button>
            </div>
            <ul className="mt-2 space-y-2">
              {form.customRules.map((rule, index) => (
                <li
                  className="flex items-start justify-between gap-3 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"
                  key={`${rule}-${index}`}
                >
                  <span className="break-words text-slate-700">{rule}</span>
                  <button
                    aria-label={`Remove rule: ${rule}`}
                    className="shrink-0 rounded px-2 py-0.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        customRules: current.customRules.filter((_, ruleIndex) => ruleIndex !== index),
                      }))
                    }
                    type="button"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            {form.customRules.length === 0 && (
              <p className="mt-2 text-xs text-slate-500">No additional rules configured.</p>
            )}
          </div>

          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input
              checked={form.autoComment}
              className="mt-0.5"
              onChange={(event) =>
                setForm((current) => ({ ...current, autoComment: event.target.checked }))
              }
              type="checkbox"
            />
            <span>Post review findings as a pull request comment</span>
          </label>
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input
              checked={form.blockOnCritical}
              className="mt-0.5"
              onChange={(event) =>
                setForm((current) => ({ ...current, blockOnCritical: event.target.checked }))
              }
              type="checkbox"
            />
            <span>
              Fail the MergeGuard status check when a critical finding exists
              <span className="mt-1 block text-xs text-slate-500">
                Make “MergeGuard / critical findings” required in GitHub branch protection to block merges.
              </span>
            </span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              disabled={saving || databaseStatus !== "connected"}
              type="submit"
            >
              {saving ? "Saving..." : editingRepo ? "Save changes" : "Create repository"}
            </button>
            {editingRepo && (
              <button
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-white"
                onClick={startNew}
                type="button"
              >
                Cancel edit
              </button>
            )}
          </div>
        </form>
      </div>
    </section>
  );
}

"use client";

import { useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { WorktreeCreateSource } from "@/lib/new-session-context";

export type WorktreeCreateMode = "branch" | "pullRequest";

/** The shared New worktree form in the Files picker and the fresh composer. */
export function WorktreeCreateForm({
  mode,
  busy,
  error,
  showCancel,
  onChangeMode,
  onCreate,
  onCancel,
}: {
  mode: WorktreeCreateMode;
  busy: boolean;
  error: string | null;
  showCancel: boolean;
  onChangeMode: (mode: WorktreeCreateMode) => void;
  onCreate: (source: WorktreeCreateSource) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [branch, setBranch] = useState("");
  const [url, setUrl] = useState("");
  const fromPR = mode === "pullRequest";
  const sourceText = fromPR ? url : branch;
  const trimmed = sourceText.trim();
  const label = t(fromPR ? "sidebar.githubPullRequestUrl" : "sidebar.branchName");
  const submit = () => {
    if (trimmed && !busy) onCreate(fromPR ? { pullRequestUrl: trimmed } : { branch: trimmed });
  };
  return (
    <div className="sidebar-worktree-form">
      <input
        className="sidebar-worktree-input"
        data-sidebar-menu-autofocus=""
        type={fromPR ? "url" : "text"}
        autoCapitalize="none"
        spellCheck={false}
        value={sourceText}
        readOnly={busy}
        placeholder={fromPR ? "https://github.com/owner/repo/pull/123" : label}
        aria-label={label}
        onChange={(event) => (fromPR ? setUrl : setBranch)(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          submit();
        }}
      />
      <div className="sidebar-worktree-form-buttons">
        <button type="button" className="sidebar-worktree-create" disabled={busy || !trimmed} onClick={submit}>
          {busy ? t("sidebar.creating") : t("sidebar.create")}
        </button>
        {showCancel && (
          <button type="button" className="sidebar-worktree-cancel" onClick={onCancel}>
            {t("sidebar.cancel")}
          </button>
        )}
      </div>
      {error && <div className="sidebar-worktree-error" role="alert">{error}</div>}
      <button
        type="button"
        className="sidebar-worktree-cancel sidebar-worktree-source"
        disabled={busy}
        onClick={() => onChangeMode(fromPR ? "branch" : "pullRequest")}
      >
        {t(fromPR ? "sidebar.useBranchName" : "sidebar.createFromGitHubPR")}
      </button>
    </div>
  );
}

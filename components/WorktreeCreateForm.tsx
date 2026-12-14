"use client";

import { useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { worktreeCreateSource, type WorktreeCreateSource } from "@/lib/worktree-create-source";

/** The shared New worktree form in the Files picker and the fresh composer. */
export function WorktreeCreateForm({
  busy,
  error,
  showCancel,
  onCreate,
  onCancel,
}: {
  busy: boolean;
  error: string | null;
  showCancel: boolean;
  onCreate: (source: WorktreeCreateSource) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState("");
  const trimmed = value.trim();
  const source = worktreeCreateSource(value);
  const submit = () => {
    if (source && !busy) onCreate(source);
  };
  return (
    <div className="sidebar-worktree-form">
      <input
        className="sidebar-worktree-input"
        data-sidebar-menu-autofocus=""
        type="text"
        autoCapitalize="none"
        spellCheck={false}
        value={value}
        readOnly={busy}
        placeholder={t("sidebar.branchOrPullRequestPlaceholder")}
        aria-label={t("sidebar.branchOrPullRequest")}
        onChange={(event) => setValue(event.target.value)}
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
    </div>
  );
}

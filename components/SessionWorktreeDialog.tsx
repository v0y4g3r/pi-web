"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/hooks/useI18n";
import type { ConfirmedWorktreeRemoval, SessionWorktree, SessionWorktreeAction } from "@/lib/session-worktrees";

export interface SessionWorktreeDecision {
  action: SessionWorktreeAction;
  sessionCount: number;
  worktrees: readonly SessionWorktree[];
  apply: (selected: readonly ConfirmedWorktreeRemoval[]) => Promise<string[]>;
  onClose: () => void;
}

type WorktreeChoice = "force-approved" | "remove" | "force-remove";

function isRemoval(choice: WorktreeChoice | undefined): boolean {
  return choice === "remove" || choice === "force-remove";
}

function WorktreeOption({ worktree, choice, busy, onChoose }: {
  worktree: SessionWorktree;
  choice?: WorktreeChoice;
  busy: boolean;
  onChoose: (choice?: WorktreeChoice) => void;
}) {
  const { t } = useI18n();
  const pathId = useId();
  const warningId = useId();
  const { path, removalPreview } = worktree;
  const needsForce = removalPreview != null && (removalPreview.total > 0 || removalPreview.hasSubmoduleState);
  const forceApproved = choice === "force-approved" || choice === "force-remove";
  const canRemove = removalPreview !== null && (!needsForce || forceApproved);

  return (
    <li>
      <label>
        <input
          type="checkbox"
          checked={isRemoval(choice)}
          disabled={busy || !canRemove}
          onChange={(event) => onChoose(event.currentTarget.checked
            ? (needsForce ? "force-remove" : "remove")
            : (needsForce ? "force-approved" : undefined))}
        />
        <code id={pathId}>{path}</code>
      </label>
      {removalPreview === null && <p>{t("sidebar.sessionWorktreePreviewUnavailable")}</p>}
      {needsForce && (
        <div className="session-worktree-local-changes">
          <p id={warningId}>{t(removalPreview.hasSubmoduleState
            ? "sidebar.sessionWorktreeSubmoduleWarning"
            : "sidebar.sessionWorktreeForceWarning")}</p>
          {removalPreview.total > 0 && (
            <div className="session-worktree-changed-files" role="region" aria-label={t("sidebar.sessionWorktreeChangedFiles")} tabIndex={0}>
              <ul>
                {removalPreview.paths.map((file) => <li key={file}><code>{file}</code></li>)}
              </ul>
            </div>
          )}
          {removalPreview.paths.length < removalPreview.total && (
            <p>{t("sidebar.sessionWorktreeMoreFiles", { shown: removalPreview.paths.length, total: removalPreview.total })}</p>
          )}
          <label className="session-worktree-force">
            <input
              type="checkbox"
              checked={forceApproved}
              disabled={busy}
              aria-describedby={`${pathId} ${warningId}`}
              onChange={(event) => onChoose(event.currentTarget.checked ? "force-approved" : undefined)}
            />
            {t("sidebar.sessionWorktreeForceDelete")}
          </label>
        </div>
      )}
    </li>
  );
}

export function SessionWorktreeDialog({ decision }: { decision: SessionWorktreeDecision }) {
  const { t } = useI18n();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const pendingRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [choices, setChoices] = useState<ReadonlyMap<string, WorktreeChoice>>(() => new Map());
  const selected = decision.worktrees.flatMap(({ path, root, sessionIds }) => {
    const choice = choices.get(path);
    return isRemoval(choice) ? [{ path, root, sessionIds, force: choice === "force-remove" }] : [];
  });
  const actionLabel = t(decision.action === "archive" ? "sidebar.archive" : "sidebar.delete");

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    cancelRef.current?.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);

  const confirm = async () => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setBusy(true);
    const failures = await decision.apply(selected).catch((error: unknown) => [String(error)]);
    if (failures.length === 0) {
      decision.onClose();
      return;
    }
    pendingRef.current = false;
    setBusy(false);
    setErrors(failures);
  };

  useLayoutEffect(() => {
    if (errors.length > 0) cancelRef.current?.focus({ preventScroll: true });
  }, [errors]);

  const cancel = () => { if (!pendingRef.current) decision.onClose(); };

  return createPortal(
    <dialog
      ref={dialogRef}
      className="session-worktree-dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); cancel(); }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) event.preventDefault();
      }}
    >
      <h2 id={titleId}>{t(decision.action === "archive" ? "sidebar.sessionWorktreeArchive" : "sidebar.sessionWorktreeDelete", { count: decision.sessionCount })}</h2>
      {errors.length ? (
        <ul role="alert" className="session-worktree-errors">
          {errors.map((error, index) => <li key={index}>{error}</li>)}
        </ul>
      ) : (
        <>
          <p>{t("sidebar.sessionWorktreeMessage")}</p>
          <ul className="session-worktree-paths">
            {decision.worktrees.map((worktree) => (
              <WorktreeOption
                key={worktree.path}
                worktree={worktree}
                choice={choices.get(worktree.path)}
                busy={busy}
                onChoose={(choice) => setChoices((previous) => {
                  const next = new Map(previous);
                  if (choice) next.set(worktree.path, choice);
                  else next.delete(worktree.path);
                  return next;
                })}
              />
            ))}
          </ul>
          {selected.length > 0 && <p>{t("sidebar.sessionWorktreeRemoveHint")}</p>}
        </>
      )}
      <div className="session-worktree-buttons">
        <button ref={cancelRef} type="button" className="session-tree-confirm-cancel" disabled={busy} onClick={cancel}>
          {t(errors.length ? "chat.close" : "sidebar.cancel")}
        </button>
        {errors.length === 0 && (
          <button
            type="button"
            className={decision.action === "delete" || selected.some(({ force }) => force) ? "session-tree-confirm-delete" : "session-tree-confirm-cancel"}
            disabled={busy}
            onClick={() => { void confirm(); }}
          >
            {busy ? t("sidebar.sessionWorktreeApplying") : actionLabel}
          </button>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

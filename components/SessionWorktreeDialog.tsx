"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/hooks/useI18n";
import type { SessionWorktree, SessionWorktreeAction } from "@/lib/session-worktrees";

export interface SessionWorktreeDecision {
  action: SessionWorktreeAction;
  sessionCount: number;
  worktrees: readonly SessionWorktree[];
  apply: (selected: readonly SessionWorktree[]) => Promise<string[]>;
  onClose: () => void;
}

export function SessionWorktreeDialog({ decision }: { decision: SessionWorktreeDecision }) {
  const { t } = useI18n();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const pendingRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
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
    const failures = await decision.apply(decision.worktrees.filter(({ path }) => selected.has(path))).catch((error: unknown) => [String(error)]);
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
            {decision.worktrees.map(({ path }) => (
              <li key={path}>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.has(path)}
                    disabled={busy}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (checked) next.add(path);
                        else next.delete(path);
                        return next;
                      });
                    }}
                  />
                  <code>{path}</code>
                </label>
              </li>
            ))}
          </ul>
          {selected.size > 0 && <p>{t("sidebar.sessionWorktreeRemoveHint")}</p>}
        </>
      )}
      <div className="session-worktree-buttons">
        <button ref={cancelRef} type="button" className="session-tree-confirm-cancel" disabled={busy} onClick={cancel}>
          {t(errors.length ? "chat.close" : "sidebar.cancel")}
        </button>
        {errors.length === 0 && (
          <button
            type="button"
            className={decision.action === "delete" ? "session-tree-confirm-delete" : "session-tree-confirm-cancel"}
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

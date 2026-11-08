"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useGitCommitFileDiff, type GitCommitFileDiffState } from "@/hooks/useGitCommitFileDiff";
import { useI18n } from "@/hooks/useI18n";
import { getFileDirectory, getFileName } from "@/lib/file-paths";
import { formatGitDate } from "@/lib/git-format";
import type { GitCommitDetail, GitCommitFile } from "@/lib/git-types";
import { GitDiffView, type GitDiffLayout } from "./GitDiffView";
import { GitPanelButton } from "./GitPanelButton";

interface Props {
  cwd: string;
  commit: GitCommitDetail;
  /** Too narrow for the file list and the diff side by side: one at a time. */
  narrow: boolean;
  layout: GitDiffLayout;
  onLayoutChange: (layout: GitDiffLayout) => void;
  onCopyReference: (reference: string) => void;
  onBack?: () => void;
}

const STATUS_COLORS: Record<GitCommitFile["status"], string> = {
  added: "#4ade80",
  modified: "#f0a35e",
  deleted: "#f87171",
  renamed: "#c084fc",
  copied: "#3fbdc8",
};

/**
 * One commit: its message, the files it changed and the selected file's diff.
 * The file list and the diff share the pane on a wide panel; a narrow one
 * shows the files first and the diff after a click.
 */
export function GitCommitDetailPane({
  cwd,
  commit,
  narrow,
  layout,
  onLayoutChange,
  onCopyReference,
  onBack,
}: Props) {
  const { t } = useI18n();
  const [selectedPath, setSelectedPath] = useState<string | null>(commit.files[0]?.path ?? null);
  const [diffOpen, setDiffOpen] = useState(!narrow);

  useEffect(() => {
    setSelectedPath(commit.files[0]?.path ?? null);
  }, [commit.files]);

  useEffect(() => {
    setDiffOpen(!narrow);
  }, [narrow]);

  const selectedFile = commit.files.find((file) => file.path === selectedPath) ?? null;
  const diff = useGitCommitFileDiff(cwd, commit.sha, selectedFile);

  const selectFile = useCallback((file: GitCommitFile) => {
    setSelectedPath(file.path);
    if (narrow) setDiffOpen(true);
  }, [narrow]);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minWidth: 0, minHeight: 0 }}>
      <CommitHeader commit={commit} narrow={narrow} onBack={onBack} />
      {commit.files.length === 0 ? (
        <CenteredNotice>{t("git.noChangesInCommit")}</CenteredNotice>
      ) : narrow ? (
        diffOpen ? (
          <FileDiffPane
            commit={commit}
            file={selectedFile}
            diff={diff}
            layout={layout}
            onLayoutChange={onLayoutChange}
            onCopyReference={onCopyReference}
            onBackToFiles={() => setDiffOpen(false)}
            backTitle={t("git.backToFiles")}
          />
        ) : (
          <CommitFileList files={commit.files} selectedPath={selectedPath} onSelect={selectFile} width="100%" />
        )
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
          <CommitFileList files={commit.files} selectedPath={selectedPath} onSelect={selectFile} width={280} />
          <FileDiffPane
            commit={commit}
            file={selectedFile}
            diff={diff}
            layout={layout}
            onLayoutChange={onLayoutChange}
            onCopyReference={onCopyReference}
          />
        </div>
      )}
    </div>
  );
}

function CommitHeader({
  commit,
  narrow,
  onBack,
}: {
  commit: GitCommitDetail;
  narrow: boolean;
  onBack?: () => void;
}) {
  const { t } = useI18n();
  const totals = commit.files.reduce(
    (sum, file) => ({ additions: sum.additions + file.additions, deletions: sum.deletions + file.deletions }),
    { additions: 0, deletions: 0 },
  );

  return (
    <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)", background: "var(--bg-panel)", flexShrink: 0 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        {narrow && onBack && (
          <GitPanelButton title={t("git.backToCommits")} onClick={onBack} variant="bordered">
            ←
          </GitPanelButton>
        )}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div
            data-git-commit-subject={commit.sha}
            style={{ fontSize: 13.5, fontWeight: 600, color: "var(--text)", overflowWrap: "anywhere" }}
          >
            {commit.subject}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 3, fontSize: 11, color: "var(--text-dim)" }}>
            <span style={{ fontFamily: "var(--font-mono)" }}>{commit.shortSha}</span>
            <span>·</span>
            <span>{commit.author}</span>
            <span>·</span>
            <span title={commit.date}>{formatGitDate(commit.date, "long")}</span>
            <span>·</span>
            <span>
              {t("git.changedFiles", { count: commit.files.length })}
              {commit.files.length > 0 ? ` · +${totals.additions} −${totals.deletions}` : ""}
            </span>
          </div>
        </div>
      </div>
      {commit.body && (
        <pre
          style={{
            margin: "6px 0 0",
            padding: "6px 8px",
            maxHeight: 120,
            overflow: "auto",
            background: "var(--bg)",
            border: "1px solid var(--border)",
            borderRadius: 4,
            fontFamily: "var(--font-mono)",
            fontSize: 11,
            lineHeight: 1.5,
            color: "var(--text-muted)",
            whiteSpace: "pre-wrap",
          }}
        >
          {commit.body}
        </pre>
      )}
    </div>
  );
}

function CommitFileList({
  files,
  selectedPath,
  onSelect,
  width,
}: {
  files: GitCommitFile[];
  selectedPath: string | null;
  onSelect: (file: GitCommitFile) => void;
  width: number | "100%";
}) {
  const { t } = useI18n();
  const fullWidth = width === "100%";
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        overflowY: "auto",
        background: "var(--bg-panel)",
        width,
        minWidth: fullWidth ? undefined : 220,
        // A pane of its own takes the rest of the height; beside the diff it
        // is stretched by the row. Either way it may shrink below its rows, or
        // `overflowY` never has anything to scroll.
        flex: fullWidth ? "1 1 auto" : "0 0 auto",
        minHeight: 0,
        borderRight: fullWidth ? undefined : "1px solid var(--border)",
      }}
    >
      {files.map((file) => {
        const active = file.path === selectedPath;
        return (
          <button
            key={file.path}
            type="button"
            data-git-file={file.path}
            onClick={() => onSelect(file)}
            title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              width: "100%",
              padding: "5px 8px",
              background: active ? "var(--bg-selected)" : "transparent",
              border: "none",
              borderLeft: `2px solid ${active ? "var(--accent)" : "transparent"}`,
              color: active ? "var(--text)" : "var(--text-muted)",
              cursor: "pointer",
              textAlign: "left",
              fontSize: 12,
            }}
          >
            <span
              aria-hidden="true"
              style={{
                flexShrink: 0,
                width: 13,
                textAlign: "center",
                fontFamily: "var(--font-mono)",
                fontWeight: 700,
                fontSize: 10,
                color: STATUS_COLORS[file.status],
              }}
            >
              {file.code}
            </span>
            <span style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", gap: 1 }}>
              <span style={{ fontFamily: "var(--font-mono)", fontSize: 11.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {getFileName(file.path)}
              </span>
              {getFileDirectory(file.path) && (
                <span style={{ fontSize: 10, color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {getFileDirectory(file.path)}
                </span>
              )}
            </span>
            <span style={{ flexShrink: 0, fontSize: 10, color: "var(--text-dim)", fontVariantNumeric: "tabular-nums" }}>
              {file.binary ? t("git.binaryShort") : `+${file.additions} −${file.deletions}`}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function FileDiffPane({
  commit,
  file,
  diff,
  layout,
  onLayoutChange,
  onCopyReference,
  onBackToFiles,
  backTitle,
}: {
  commit: GitCommitDetail;
  file: GitCommitFile | null;
  diff: GitCommitFileDiffState;
  layout: GitDiffLayout;
  onLayoutChange: (layout: GitDiffLayout) => void;
  onCopyReference: (reference: string) => void;
  onBackToFiles?: () => void;
  backTitle?: string;
}) {
  const { t } = useI18n();

  const unavailableMessage = (reason: "binary" | "too-large" | "not-found" | "not-a-repository") => {
    if (reason === "binary") return t("git.fileBinary");
    if (reason === "too-large") return t("git.fileTooLarge");
    return t("git.fileDiffFailed");
  };

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", background: "var(--bg)" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "4px 10px",
          borderBottom: "1px solid var(--border)",
          flexShrink: 0,
          minHeight: 30,
        }}
      >
        {onBackToFiles && backTitle && (
          <GitPanelButton title={backTitle} onClick={onBackToFiles} variant="bordered">
            ←
          </GitPanelButton>
        )}
        <span
          title={file?.path}
          style={{
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            fontFamily: "var(--font-mono)",
            fontSize: 11.5,
            color: "var(--text)",
          }}
        >
          {file ? file.path : t("git.files")}
        </span>
        {file && !file.binary && (
          <span style={{ flexShrink: 0, fontSize: 10, color: "var(--text-dim)", fontVariantNumeric: "tabular-nums" }}>
            +{file.additions} −{file.deletions}
          </span>
        )}
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 10, color: "var(--text-dim)", whiteSpace: "nowrap" }}>{t("git.copyHint")}</span>
        <div role="group" aria-label={t("git.diffLayout")} style={{ display: "flex", gap: 4, flexShrink: 0 }}>
          <GitPanelButton
            title={t("git.split")}
            onClick={() => onLayoutChange("split")}
            pressed={layout === "split"}
          >
            {t("git.splitShort")}
          </GitPanelButton>
          <GitPanelButton
            title={t("git.unified")}
            onClick={() => onLayoutChange("unified")}
            pressed={layout === "unified"}
          >
            {t("git.unifiedShort")}
          </GitPanelButton>
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
        {diff.status === "ready" && file ? (
          <GitDiffView
            patch={diff.patch}
            path={file.path}
            shortSha={commit.shortSha}
            layout={layout}
            onCopyReference={onCopyReference}
          />
        ) : (
          <div
            style={{
              padding: "12px 16px",
              fontSize: 12,
              color: diff.status === "error" ? "#f87171" : "var(--text-muted)",
            }}
          >
            {diff.status === "error" && diff.message}
            {diff.status === "unavailable" && unavailableMessage(diff.reason)}
            {(diff.status === "idle" || diff.status === "loading") && t("i18n.loading")}
          </div>
        )}
      </div>
    </div>
  );
}

function CenteredNotice({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        textAlign: "center",
        fontSize: 12,
        color: "var(--text-muted)",
      }}
    >
      {children}
    </div>
  );
}

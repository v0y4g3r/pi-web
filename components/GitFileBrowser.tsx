"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useGitFileDiff, type GitDiffSource, type GitFileDiffState } from "@/hooks/useGitFileDiff";
import { useI18n } from "@/hooks/useI18n";
import { getFileDirectory, getFileName } from "@/lib/file-paths";
import type { GitCommitFile } from "@/lib/git-types";
import { GitDiffView, type GitDiffLayout } from "./GitDiffView";
import { GitPanelButton } from "./GitPanelButton";

interface Props {
  source: GitDiffSource;
  files: GitCommitFile[];
  /** The commit the copied line references name (the commit, or the range's head). */
  referenceSha: string;
  /** Too narrow for the file list and the diff side by side: one at a time. */
  narrow: boolean;
  layout: GitDiffLayout;
  onLayoutChange: (layout: GitDiffLayout) => void;
  onCopyReference: (reference: string) => void;
}

const STATUS_COLORS: Record<GitCommitFile["status"], string> = {
  added: "var(--success)",
  modified: "#f0a35e",
  deleted: "var(--danger)",
  renamed: "#c084fc",
  copied: "#3fbdc8",
};

/**
 * One change set — a commit, or the branch compared with a base — as a file
 * list beside the selected file's diff. A narrow panel shows the files first
 * and the diff after a click.
 */
export function GitFileBrowser({
  source,
  files,
  referenceSha,
  narrow,
  layout,
  onLayoutChange,
  onCopyReference,
}: Props) {
  const { t } = useI18n();
  const [selectedPath, setSelectedPath] = useState<string | null>(files[0]?.path ?? null);
  const [diffOpen, setDiffOpen] = useState(!narrow);

  // A different change set starts at its first file.
  useEffect(() => {
    setSelectedPath(files[0]?.path ?? null);
  }, [files]);

  useEffect(() => {
    setDiffOpen(!narrow);
  }, [narrow]);

  const selectedFile = files.find((file) => file.path === selectedPath) ?? null;
  const diff = useGitFileDiff(source, selectedFile);

  const selectFile = useCallback((file: GitCommitFile) => {
    setSelectedPath(file.path);
    if (narrow) setDiffOpen(true);
  }, [narrow]);

  if (narrow) {
    if (diffOpen) {
      return (
        <FileDiffPane
          file={selectedFile}
          diff={diff}
          referenceSha={referenceSha}
          layout={layout}
          onLayoutChange={onLayoutChange}
          onCopyReference={onCopyReference}
          onBackToFiles={() => setDiffOpen(false)}
          backTitle={t("git.backToFiles")}
        />
      );
    }
    return <FileList files={files} selectedPath={selectedPath} onSelect={selectFile} width="100%" />;
  }

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
      <FileList files={files} selectedPath={selectedPath} onSelect={selectFile} width={280} />
      <FileDiffPane
        file={selectedFile}
        diff={diff}
        referenceSha={referenceSha}
        layout={layout}
        onLayoutChange={onLayoutChange}
        onCopyReference={onCopyReference}
      />
    </div>
  );
}

function FileList({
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
  file,
  diff,
  referenceSha,
  layout,
  onLayoutChange,
  onCopyReference,
  onBackToFiles,
  backTitle,
}: {
  file: GitCommitFile | null;
  diff: GitFileDiffState;
  referenceSha: string;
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
          <GitPanelButton title={t("git.split")} onClick={() => onLayoutChange("split")} pressed={layout === "split"}>
            {t("git.splitShort")}
          </GitPanelButton>
          <GitPanelButton title={t("git.unified")} onClick={() => onLayoutChange("unified")} pressed={layout === "unified"}>
            {t("git.unifiedShort")}
          </GitPanelButton>
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
        {diff.status === "ready" && file ? (
          <GitDiffView
            patch={diff.patch}
            path={file.path}
            shortSha={referenceSha}
            layout={layout}
            onCopyReference={onCopyReference}
          />
        ) : (
          <div
            style={{
              padding: "12px 16px",
              fontSize: 12,
              color: diff.status === "error" ? "var(--danger)" : "var(--text-muted)",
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

export function CenteredNotice({ children, tone }: { children: ReactNode; tone?: "error" }) {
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
        color: tone === "error" ? "var(--danger)" : "var(--text-muted)",
      }}
    >
      {children}
    </div>
  );
}

"use client";

import { useI18n } from "@/hooks/useI18n";
import { formatGitDate } from "@/lib/git-format";
import type { GitCommitDetail } from "@/lib/git-types";
import { CenteredNotice, GitFileBrowser } from "./GitFileBrowser";
import type { GitDiffLayout } from "./GitDiffView";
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

/** One commit: its message, the files it changed and the selected file's diff. */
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

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minWidth: 0, minHeight: 0 }}>
      <CommitHeader commit={commit} narrow={narrow} onBack={onBack} />
      {commit.files.length === 0 ? (
        <CenteredNotice>{t("git.noChangesInCommit")}</CenteredNotice>
      ) : (
        <GitFileBrowser
          source={{ kind: "commit", cwd, sha: commit.sha }}
          files={commit.files}
          referenceSha={commit.shortSha}
          narrow={narrow}
          layout={layout}
          onLayoutChange={onLayoutChange}
          onCopyReference={onCopyReference}
        />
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

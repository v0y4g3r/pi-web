"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useElementWidth } from "@/hooks/useElementWidth";
import { useGitCommitDetail } from "@/hooks/useGitCommitDetail";
import { useGitLog } from "@/hooks/useGitLog";
import { useI18n } from "@/hooks/useI18n";
import { copyText } from "@/lib/clipboard";
import { buildGitGraph, gitGraphLaneCount } from "@/lib/git-graph";
import type { GitLogScope } from "@/lib/git-types";
import { GitCommitDetailPane } from "./GitCommitDetailPane";
import { GitCommitList } from "./GitCommitList";
import type { GitDiffLayout } from "./GitDiffView";
import { GitPanelButton } from "./GitPanelButton";

interface Props {
  cwd: string | null;
}

// Below this width the commit list, the changed files and the diff cannot share
// the panel: one pane at a time, each with a back button (the phone flow too).
const NARROW_WIDTH = 960;
// The commit list gives the graph one column per lane, then the text the rest.
const GRAPH_LANE_STEP = 12;
const DIFF_LAYOUT_KEY = "pi-web-git-diff-layout";

function restoreDiffLayout(): GitDiffLayout {
  try {
    const saved = window.localStorage.getItem(DIFF_LAYOUT_KEY);
    if (saved === "split" || saved === "unified") return saved;
  } catch { /* storage is optional */ }
  return "split";
}

function rememberDiffLayout(layout: GitDiffLayout): void {
  try {
    window.localStorage.setItem(DIFF_LAYOUT_KEY, layout);
  } catch { /* storage is optional */ }
}

/**
 * The Git history window: a branch scope, the commit list with its lane graph,
 * the selected commit's changed files and one file's diff (side by side or
 * unified). A line of the diff copies its reference on a click.
 */
export function GitHistoryPanel({ cwd }: Props) {
  const { t } = useI18n();
  const [measureRef, width] = useElementWidth<HTMLDivElement>();
  const narrow = width !== null && width < NARROW_WIDTH;

  const [scope, setScope] = useState<GitLogScope>({ kind: "current" });
  const history = useGitLog(cwd, scope);
  const commits = useMemo(() => history.log?.commits ?? [], [history.log]);

  const [selectedSha, setSelectedSha] = useState<string | null>(null);
  const detail = useGitCommitDetail(cwd, selectedSha, t);

  const [detailOpen, setDetailOpen] = useState(false);
  const [layout, setLayout] = useState<GitDiffLayout>("split");
  const [copied, setCopied] = useState<string | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep a commit selected as the list changes: the same one while it is still
  // there, otherwise the newest.
  useEffect(() => {
    setSelectedSha((previous) => commits.some((commit) => commit.sha === previous)
      ? previous
      : commits[0]?.sha ?? null);
  }, [commits]);

  // A wide panel shows the detail beside the list; a narrow one starts on the
  // list, and a click opens the detail alone.
  useEffect(() => {
    setDetailOpen(!narrow);
  }, [narrow]);

  // The diff layout is a per-browser choice, restored after hydration.
  useEffect(() => {
    setLayout(restoreDiffLayout());
  }, []);

  useEffect(() => () => {
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
  }, []);

  const handleCopyReference = useCallback((reference: string) => {
    const show = (message: string) => {
      setCopied(message);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(null), 2400);
    };
    copyText(reference).then(
      () => show(t("git.copied", { reference })),
      () => show(t("git.copyFailed")),
    );
  }, [t]);

  const handleLayoutChange = useCallback((next: GitDiffLayout) => {
    setLayout(next);
    rememberDiffLayout(next);
  }, []);

  const selectCommit = useCallback((sha: string) => {
    setSelectedSha(sha);
    if (narrow) setDetailOpen(true);
  }, [narrow]);

  const handleScopeChange = (value: string) => {
    setSelectedSha(null);
    if (value === "current") setScope({ kind: "current" });
    else if (value === "all") setScope({ kind: "all" });
    else if (value.startsWith("branch:")) setScope({ kind: "branch", name: value.slice("branch:".length) });
  };

  const graphRows = useMemo(() => buildGitGraph(commits), [commits]);
  const laneCount = useMemo(() => gitGraphLaneCount(graphRows), [graphRows]);
  const commitListWidth = Math.min(
    Math.max(320, laneCount * GRAPH_LANE_STEP + 240),
    Math.max(380, (width ?? 900) / 2),
  );

  const scopeValue = scope.kind === "current"
    ? "current"
    : scope.kind === "all"
      ? "all"
      : `branch:${scope.name}`;
  const branches = history.log?.branches ?? [];
  const localBranches = branches.filter((branch) => !branch.remote);
  const remoteBranches = branches.filter((branch) => branch.remote);

  const toolbar = (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "5px 8px",
        borderBottom: "1px solid var(--border)",
        background: "var(--bg-panel)",
        flexShrink: 0,
      }}
    >
      <select
        value={scopeValue}
        onChange={(event) => handleScopeChange(event.target.value)}
        title={t("git.scopeLabel")}
        aria-label={t("git.scopeLabel")}
        style={{
          minWidth: 0,
          maxWidth: 220,
          height: 22,
          padding: "0 4px",
          borderRadius: 5,
          border: "1px solid var(--border)",
          background: "var(--bg)",
          color: "var(--text)",
          fontSize: 11,
        }}
      >
        <option value="current">
          {t("git.scopeCurrent")}{history.log?.currentBranch ? ` · ${history.log.currentBranch}` : ""}
        </option>
        <option value="all">{t("git.scopeAll")}</option>
        {localBranches.length > 0 && (
          <optgroup label={t("git.localBranches")}>
            {localBranches.map((branch) => (
              <option key={branch.name} value={`branch:${branch.name}`}>{branch.name}</option>
            ))}
          </optgroup>
        )}
        {remoteBranches.length > 0 && (
          <optgroup label={t("git.remoteBranches")}>
            {remoteBranches.map((branch) => (
              <option key={branch.name} value={`branch:${branch.name}`}>{branch.name}</option>
            ))}
          </optgroup>
        )}
      </select>
      <GitPanelButton
        title={t("git.refresh")}
        onClick={history.refresh}
        disabled={history.loading}
        variant="bordered"
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-3-6.7" />
          <path d="M21 3v6h-6" />
        </svg>
      </GitPanelButton>
      {commits.length > 0 && (
        <span style={{ fontSize: 10.5, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
          {t("git.commitCount", { count: commits.length })}
        </span>
      )}
      <span style={{ flex: 1 }} />
      {history.log?.repositoryRoot && !narrow && (
        <span
          title={history.log.repositoryRoot}
          style={{ fontSize: 10.5, color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 220 }}
        >
          {history.log.repositoryRoot}
        </span>
      )}
    </div>
  );

  const body = (() => {
    if (!cwd) return <CenteredNotice>{t("git.noCwd")}</CenteredNotice>;
    if (history.loading) return <CenteredNotice>{t("git.loading")}</CenteredNotice>;
    if (history.error) {
      return <CenteredNotice tone="error">{t("git.loadFailed")}: {history.error}</CenteredNotice>;
    }
    if (history.log && !history.log.isGitRepository) {
      return <CenteredNotice>{t("git.notARepository")}</CenteredNotice>;
    }

    const showList = !narrow || !detailOpen;
    const showDetail = !narrow || detailOpen;
    return (
      <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
        {showList && (
          <GitCommitList
            commits={commits}
            rows={graphRows}
            laneCount={laneCount}
            selectedSha={selectedSha}
            width={narrow ? "100%" : commitListWidth}
            hasMore={Boolean(history.log?.hasMore)}
            loadingMore={history.loadingMore}
            onSelect={selectCommit}
            onLoadMore={history.loadMore}
          />
        )}
        {showDetail && (
          <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}>
            {commits.length === 0 ? (
              <CenteredNotice>{t("git.noCommits")}</CenteredNotice>
            ) : detail.status === "error" ? (
              <CenteredNotice tone="error">{detail.message}</CenteredNotice>
            ) : detail.status === "ready" ? (
              <GitCommitDetailPane
                key={detail.commit.sha}
                cwd={cwd}
                commit={detail.commit}
                narrow={narrow}
                layout={layout}
                onLayoutChange={handleLayoutChange}
                onCopyReference={handleCopyReference}
                onBack={() => setDetailOpen(false)}
              />
            ) : (
              <CenteredNotice>{detail.status === "loading" ? t("git.loadingCommit") : t("git.selectCommit")}</CenteredNotice>
            )}
          </div>
        )}
      </div>
    );
  })();

  return (
    <div
      ref={measureRef}
      style={{
        position: "relative",
        height: "100%",
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--bg)",
        overflow: "hidden",
      }}
    >
      {toolbar}
      {body}
      {copied && (
        <div
          role="status"
          data-git-copied={copied}
          style={{
            position: "absolute",
            bottom: 10,
            left: "50%",
            transform: "translateX(-50%)",
            maxWidth: "90%",
            padding: "4px 10px",
            borderRadius: 6,
            background: "var(--bg-selected)",
            border: "1px solid var(--border)",
            color: "var(--text)",
            fontSize: 11,
            fontFamily: "var(--font-mono)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            boxShadow: "0 4px 12px rgba(0,0,0,0.18)",
            pointerEvents: "none",
            zIndex: 2,
          }}
        >
          {copied}
        </div>
      )}
    </div>
  );
}

function CenteredNotice({ children, tone }: { children: ReactNode; tone?: "error" }) {
  return (
    <div
      style={{
        flex: 1,
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        textAlign: "center",
        fontSize: 12,
        color: tone === "error" ? "#f87171" : "var(--text-muted)",
      }}
    >
      {children}
    </div>
  );
}

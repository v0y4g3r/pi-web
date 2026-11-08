"use client";

import type { CSSProperties } from "react";
import { useI18n } from "@/hooks/useI18n";
import { formatGitDate } from "@/lib/git-format";
import type { GitGraphRow } from "@/lib/git-graph";
import type { GitCommitSummary } from "@/lib/git-types";
import { GitGraph } from "./GitGraph";

interface Props {
  commits: GitCommitSummary[];
  rows: GitGraphRow[];
  laneCount: number;
  selectedSha: string | null;
  /** The list's width in a wide panel, or "100%" when it has the panel to itself. */
  width: number | "100%";
  hasMore: boolean;
  loadingMore: boolean;
  onSelect: (sha: string) => void;
  onLoadMore: () => void;
}

const ROW_HEIGHT = 46;

function refStyle(ref: string): CSSProperties {
  if (ref.startsWith("HEAD ->") || ref === "HEAD") {
    return { color: "var(--accent)", borderColor: "var(--accent)" };
  }
  if (ref.startsWith("tag:")) return { color: "#d4b106", borderColor: "#d4b106" };
  return {};
}

/** The commit list: one row per commit with its slice of the lane graph. */
export function GitCommitList({
  commits,
  rows,
  laneCount,
  selectedSha,
  width,
  hasMore,
  loadingMore,
  onSelect,
  onLoadMore,
}: Props) {
  const { t } = useI18n();

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width,
        minWidth: width === "100%" ? undefined : 260,
        flexShrink: 0,
        borderRight: width === "100%" ? undefined : "1px solid var(--border)",
        minHeight: 0,
        background: "var(--bg-panel)",
      }}
    >
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
        {rows.map((row, index) => {
          const commit = commits[index];
          if (!commit) return null;
          const active = commit.sha === selectedSha;
          return (
            <button
              key={commit.sha}
              type="button"
              data-git-commit={commit.sha}
              aria-current={active ? "true" : undefined}
              onClick={() => onSelect(commit.sha)}
              title={`${commit.shortSha} ${commit.subject}`}
              style={{
                display: "flex",
                alignItems: "stretch",
                gap: 4,
                width: "100%",
                minWidth: 0,
                height: ROW_HEIGHT,
                padding: "0 8px 0 4px",
                background: active ? "var(--bg-selected)" : "transparent",
                border: "none",
                borderLeft: `2px solid ${active ? "var(--accent)" : "transparent"}`,
                color: active ? "var(--text)" : "var(--text-muted)",
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              <GitGraph row={row} laneCount={laneCount} height={ROW_HEIGHT} />
              <span style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", gap: 2 }}>
                <span
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontSize: 12,
                    color: "var(--text)",
                  }}
                >
                  {commit.subject}
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 10, color: "var(--text-dim)", minWidth: 0 }}>
                  {commit.refs.slice(0, 2).map((ref) => (
                    <span
                      key={ref}
                      title={ref}
                      style={{
                        flexShrink: 0,
                        maxWidth: 96,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        padding: "0 4px",
                        border: "1px solid var(--border)",
                        borderRadius: 4,
                        fontSize: 9,
                        lineHeight: "13px",
                        color: "var(--text-muted)",
                        ...refStyle(ref),
                      }}
                    >
                      {ref}
                    </span>
                  ))}
                  <span style={{ fontFamily: "var(--font-mono)", flexShrink: 0 }}>{commit.shortSha}</span>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{commit.author}</span>
                  <span style={{ flexShrink: 0 }}>{formatGitDate(commit.date, "short")}</span>
                </span>
              </span>
            </button>
          );
        })}
        {hasMore && (
          <div style={{ padding: 8 }}>
            <button
              type="button"
              onClick={onLoadMore}
              disabled={loadingMore}
              style={{
                width: "100%",
                height: 26,
                borderRadius: 5,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                color: "var(--text-muted)",
                fontSize: 11,
                cursor: loadingMore ? "default" : "pointer",
              }}
            >
              {loadingMore ? t("i18n.loading") : t("git.loadMore")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

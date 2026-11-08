"use client";

import { useI18n } from "@/hooks/useI18n";
import type { GitRangeState } from "@/hooks/useGitRange";
import { CenteredNotice, GitFileBrowser } from "./GitFileBrowser";
import type { GitDiffLayout } from "./GitDiffView";

interface Props {
  cwd: string;
  /** The branch the other side is compared with. */
  base: string;
  /** The compared branch; null asks for the checked-out one. */
  target: string | null;
  state: GitRangeState;
  narrow: boolean;
  layout: GitDiffLayout;
  onLayoutChange: (layout: GitDiffLayout) => void;
  onCopyReference: (reference: string) => void;
}

/**
 * Everything the compared branch changed since it diverged from a base: the
 * files it touched and their diffs, plus how far it moved (commits ahead and
 * behind) and where the comparison starts (the merge base).
 */
export function GitRangeChanges({ cwd, base, target, state, narrow, layout, onLayoutChange, onCopyReference }: Props) {
  const { t } = useI18n();

  if (state.status === "loading" || state.status === "idle") return <CenteredNotice>{t("git.loadingRange")}</CenteredNotice>;
  if (state.status === "error") return <CenteredNotice tone="error">{state.message}</CenteredNotice>;

  const range = state.range;
  const files = range.files ?? [];

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}>
      <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)", background: "var(--bg-panel)", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 600, color: "var(--text)", minWidth: 0 }}>
          <span
            data-git-range-base={range.base?.ref}
            title={range.base?.sha}
            style={{ fontFamily: "var(--font-mono)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          >
            {range.base?.ref}
          </span>
          <span style={{ color: "var(--text-dim)", flexShrink: 0 }}>→</span>
          <span
            data-git-range-target={range.target?.ref}
            title={range.target?.sha}
            style={{ fontFamily: "var(--font-mono)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          >
            {range.target?.ref}
          </span>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 3, fontSize: 11, color: "var(--text-dim)" }}>
          <span>{(range.ahead ?? 0) === 1 ? t("git.rangeAheadOne") : t("git.rangeAhead", { count: range.ahead ?? 0 })}</span>
          {(range.behind ?? 0) > 0 && <span>· {t("git.rangeBehind", { count: range.behind ?? 0 })}</span>}
          <span>·</span>
          <span>
            {t("git.changedFiles", { count: files.length })}
            {files.length > 0 ? ` · +${range.additions ?? 0} −${range.deletions ?? 0}` : ""}
          </span>
          {range.mergeBase && (
            <>
              <span>·</span>
              <span style={{ fontFamily: "var(--font-mono)" }} title={range.mergeBase}>
                {t("git.fromMergeBase", { sha: range.mergeBase.slice(0, 7) })}
              </span>
            </>
          )}
        </div>
      </div>
      {files.length === 0 || !range.target ? (
        <CenteredNotice>{t("git.rangeNoChanges")}</CenteredNotice>
      ) : (
        <GitFileBrowser
          source={{ kind: "range", cwd, base, target }}
          files={files}
          referenceSha={range.target.shortSha}
          narrow={narrow}
          layout={layout}
          onLayoutChange={onLayoutChange}
          onCopyReference={onCopyReference}
        />
      )}
    </div>
  );
}

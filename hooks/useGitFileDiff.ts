"use client";

import { useEffect, useState } from "react";
import type { GitCommitFile, GitCommitFileDiffResponse } from "@/lib/git-types";

/** Where a file's patch comes from: one commit, or the branch-vs-base comparison. */
export type GitDiffSource =
  | { kind: "commit"; cwd: string; sha: string }
  /** `target` names the compared branch; null asks for the checked-out one. */
  | { kind: "range"; cwd: string; base: string; target?: string | null };

export type GitFileDiffState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; patch: string }
  | { status: "unavailable"; reason: "binary" | "too-large" | "not-found" | "not-a-repository" }
  | { status: "error"; message: string };

/**
 * The request for one file's patch. `oldPath` goes along for a rename, or git
 * reads the change as an add and a delete.
 */
export function gitFileDiffUrl(source: GitDiffSource, file: GitCommitFile): string {
  const params = new URLSearchParams({ cwd: source.cwd, path: file.path });
  if (source.kind === "commit") {
    params.set("sha", source.sha);
  } else {
    params.set("base", source.base);
    if (source.target) params.set("target", source.target);
  }
  if (file.oldPath) params.set("oldPath", file.oldPath);
  const route = source.kind === "commit" ? "commit-diff" : "range-diff";
  return `/api/git/${route}?${params.toString()}`;
}

export function useGitFileDiff(source: GitDiffSource, file: GitCommitFile | null): GitFileDiffState {
  const [state, setState] = useState<GitFileDiffState>({ status: "idle" });
  // A string, so the effect does not re-run for a source object rebuilt on
  // every render with the same values.
  const url = file ? gitFileDiffUrl(source, file) : null;

  useEffect(() => {
    if (!url) {
      setState({ status: "idle" });
      return;
    }
    const controller = new AbortController();
    setState({ status: "loading" });

    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as GitCommitFileDiffResponse & { error?: string };
        if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
        if (body.supported && body.patch !== undefined) {
          setState({ status: "ready", patch: body.patch });
          return;
        }
        setState({ status: "unavailable", reason: body.reason ?? "not-found" });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: "error", message: error instanceof Error ? error.message : String(error) });
      });

    return () => controller.abort();
  }, [url]);

  return state;
}

"use client";

import { useEffect, useState } from "react";
import type { GitCommitFile, GitCommitFileDiffResponse } from "@/lib/git-types";

export type GitCommitFileDiffState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; patch: string }
  | { status: "unavailable"; reason: "binary" | "too-large" | "not-found" | "not-a-repository" }
  | { status: "error"; message: string };

/**
 * One file's patch in a commit. `oldPath` goes along for a rename, or git reads
 * the change as an add and a delete.
 */
export function useGitCommitFileDiff(
  cwd: string,
  sha: string,
  file: GitCommitFile | null,
): GitCommitFileDiffState {
  const [state, setState] = useState<GitCommitFileDiffState>({ status: "idle" });

  useEffect(() => {
    if (!file) {
      setState({ status: "idle" });
      return;
    }
    const controller = new AbortController();
    setState({ status: "loading" });

    const params = new URLSearchParams({ cwd, sha, path: file.path });
    if (file.oldPath) params.set("oldPath", file.oldPath);
    fetch(`/api/git/commit-diff?${params.toString()}`, { signal: controller.signal })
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
  }, [cwd, file, sha]);

  return state;
}

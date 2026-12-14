"use client";

import type { Translate } from "@/lib/i18n/types";

import { useEffect, useState } from "react";
import type { GitCommitDetail, GitCommitResponse } from "@/lib/git-types";

export type GitCommitState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; commit: GitCommitDetail }
  | { status: "error"; message: string };

/**
 * One commit's metadata and changed files. A new selection clears the old
 * commit first, so the detail never shows one commit under another's name.
 */
export function useGitCommitDetail(
  cwd: string | null,
  sha: string | null,
  translate: Translate,
): GitCommitState {
  const [state, setState] = useState<GitCommitState>({ status: "idle" });

  useEffect(() => {
    if (!cwd || !sha) {
      setState({ status: "idle" });
      return;
    }
    const controller = new AbortController();
    setState({ status: "loading" });

    const params = new URLSearchParams({ cwd, sha });
    fetch(`/api/git/commit?${params.toString()}`, { signal: controller.signal })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as GitCommitResponse & { error?: string };
        if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
        if (!body.supported || !body.commit) throw new Error(translate("git.commitLoadFailed"));
        setState({ status: "ready", commit: body.commit });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: "error", message: error instanceof Error ? error.message : String(error) });
      });

    return () => controller.abort();
  }, [cwd, sha, translate]);

  return state;
}

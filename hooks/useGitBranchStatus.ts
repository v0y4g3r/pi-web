"use client";

import { useEffect, useState } from "react";
import type { GitBranchStatus } from "@/lib/git-branch-status";

/** How often a visible page asks again; a page in the background does not. */
export const BRANCH_STATUS_POLL_MS = 8000;

/**
 * The branch state of the folder a chat runs in, for its footer. Polled rather than pushed:
 * a commit, a fetch or a `git push` in the terminal changes it without any event reaching
 * this page. A request in flight is aborted when the folder changes or the poll repeats.
 */
export function useGitBranchStatus(cwd: string | null): GitBranchStatus | null {
  const [status, setStatus] = useState<GitBranchStatus | null>(null);

  useEffect(() => {
    setStatus(null);
    if (!cwd) return;
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const poll = async () => {
      // A hidden page asks nothing: `git status` walks the worktree.
      if (document.visibilityState === "hidden") {
        timer = setTimeout(poll, BRANCH_STATUS_POLL_MS);
        return;
      }
      controller?.abort();
      const current = new AbortController();
      controller = current;
      try {
        const response = await fetch(`/api/git/branch?cwd=${encodeURIComponent(cwd)}`, {
          signal: current.signal,
          cache: "no-store",
        });
        if (!response.ok) return;
        const next = await response.json() as GitBranchStatus;
        if (!stopped && controller === current) setStatus(next);
      } catch {
        // An aborted or failed poll keeps the last answer: the next one asks again.
      } finally {
        if (!stopped && controller === current) timer = setTimeout(poll, BRANCH_STATUS_POLL_MS);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(timer);
      void poll();
    };

    void poll();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [cwd]);

  return status;
}

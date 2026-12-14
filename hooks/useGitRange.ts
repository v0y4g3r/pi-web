"use client";

import type { Translate } from "@/lib/i18n/types";

import { useCallback, useEffect, useRef, useState } from "react";
import type { GitRangeResponse } from "@/lib/git-types";

export type GitRangeState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; range: GitRangeResponse }
  | { status: "error"; message: string };

export interface GitRangeComparison {
  state: GitRangeState;
  /** Fetch the comparison again (the panel's refresh button). */
  refresh: () => void;
}

function failureMessage(reason: GitRangeResponse["reason"], translate: Translate): string {
  if (reason === "no-merge-base") return translate("git.noMergeBase");
  if (reason === "not-a-repository") return translate("git.notARepository");
  return translate("git.rangeFailed");
}

/**
 * What `target` (default: the checked-out branch) changed since it diverged
 * from `base`. No base means no comparison (`idle`), so the panel keeps showing
 * the commit list.
 */
export function useGitRange(
  cwd: string | null,
  base: string | null,
  target: string | null,
  translate: Translate,
): GitRangeComparison {
  const [state, setState] = useState<GitRangeState>({ status: "idle" });
  const [revision, setRevision] = useState(0);
  const requestRef = useRef(0);

  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    if (!cwd || !base) {
      setState({ status: "idle" });
      return;
    }
    const ticket = ++requestRef.current;
    setState({ status: "loading" });

    const params = new URLSearchParams({ cwd, base });
    if (target) params.set("target", target);
    fetch(`/api/git/range?${params.toString()}`)
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as GitRangeResponse & { error?: string };
        if (ticket !== requestRef.current) return;
        if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
        if (!body.supported) throw new Error(failureMessage(body.reason, translate));
        setState({ status: "ready", range: body });
      })
      .catch((error: unknown) => {
        if (ticket !== requestRef.current) return;
        setState({ status: "error", message: error instanceof Error ? error.message : String(error) });
      });
  }, [base, cwd, revision, target, translate]);

  return { state, refresh };
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { GitLogResponse, GitLogScope } from "@/lib/git-types";

/** How many commits one page of history asks for. */
export const GIT_LOG_PAGE_SIZE = 50;

export interface GitLogHistory {
  log: GitLogResponse | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  /** Load the first page again (first show, refresh, another scope or project). */
  refresh: () => Promise<void>;
  /** Append the next page to the commits already listed. */
  loadMore: () => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The history of `cwd` under `scope`. A page replaces the list, "load more"
 * appends to it, and a response that arrives after a newer request is dropped
 * (the browser may change the scope while a page is in flight).
 */
export function useGitLog(cwd: string | null, scope: GitLogScope): GitLogHistory {
  const [log, setLog] = useState<GitLogResponse | null>(null);
  const [loading, setLoading] = useState(cwd !== null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const fetchPage = useCallback(async (skip: number): Promise<GitLogResponse> => {
    const params = new URLSearchParams({ cwd: cwd ?? "", limit: String(GIT_LOG_PAGE_SIZE), skip: String(skip) });
    if (scope.kind === "all") params.set("scope", "all");
    if (scope.kind === "branch") {
      params.set("scope", "branch");
      params.set("branch", scope.name);
    }
    const response = await fetch(`/api/git/log?${params.toString()}`);
    const body = (await response.json().catch(() => ({}))) as GitLogResponse & { error?: string };
    if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
    return body;
  }, [cwd, scope]);

  const refresh = useCallback(async () => {
    if (!cwd) {
      setLog(null);
      setError(null);
      setLoading(false);
      return;
    }
    const ticket = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const page = await fetchPage(0);
      if (ticket === requestRef.current) setLog(page);
    } catch (fetchError) {
      if (ticket !== requestRef.current) return;
      setLog(null);
      setError(errorMessage(fetchError));
    } finally {
      if (ticket === requestRef.current) setLoading(false);
    }
  }, [cwd, fetchPage]);

  const loadMore = useCallback(async () => {
    if (!cwd || !log) return;
    const ticket = ++requestRef.current;
    setLoadingMore(true);
    try {
      const page = await fetchPage(log.commits.length);
      if (ticket !== requestRef.current) return;
      setLog((previous) => previous
        ? { ...page, commits: [...previous.commits, ...page.commits] }
        : page);
    } catch (fetchError) {
      if (ticket === requestRef.current) setError(errorMessage(fetchError));
    } finally {
      if (ticket === requestRef.current) setLoadingMore(false);
    }
  }, [cwd, fetchPage, log]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { log, loading, loadingMore, error, refresh, loadMore };
}

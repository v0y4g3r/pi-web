import type { GitBranchRef, GitCommitFile, GitCommitSummary } from "./git-types";

/** `git log`'s `%x1f` field separator; `%D` leaves decorations in one field. */
const FIELD = "\u001f";

/** `git log --format=%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%s%x1f%D`, one commit per line. */
export function parseGitLog(text: string): GitCommitSummary[] {
  const commits: GitCommitSummary[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const [sha, shortSha, parents, author, authorEmail, date, subject, refs] = line.split(FIELD);
    if (!sha || !shortSha) continue;
    commits.push({
      sha,
      shortSha,
      parents: parents ? parents.split(" ").filter(Boolean) : [],
      author: author ?? "",
      authorEmail: authorEmail ?? "",
      date: date ?? "",
      subject: subject ?? "",
      refs: (refs ?? "").split(", ").map((ref) => ref.trim()).filter(Boolean),
    });
  }
  return commits;
}

/**
 * `git for-each-ref --format=%(refname:short)%09%(HEAD)%09%(objectname:short)%09%(refname)`.
 * A remote's symbolic `origin/HEAD` row is left out: it names no branch of its own.
 */
export function parseGitBranchRefs(text: string): GitBranchRef[] {
  const branches: GitBranchRef[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const [name, head, shortSha, refname] = line.split("\t");
    if (!name || !refname) continue;
    const remote = refname.startsWith("refs/remotes/");
    // A remote's symbolic HEAD is a symref, not a branch: git shortens it to
    // the bare remote name ("origin"), so decide by its full ref, not the name.
    if (remote && (refname.endsWith("/HEAD") || name.endsWith("/HEAD"))) continue;
    branches.push({ name, fullName: refname, current: head === "*", remote, shortSha: shortSha ?? "" });
  }
  return branches;
}

type GitChangeKind = GitCommitFile["status"];

export interface GitNameStatusEntry {
  code: GitCommitFile["code"];
  status: GitChangeKind;
  path: string;
  oldPath?: string;
}

export interface GitNumstatEntry {
  additions: number;
  deletions: number;
  binary: boolean;
}

const CHANGE_CODES: Record<string, GitChangeKind> = {
  A: "added",
  M: "modified",
  D: "deleted",
  R: "renamed",
  C: "copied",
  // A typechange or an unmerged entry is still a change to that path.
  T: "modified",
  U: "modified",
};

/**
 * `git diff -z --name-status -M`: NUL-separated status and paths, where a
 * rename or copy carries both paths (`R075\0old\0new\0`).
 */
export function parseGitNameStatus(output: string): GitNameStatusEntry[] {
  const tokens = output.split("\0");
  const entries: GitNameStatusEntry[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!token) continue;
    const code = token[0];
    const status = CHANGE_CODES[code];
    if (!status) continue;
    if (code === "R" || code === "C") {
      const oldPath = tokens[++i];
      const newPath = tokens[++i];
      if (!oldPath || !newPath) break;
      entries.push({ code: code as "R" | "C", status, path: newPath, oldPath });
      continue;
    }
    const path = tokens[++i];
    if (!path) break;
    entries.push({ code: code as "A" | "M" | "D", status, path });
  }
  return entries;
}

/**
 * `git diff -z --numstat -M`, keyed by the new path. A rename's numbers are the
 * token `add\tdel\t` followed by its two paths; a binary file reports `-`/`-`.
 */
export function parseGitNumstat(output: string): Map<string, GitNumstatEntry> {
  const stats = new Map<string, GitNumstatEntry>();
  const tokens = output.split("\0");
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!token) continue;
    const firstTab = token.indexOf("\t");
    if (firstTab === -1) continue;
    const secondTab = token.indexOf("\t", firstTab + 1);
    if (secondTab === -1) continue;
    let path = token.slice(secondTab + 1);
    if (!path) {
      // A rename leaves the path field empty and names both paths next.
      i += 2;
      path = tokens[i] ?? "";
    }
    if (!path) continue;
    const additions = Number(token.slice(0, firstTab));
    const deletions = Number(token.slice(firstTab + 1, secondTab));
    const binary = !Number.isFinite(additions) || !Number.isFinite(deletions);
    stats.set(path, {
      additions: binary ? 0 : additions,
      deletions: binary ? 0 : deletions,
      binary,
    });
  }
  return stats;
}

/** Change statuses and their line counts, aligned by the file's new path. */
export function mergeGitCommitFiles(
  changes: readonly GitNameStatusEntry[],
  stats: ReadonlyMap<string, GitNumstatEntry>,
): GitCommitFile[] {
  return changes.map((change) => {
    const counts = stats.get(change.path);
    return {
      path: change.path,
      ...(change.oldPath ? { oldPath: change.oldPath } : {}),
      status: change.status,
      code: change.code,
      additions: counts?.additions ?? 0,
      deletions: counts?.deletions ?? 0,
      binary: counts?.binary ?? false,
    };
  });
}

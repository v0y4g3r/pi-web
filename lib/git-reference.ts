/**
 * The reference copied from a diff line: the commit, the file, the line, e.g.
 * `3f9a1c2 src/lib/patch.ts:42` or `3f9a1c2 src/lib/patch.ts:42-58`.
 */
export interface GitLineReference {
  shortSha: string;
  path: string;
  startLine: number;
  endLine?: number;
}

export function formatGitLineReference(reference: GitLineReference): string {
  const { shortSha, path, startLine, endLine } = reference;
  const line = endLine !== undefined && endLine > startLine ? `${startLine}-${endLine}` : `${startLine}`;
  return `${shortSha} ${path}:${line}`;
}

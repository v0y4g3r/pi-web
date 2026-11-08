/** A commit as the graph needs it: its id and the ids of its parents. */
export interface GitGraphCommit {
  sha: string;
  parents: readonly string[];
}

export interface GitGraphEdge {
  /** The parent commit this edge leads to. */
  sha: string;
  /** The lane that parent occupies below this row. */
  lane: number;
}

/**
 * One row of the commit graph. `before` is the lane state above the row (each
 * entry a commit an open lane still waits for), `after` the state below it;
 * `lane` is the column of this row's commit and `edges` connect it to its
 * parents. Lane indices are positions in those arrays, so a lane that moves is
 * drawn as a connector at the row's middle (see `GitGraph` in the panel).
 */
export interface GitGraphRow {
  sha: string;
  lane: number;
  before: string[];
  after: string[];
  edges: GitGraphEdge[];
}

/**
 * Lane assignment for a page of history in git log order (newest first). Lanes
 * are not compacted beyond what a commit's own lane frees: a branch keeps its
 * column until its last commit, so a merge's second line stays beside the
 * trunk instead of jumping across it.
 */
export function buildGitGraph(commits: readonly GitGraphCommit[]): GitGraphRow[] {
  let lanes: string[] = [];
  const rows: GitGraphRow[] = [];

  for (const commit of commits) {
    let lane = lanes.indexOf(commit.sha);
    if (lane === -1) {
      // Its parents were never seen above it: this page starts here.
      lane = lanes.length;
      lanes = [...lanes, commit.sha];
    }
    // Two lanes can wait for the same commit when branches were merged; the
    // commit sits in the first and the others end there.
    lanes = lanes.filter((sha, index) => sha !== commit.sha || index === lane);
    const before = lanes.slice();

    const after = lanes.filter((_, index) => index !== lane);
    const edges: GitGraphEdge[] = [];
    for (let index = 0; index < commit.parents.length; index++) {
      const parent = commit.parents[index];
      if (edges.some((edge) => edge.sha === parent)) continue;
      let parentLane = after.indexOf(parent);
      if (parentLane === -1) {
        // The first parent continues this commit's column; further parents
        // (a merge) open new lanes at the right.
        const at = index === 0 ? Math.min(lane, after.length) : after.length;
        after.splice(at, 0, parent);
        parentLane = at;
      }
      edges.push({ sha: parent, lane: parentLane });
    }

    rows.push({ sha: commit.sha, lane, before, after, edges });
    lanes = after;
  }

  return rows;
}

/** The widest lane index any row touches, plus one: how many columns to draw. */
export function gitGraphLaneCount(rows: readonly GitGraphRow[]): number {
  return rows.reduce((count, row) => Math.max(count, row.lane + 1, row.before.length, row.after.length), 0);
}

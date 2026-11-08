"use client";

import type { GitGraphRow } from "@/lib/git-graph";

/** Lane colors, one per column; reused when a history has more lanes than this. */
const LANE_COLORS = [
  "#4f9cf9",
  "#f0a35e",
  "#59c48a",
  "#c084fc",
  "#f2637d",
  "#3fbdc8",
  "#d4b106",
  "#8f9bb3",
];

const LANE_STEP = 12;

function gitLaneColor(lane: number): string {
  return LANE_COLORS[lane % LANE_COLORS.length];
}

/**
 * One commit row's slice of the graph: the lanes above run down to the middle,
 * the lanes below leave from it, and every commit-to-parent (or moving-lane)
 * connection is a segment across the row's middle. Adjacent rows share the
 * state at their border, so the lines join.
 */
export function GitGraph({ row, laneCount, height }: { row: GitGraphRow; laneCount: number; height: number }) {
  const lanes = Math.max(1, laneCount);
  const width = lanes * LANE_STEP;
  const x = (lane: number) => lane * LANE_STEP + LANE_STEP / 2;
  const middle = height / 2;
  const strokeWidth = 1.8;

  // A lane that keeps running but moved columns (the row closed a lane left of
  // it) crosses at the middle rather than breaking apart.
  const continuations = row.before.flatMap((sha, index) => {
    if (index === row.lane || sha === row.sha) return [];
    const next = row.after.indexOf(sha);
    if (next === -1 || next === index) return [];
    return [{ from: index, to: next }];
  });

  return (
    <svg width={width} height={height} aria-hidden="true" style={{ flexShrink: 0, alignSelf: "stretch" }}>
      {row.before.map((sha, index) => (
        <line
          key={`before-${index}-${sha}`}
          x1={x(index)}
          x2={x(index)}
          y1={0}
          y2={middle}
          stroke={gitLaneColor(index)}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
      ))}
      {row.after.map((sha, index) => (
        <line
          key={`after-${index}-${sha}`}
          x1={x(index)}
          x2={x(index)}
          y1={middle}
          y2={height}
          stroke={gitLaneColor(index)}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
      ))}
      {continuations.map((edge) => (
        <line
          key={`move-${edge.from}-${edge.to}`}
          x1={x(edge.from)}
          x2={x(edge.to)}
          y1={middle}
          y2={middle}
          stroke={gitLaneColor(edge.to)}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
      ))}
      {row.edges.map((edge) => (
        <line
          key={`edge-${edge.sha}-${edge.lane}`}
          x1={x(row.lane)}
          x2={x(edge.lane)}
          y1={middle}
          y2={middle}
          stroke={gitLaneColor(edge.lane)}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
      ))}
      <circle
        cx={x(row.lane)}
        cy={middle}
        r={3.6}
        fill={gitLaneColor(row.lane)}
        stroke="var(--bg-panel)"
        strokeWidth={1.5}
      />
    </svg>
  );
}

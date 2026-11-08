import { NextRequest, NextResponse } from "next/server";
import { getGitLog } from "@/lib/git-log";
import { resolveGitCwd } from "@/lib/git-request";
import type { GitLogScope } from "@/lib/git-types";

const MAX_LIMIT = 200;
const DEFAULT_LIMIT = 50;

function clampInteger(raw: string | null, fallback: number, min: number, max: number): number {
  const value = Number(raw);
  if (!Number.isInteger(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function parseScope(raw: string | null, branch: string | null): GitLogScope {
  if (raw === "all") return { kind: "all" };
  if (raw === "branch" && branch?.trim()) return { kind: "branch", name: branch.trim() };
  return { kind: "current" };
}

export async function GET(request: NextRequest) {
  try {
    const resolved = await resolveGitCwd(request.nextUrl.searchParams.get("cwd"));
    if ("error" in resolved) return resolved.error;

    const params = request.nextUrl.searchParams;
    const limit = clampInteger(params.get("limit"), DEFAULT_LIMIT, 1, MAX_LIMIT);
    const skip = clampInteger(params.get("skip"), 0, 0, 1_000_000);
    const scope = parseScope(params.get("scope"), params.get("branch"));

    return NextResponse.json(await getGitLog(resolved.cwd, { limit, skip, scope }));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

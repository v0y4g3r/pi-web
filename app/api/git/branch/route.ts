import { NextRequest, NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { readGitBranchStatus } from "@/lib/git-branch-status-server";
import { resolveGitCwd } from "@/lib/git-request";

/** The chat footer's branch cell: branch, upstream distance and uncommitted state. */
export async function GET(request: NextRequest) {
  try {
    const resolved = await resolveGitCwd(request.nextUrl.searchParams.get("cwd"));
    if ("error" in resolved) return resolved.error;
    return NextResponse.json(await readGitBranchStatus(resolved.cwd, request.signal));
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}

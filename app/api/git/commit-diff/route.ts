import { NextRequest, NextResponse } from "next/server";
import { getGitCommitFileDiff } from "@/lib/git-log";
import { resolveGitCwd } from "@/lib/git-request";

// GET /api/git/commit-diff?cwd=&sha=&path=&oldPath=
//   →  one file's patch in that commit (diffed against the commit's first parent)
export async function GET(request: NextRequest) {
  try {
    const resolved = await resolveGitCwd(request.nextUrl.searchParams.get("cwd"));
    if ("error" in resolved) return resolved.error;

    const params = request.nextUrl.searchParams;
    const sha = params.get("sha")?.trim() ?? "";
    const filePath = params.get("path")?.trim() ?? "";
    const oldPath = params.get("oldPath")?.trim() || undefined;
    if (!sha || !filePath) {
      return NextResponse.json({ error: "sha and path are required" }, { status: 400 });
    }

    return NextResponse.json(await getGitCommitFileDiff(resolved.cwd, sha, filePath, oldPath));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

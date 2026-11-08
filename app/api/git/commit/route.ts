import { NextRequest, NextResponse } from "next/server";
import { getGitCommit } from "@/lib/git-log";
import { resolveGitCwd } from "@/lib/git-request";

// GET /api/git/commit?cwd=&sha=  →  one commit's metadata and its changed files
export async function GET(request: NextRequest) {
  try {
    const resolved = await resolveGitCwd(request.nextUrl.searchParams.get("cwd"));
    if ("error" in resolved) return resolved.error;

    const sha = request.nextUrl.searchParams.get("sha")?.trim() ?? "";
    if (!sha) {
      return NextResponse.json({ error: "sha is required" }, { status: 400 });
    }

    return NextResponse.json(await getGitCommit(resolved.cwd, sha));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

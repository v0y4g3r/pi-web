import { NextRequest, NextResponse } from "next/server";
import { getGitRangeFileDiff } from "@/lib/git-range";
import { resolveGitCwd } from "@/lib/git-request";

// GET /api/git/range-diff?cwd=&base=&target=&path=&oldPath=
//   →  one file's patch in the branch-vs-base comparison (target defaults to HEAD)
export async function GET(request: NextRequest) {
  try {
    const resolved = await resolveGitCwd(request.nextUrl.searchParams.get("cwd"));
    if ("error" in resolved) return resolved.error;

    const params = request.nextUrl.searchParams;
    const base = params.get("base")?.trim() ?? "";
    const target = params.get("target")?.trim() || null;
    const filePath = params.get("path")?.trim() ?? "";
    const oldPath = params.get("oldPath")?.trim() || undefined;
    if (!base || !filePath) {
      return NextResponse.json({ error: "base and path are required" }, { status: 400 });
    }

    return NextResponse.json(await getGitRangeFileDiff(resolved.cwd, base, filePath, oldPath, target));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

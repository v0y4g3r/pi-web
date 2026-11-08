import { NextRequest, NextResponse } from "next/server";
import { getGitRange } from "@/lib/git-range";
import { resolveGitCwd } from "@/lib/git-request";

// GET /api/git/range?cwd=&base=&target=  →  what `target` (default HEAD)
// changed since it diverged from `base`: its files, line totals, ahead/behind.
export async function GET(request: NextRequest) {
  try {
    const resolved = await resolveGitCwd(request.nextUrl.searchParams.get("cwd"));
    if ("error" in resolved) return resolved.error;

    const params = request.nextUrl.searchParams;
    const base = params.get("base")?.trim() ?? "";
    const target = params.get("target")?.trim() || null;
    if (!base) {
      return NextResponse.json({ error: "base is required" }, { status: 400 });
    }

    return NextResponse.json(await getGitRange(resolved.cwd, base, target));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

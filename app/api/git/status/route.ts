import { NextRequest, NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { getGitStatus } from "@/lib/git-changes";
import { resolveGitCwd } from "@/lib/git-request";

export async function GET(request: NextRequest) {
  try {
    // resolveGitCwd (lib/git-request.ts) is the shared gate of the git routes:
    // absolute, existing, inside the allowed roots. The request's signal stops
    // the scan when a newer refresh replaced it (upstream #1584 follow-up).
    const resolved = await resolveGitCwd(request.nextUrl.searchParams.get("cwd"));
    if ("error" in resolved) return resolved.error;

    return NextResponse.json(await getGitStatus(resolved.cwd, request.signal));
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}

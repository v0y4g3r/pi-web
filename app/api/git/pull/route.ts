import { NextRequest, NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { pullGitRepository } from "@/lib/git-pull-server";
import { resolveGitCwd } from "@/lib/git-request";

/**
 * A project's "Update project": `git pull` in the project's folder, with nothing
 * checked in front of it. git itself decides whether the pull can run (a dirty
 * tree, a detached HEAD, no upstream, a conflict); its message is the answer,
 * passed through unchanged, and the sidebar shows it when the pull fails.
 */
export async function POST(request: NextRequest) {
  try {
    const { cwd } = (await request.json() ?? {}) as { cwd?: unknown };
    if (typeof cwd !== "string" || !cwd) {
      return NextResponse.json({ error: "cwd is required" }, { status: 400 });
    }
    // The access gate every /api/git route shares, not a git pre-check.
    const resolved = await resolveGitCwd(cwd);
    if ("error" in resolved) return resolved.error;

    const result = await pullGitRepository(resolved.cwd);
    return NextResponse.json({ result }, { status: result.ok ? 200 : 502 });
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}

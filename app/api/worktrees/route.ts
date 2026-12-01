import { NextResponse } from "next/server";
import { existsSync } from "fs";
import { addPullRequestWorktree, addWorktree, findCurrentWorktreePath, listWorktrees, readWorktreeRemovalPreview, removeWorktree, resolveProject, WorktreeBranchInUseError, worktreeRemovalRequiresForce } from "@/lib/worktree";
import { PullRequestWorktreeError } from "@/lib/github-pr-worktree";
import { allowFileRoot, getAllowedFileRoots, isExistingFilePathAllowed, isFilePathAllowed } from "@/lib/file-access";
import { projectIdentityKey } from "@/lib/project-identity";
import { errorMessage } from "@/lib/errors";
import { hasBusyRpcSessionInWorktree } from "@/lib/rpc-manager";

class WorktreeBusyError extends Error {}

/** Same gate as /api/files: only session cwds / project roots / explicitly
 *  allowed dirs may be inspected or mutated through this endpoint. */
async function checkCwdAllowed(cwd: string): Promise<NextResponse | null> {
  const allowedRoots = await getAllowedFileRoots();
  if (!isFilePathAllowed(cwd, allowedRoots) || !isExistingFilePathAllowed(cwd, allowedRoots)) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }
  return null;
}

// GET /api/worktrees?cwd=  →  { projectRoot, projectKey, isGit, isTopLevel, currentWorktreePath, worktrees }
// &removalPreview=1 inspects just the current linked checkout for the archive dialog.
export async function GET(req: Request) {
  try {
    const params = new URL(req.url).searchParams;
    const cwd = params.get("cwd");
    if (!cwd) {
      return NextResponse.json({ error: "cwd is required" }, { status: 400 });
    }
    const denied = await checkCwdAllowed(cwd);
    if (denied) return denied;

    const project = await resolveProject(cwd);
    let worktrees: Awaited<ReturnType<typeof listWorktrees>> = [];
    let currentWorktreePath: string | null = null;
    let isGit = true;
    try {
      // For a removed-worktree cwd (session of a deleted worktree), fall back
      // to the inferred project root so the switcher still shows the project.
      worktrees = await listWorktrees(existsSync(cwd) ? cwd : project.projectRoot);
      currentWorktreePath = findCurrentWorktreePath(worktrees, cwd);
    } catch {
      isGit = false;
    }
    // Every listed path is a git-verified worktree of this project; allow the
    // file explorer to browse them even before they have any session (the
    // in-memory allowlist from addWorktree does not survive server restarts).
    for (const w of worktrees) allowFileRoot(w.path);
    const previewRequested = params.get("removalPreview") === "1";
    // A failed status read must not be mistaken for a clean checkout.
    const removalPreview = previewRequested && currentWorktreePath && worktrees.some((w) => w.path === currentWorktreePath && !w.isMain)
      ? await readWorktreeRemovalPreview(currentWorktreePath).catch(() => null)
      : undefined;
    return NextResponse.json({
      projectRoot: project.projectRoot,
      projectKey: projectIdentityKey(project.projectRoot),
      isGit,
      isTopLevel: project.isTopLevel,
      currentWorktreePath,
      worktrees,
      removalPreview,
    }, previewRequested ? { headers: { "Cache-Control": "no-store" } } : undefined);
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

// POST /api/worktrees  body: { cwd, branch } or { cwd, pullRequestUrl }  →  { path, branch }
//   409 { code: "branch_in_use", branch, worktreePath } when another worktree has the branch,
//   code "branch_worktree_missing" when that worktree's folder is gone (git worktree prune clears it)
export async function POST(req: Request) {
  try {
    const { cwd, branch, pullRequestUrl } = (await req.json() ?? {}) as { cwd?: unknown; branch?: unknown; pullRequestUrl?: unknown };
    if (typeof cwd !== "string" || !cwd) {
      return NextResponse.json({ error: "cwd is required" }, { status: 400 });
    }
    const denied = await checkCwdAllowed(cwd);
    if (denied) return denied;
    if (!existsSync(cwd)) {
      return NextResponse.json({ error: `Directory does not exist: ${cwd}` }, { status: 400 });
    }
    if (pullRequestUrl !== undefined) {
      if (typeof pullRequestUrl !== "string" || branch !== undefined) {
        throw new PullRequestWorktreeError("invalid_pr_url", "Enter a GitHub pull request URL instead of a branch.");
      }
      return NextResponse.json(await addPullRequestWorktree(cwd, pullRequestUrl));
    }
    if (typeof branch !== "string" || !branch) {
      return NextResponse.json({ error: "branch is required" }, { status: 400 });
    }
    return NextResponse.json(await addWorktree(cwd, branch));
  } catch (error) {
    const message = errorMessage(error);
    if (error instanceof PullRequestWorktreeError) {
      return NextResponse.json({ error: message, code: error.code, worktreePath: error.worktreePath }, {
        status: error.code === "gh_required" ? 503 : error.code === "pr_worktree_exists" ? 409 : 400,
      });
    }
    if (error instanceof WorktreeBranchInUseError) {
      return NextResponse.json(
        {
          error: message,
          code: error.missing ? "branch_worktree_missing" : "branch_in_use",
          branch: error.branch,
          worktreePath: error.worktreePath,
        },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

// DELETE /api/worktrees  body: { cwd, path, force? }
export async function DELETE(req: Request) {
  try {
    const body = await req.json() as { cwd?: string; path?: string; force?: boolean };
    if (!body.cwd || typeof body.cwd !== "string") {
      return NextResponse.json({ error: "cwd is required" }, { status: 400 });
    }
    if (!body.path || typeof body.path !== "string") {
      return NextResponse.json({ error: "path is required" }, { status: 400 });
    }
    const denied = await checkCwdAllowed(body.cwd);
    if (denied) return denied;

    await removeWorktree(body.cwd, body.path, body.force === true, (path) => {
      if (hasBusyRpcSessionInWorktree(path)) throw new WorktreeBusyError("Wait for active sessions in this worktree to finish.");
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    const message = errorMessage(error);
    if (error instanceof WorktreeBusyError) return NextResponse.json({ error: message, code: "worktree-busy" }, { status: 409 });
    // Git refuses some worktree removals without --force, including worktrees
    // with submodule state. Surface that so the UI can offer confirmation.
    const dirty = worktreeRemovalRequiresForce(message);
    return NextResponse.json({ error: message, dirty }, { status: dirty ? 409 : 400 });
  }
}

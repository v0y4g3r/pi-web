import fs from "fs";
import { NextResponse } from "next/server";
import {
  getAllowedFileRoots,
  isExistingFilePathAllowed,
  isFilePathAllowed,
  isWindowsAbsolutePath,
} from "./file-access";

export type GitCwdResult = { cwd: string } | { error: NextResponse };

/**
 * The gate every /api/git route shares: an absolute, existing directory inside
 * the file access allow-list (the same roots /api/files serves). Resolving
 * links is part of the check, so a junction inside a root cannot stand in for
 * a folder outside it.
 */
export async function resolveGitCwd(value: string | null | undefined): Promise<GitCwdResult> {
  // No trim: a path may end in a space (#1667), and one made of spaces fails
  // the absolute-path check below like any other relative path.
  const cwd = value ?? "";
  if (!cwd || (!cwd.startsWith("/") && !isWindowsAbsolutePath(cwd))) {
    return { error: NextResponse.json({ error: "cwd must be an absolute path" }, { status: 400 }) };
  }

  const allowedRoots = await getAllowedFileRoots();
  if (!isFilePathAllowed(cwd, allowedRoots)) {
    return { error: NextResponse.json({ error: "Access denied" }, { status: 403 }) };
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(cwd);
  } catch {
    return { error: NextResponse.json({ error: "Directory not found" }, { status: 404 }) };
  }
  if (!stat.isDirectory()) {
    return { error: NextResponse.json({ error: "Not a directory" }, { status: 400 }) };
  }
  if (!isExistingFilePathAllowed(cwd, allowedRoots)) {
    return { error: NextResponse.json({ error: "Access denied" }, { status: 403 }) };
  }

  return { cwd };
}

import { NextRequest, NextResponse } from "next/server";
import { previewForEntry } from "@/lib/project-tree";
import { getRpcSession } from "@/lib/rpc-manager";
import { getSessionEntries, resolveSessionPath } from "@/lib/session-reader";
import { shortenText } from "@/lib/text-cut";
import type { SessionEntry, SessionEntryLabel } from "@/lib/types";

/** One request's worth of folded rows; the panel expands a chain, not a transcript. */
const MAX_IDS = 500;
/** Session entry ids are short hex-ish tokens; nothing else reaches the file scan. */
const ENTRY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_LABEL_LENGTH = 40;

interface ToolCallBlock {
  type: string;
}

function messageOf(entry: SessionEntry): { role?: string; content?: unknown; toolName?: unknown } | null {
  if (entry.type !== "message") return null;
  const message = (entry as { message?: unknown }).message;
  if (!message || typeof message !== "object") return null;
  return message as { role?: string; content?: unknown; toolName?: unknown };
}

function isToolCallBlock(block: unknown): boolean {
  return typeof block === "object" && block !== null && (block as ToolCallBlock).type === "toolCall";
}

/** Bounded text of a message's content: the first text block, or an image marker. */
function previewText(role: string, content: unknown): string {
  let text = "";
  let hasImage = false;
  if (typeof content === "string") text = content;
  else if (Array.isArray(content)) {
    for (const block of content) {
      if (!block || typeof block !== "object") continue;
      const typed = block as { type?: string; text?: string };
      if (typed.type === "image") hasImage = true;
      if (typed.type === "text" && typeof typed.text === "string") text += (text ? " " : "") + typed.text;
      if (text.length > MAX_LABEL_LENGTH) break;
    }
  }
  const flattened = text.replace(/\s+/g, " ").trim();
  if (flattened.length > MAX_LABEL_LENGTH) return shortenText(flattened, MAX_LABEL_LENGTH);
  if (flattened) return flattened;
  if (hasImage) return "[image]";
  return role === "toolResult" ? "[tool result]" : role === "assistant" ? "[assistant]" : "message";
}

/**
 * One folded entry's label for the branch panel: the same forty-character
 * preview the tree uses for user and assistant turns, a tool result's name and
 * first line, and whether the entry is tool activity (a result, or an
 * assistant message that calls a tool).
 */
function labelForEntry(entry: SessionEntry): SessionEntryLabel {
  const message = messageOf(entry);
  if (!message) return { id: entry.id, type: entry.type };
  const role = typeof message.role === "string" ? message.role : undefined;
  const preview = role === "user" || role === "assistant" ? previewForEntry(entry) : undefined;
  const toolCall = role === "assistant"
    && Array.isArray(message.content)
    && message.content.some(isToolCallBlock);
  const toolName = typeof message.toolName === "string" ? message.toolName : undefined;
  const text = preview?.text ?? (role ? previewText(role, message.content) : undefined);
  return {
    id: entry.id,
    type: entry.type,
    ...(role ? { role } : {}),
    ...(text ? { text: toolName && role === "toolResult" ? `${toolName}: ${text}` : text } : {}),
    ...(role === "toolResult" || toolCall ? { tool: true } : {}),
    ...(toolName ? { toolName } : {}),
  };
}

async function readEntries(sessionId: string): Promise<SessionEntry[] | null> {
  const live = getRpcSession(sessionId);
  if (live?.isAlive()) {
    return live.inner.sessionManager.getEntries() as unknown as SessionEntry[];
  }
  const filePath = await resolveSessionPath(sessionId);
  if (!filePath) return null;
  return getSessionEntries(filePath);
}

// GET /api/sessions/[id]/entries?ids=a,b,c
//   →  bounded labels for entries the summary tree carries only by id (a
//      branch row's folded chain: `compressedEntryIds`). Previews only, never
//      a message body, so expanding a row does not open the summary path.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const ids = (request.nextUrl.searchParams.get("ids") ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    if (ids.length === 0) return NextResponse.json({ entries: [] });
    if (ids.length > MAX_IDS || ids.some((value) => !ENTRY_ID_PATTERN.test(value))) {
      return NextResponse.json({ error: `ids must be up to ${MAX_IDS} session entry ids` }, { status: 400 });
    }

    const entries = await readEntries(id);
    if (!entries) return NextResponse.json({ error: "Session not found" }, { status: 404 });

    const wanted = new Set(ids);
    const labels = new Map<string, SessionEntryLabel>();
    for (const entry of entries) {
      if (!wanted.has(entry.id) || labels.has(entry.id)) continue;
      labels.set(entry.id, labelForEntry(entry));
    }

    // The caller's order (oldest first): the panel prints the chain as it was.
    return NextResponse.json({ entries: ids.flatMap((entryId) => labels.get(entryId) ?? []) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

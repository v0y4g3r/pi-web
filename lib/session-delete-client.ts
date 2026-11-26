type SessionDeleteResponse = { deleted: string[] } | { error: string };

/** Use the server's deleted ids so the browser also closes any deleted descendants. */
export async function deleteSessionMember(
  sessionId: string,
  translate: (key: "agentSwitcher.deleteSubagentBusy" | "sidebar.deleteUnconfirmed") => string,
): Promise<SessionDeleteResponse> {
  const response = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
    cache: "no-store",
  });
  const body = await response.json().catch(() => null) as { deleted?: unknown; code?: string; error?: string } | null;
  if (response.ok) {
    const deleted = Array.isArray(body?.deleted)
      ? body.deleted.filter((id): id is string => typeof id === "string")
      : [];
    // Checkout cleanup is only safe after the server confirms this exact id.
    if (!deleted.includes(sessionId)) return { error: translate("sidebar.deleteUnconfirmed") };
    return { deleted: [...new Set([sessionId, ...deleted])] };
  }
  return {
    error: body?.code === "subagent-active"
      ? translate("agentSwitcher.deleteSubagentBusy")
      : body?.error ?? `HTTP ${response.status}`,
  };
}

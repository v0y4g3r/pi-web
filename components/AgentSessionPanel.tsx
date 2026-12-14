"use client";

import type { Translate } from "@/lib/i18n/types";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { useI18n } from "@/hooks/useI18n";
import { busySubagentSubtrees, canDeleteFamilyMember, countRunningSubagents, sideChatTitle } from "@/lib/session-family";
import { MAX_SESSION_STATS_IDS, type SessionUsageSummary } from "@/lib/session-stats";
import { formatActiveDuration, formatCompactCount, formatCostShort } from "@/lib/session-stats-format";
import { useCopiedValue } from "@/hooks/useCopiedValue";
import { focusIfLost } from "@/lib/stacked-dialog";
import type { SessionInfo, SubagentSessionStatus } from "@/lib/types";
import type { UnreadSessionIds } from "@/lib/unread-markers";
import { DeleteConfirm } from "./SessionTree";
import { CheckIcon, CopyIcon, PencilIcon, SessionUnreadDot, TrashIcon } from "./SidebarIcons";
import { errorMessage } from "@/lib/errors";

interface Props {
  rootSession: SessionInfo;
  subagents: SessionInfo[];
  selectedSessionId: string;
  runningSessionIds: ReadonlySet<string>;
  unreadSessions: UnreadSessionIds;
  onMarkMemberRead: (sessionId: string) => void;
  onSelectSession: (session: SessionInfo) => void;
  onDismiss: () => void;
  openSubagentTabIds: ReadonlySet<string>;
  onToggleSubagentTab: (session: SessionInfo) => void;
  onOpenMemberTab: (session: SessionInfo) => void;
  /** Forks the main agent into a side chat and opens its tab; answers the refusal to show, or null. */
  onNewSideChat: () => Promise<string | null>;
  onRenameMember: (sessionId: string, name: string) => Promise<void>;
  /** Deletes a family member and its descendants; answers the failure to show, or null. */
  onDeleteMember: (sessionId: string) => Promise<string | null>;
}

const STATS_POLL_MS = 3000;

/**
 * Every id's usage, read in batches the stats route accepts (#1728): a family
 * past MAX_SESSION_STATS_IDS sent in one request got a 400 and every row lost
 * its numbers. Batches go one after another; null when any of them fails, so
 * rows keep their last numbers rather than half the family dropping out.
 */
export async function fetchAgentUsage(
  ids: readonly string[],
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, SessionUsageSummary> | null> {
  const stats: Record<string, SessionUsageSummary> = {};
  for (let start = 0; start < ids.length; start += MAX_SESSION_STATS_IDS) {
    const res = await fetchImpl("/api/sessions/stats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: ids.slice(start, start + MAX_SESSION_STATS_IDS) }),
      signal,
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = await res.json() as { stats?: Record<string, SessionUsageSummary> };
    if (!data.stats) return null;
    Object.assign(stats, data.stats);
  }
  return stats;
}

/**
 * Usage of every agent in the family, as the toolbar's stats popover counts
 * it. Read on open and whenever a run starts or ends; polled while one runs,
 * on a visible page, one request at a time.
 */
function useAgentUsage(ids: readonly string[], runningKey: string): Record<string, SessionUsageSummary> {
  const [usage, setUsage] = useState<Record<string, SessionUsageSummary>>({});
  const idsKey = ids.join(",");
  useEffect(() => {
    const requested = idsKey ? idsKey.split(",") : [];
    if (requested.length === 0) return;
    const controller = new AbortController();
    let inFlight = false;
    const load = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const stats = await fetchAgentUsage(requested, controller.signal);
        if (!controller.signal.aborted && stats) setUsage(stats);
      } catch {
        /* best-effort: rows keep their last numbers */
      } finally {
        inFlight = false;
      }
    };
    void load();
    if (!runningKey) return () => controller.abort();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, STATS_POLL_MS);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [idsKey, runningKey]);
  return usage;
}

function usageTooltip(usage: SessionUsageSummary, t: Translate, locale: string): string {
  const { tokens } = usage;
  return [
    `${t("session.totalActive")}: ${formatActiveDuration(usage.totalActiveMs)}`,
    `${t("session.input")}: ${tokens.input.toLocaleString(locale)}`,
    `${t("session.output")}: ${tokens.output.toLocaleString(locale)}`,
    ...(tokens.cacheRead > 0 ? [`${t("session.cacheRead")}: ${tokens.cacheRead.toLocaleString(locale)}`] : []),
    ...(tokens.cacheWrite > 0 ? [`${t("session.cacheWrite")}: ${tokens.cacheWrite.toLocaleString(locale)}`] : []),
    `${t("session.total")}: ${tokens.total.toLocaleString(locale)}`,
    ...(usage.cost > 0 ? [`${t("session.cost")}: $${usage.cost.toFixed(4)}`] : []),
    `${t("session.toolCalls")}: ${usage.toolCalls.toLocaleString(locale)}`,
  ].join("\n");
}

function UsageLine({ usage, style }: { usage: SessionUsageSummary; style?: React.CSSProperties }) {
  const { locale, t } = useI18n();
  const cost = formatCostShort(usage.cost);
  return (
    <span
      title={usageTooltip(usage, t, locale)}
      style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, color: "var(--text-dim)", fontSize: 11, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", ...style }}
    >
      {usage.totalActiveMs > 0 && (
        <span style={{ display: "flex", alignItems: "center", gap: 3 }}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
          </svg>
          {formatActiveDuration(usage.totalActiveMs)}
        </span>
      )}
      {usage.tokens.total > 0 && (
        <span>{t("agentSwitcher.tokens", { count: formatCompactCount(usage.tokens.total) })}</span>
      )}
      {cost && <span style={{ color: "var(--text-muted)" }}>{cost}</span>}
    </span>
  );
}

function hasUsage(usage: SessionUsageSummary | undefined): usage is SessionUsageSummary {
  return Boolean(usage && (usage.tokens.total > 0 || usage.totalActiveMs > 0));
}

export function sessionTitle(session: SessionInfo): string {
  return session.name || session.firstMessage || session.id.slice(0, 12);
}

/**
 * A subagent row's first line: the session's name, which a spawn sets to the task's description
 * and a resume with a new description renames (#1735), else that first description.
 */
export function subagentTitle(session: SessionInfo): string {
  const relation = session.relation?.kind === "subagent" ? session.relation : null;
  return session.name || relation?.description || sessionTitle(session);
}

/** A row's icon: a person for the main agent, a bubble for a side chat, a robot for a subagent. */
export function AgentKindIcon({ kind, size }: { kind: "main" | "side" | "subagent"; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {kind === "main" ? (
        <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>
      ) : kind === "side" ? (
        <path d="M21 12a8 8 0 0 1-8 8H5.5a2 2 0 0 1-1.4-3.4A8 8 0 1 1 21 12z" />
      ) : (
        <><rect x="5" y="7" width="14" height="11" rx="2" /><path d="M9 11h.01M15 11h.01M9 15h6M12 7V4M10 4h4" /></>
      )}
    </svg>
  );
}

function formatRelativeTime(value: string, locale: string): string {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "";
  const elapsedSeconds = Math.round((timestamp - Date.now()) / 1000);
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (Math.abs(elapsedSeconds) < 60) return formatter.format(elapsedSeconds, "second");
  const elapsedMinutes = Math.round(elapsedSeconds / 60);
  if (Math.abs(elapsedMinutes) < 60) return formatter.format(elapsedMinutes, "minute");
  const elapsedHours = Math.round(elapsedMinutes / 60);
  if (Math.abs(elapsedHours) < 24) return formatter.format(elapsedHours, "hour");
  return formatter.format(Math.round(elapsedHours / 24), "day");
}

export function statusColor(status: SubagentSessionStatus): string {
  if (status === "running" || status === "starting") return "var(--accent)";
  if (status === "completed") return "var(--success)";
  if (status === "failed") return "var(--danger)";
  if (status === "aborted") return "var(--warning)";
  return "var(--text-dim)";
}

export function StatusIcon({ status }: { status: SubagentSessionStatus }) {
  if (status === "running" || status === "starting") {
    return (
      <svg className="animate-spin" width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" opacity="0.25" />
        <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  if (status === "failed") {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" /><path d="m9 9 6 6M15 9l-6 6" />
      </svg>
    );
  }
  if (status === "aborted" || status === "interrupted") {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" /><path d="M9 9h6v6H9z" />
      </svg>
    );
  }
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" />
    </svg>
  );
}

function AgentRenameForm({ initialName, minHeight, onSave, onClose }: {
  initialName: string;
  minHeight: number;
  onSave: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const originalName = useRef(initialName);
  const [name, setName] = useState(initialName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmedName = name.trim();
  const canSave = Boolean(trimmedName && trimmedName !== originalName.current.trim() && !saving);

  useLayoutEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(trimmedName);
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="flex flex-col justify-center gap-1 border-b border-border px-3 py-2"
      style={{ minHeight }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || isImeKey(event)) return;
        event.preventDefault();
        event.stopPropagation();
        if (!saving) onClose();
      }}
    >
      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          className="session-tree-rename"
          style={{ height: 32 }}
          aria-label={t("session.name")}
          readOnly={saving}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || isImeKey(event)) return;
            event.preventDefault();
            if (!event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) void save();
          }}
        />
        <button type="button" className="session-tree-confirm-cancel disabled:opacity-50" style={{ height: 32 }} disabled={!canSave} onClick={() => void save()}>
          {t(saving ? "i18n.saving" : "i18n.save")}
        </button>
        <button type="button" className="session-tree-confirm-cancel disabled:opacity-50" style={{ height: 32 }} disabled={saving} onClick={onClose}>
          {t("sidebar.cancel")}
        </button>
      </div>
      {error && <div role="alert" className="text-xs text-[var(--danger)] [overflow-wrap:anywhere]">{t("agentSwitcher.renameFailed", { error })}</div>}
    </div>
  );
}

function isImeKey(event: KeyboardEvent): boolean {
  return event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
}

function AgentRow({
  session,
  main,
  sideTitle,
  selected,
  running,
  unread,
  usage,
  onSelect,
  onMarkRead,
  tabShown,
  onToggleTab,
  onOpenTab,
  onNewSideChat,
  newSideChatPending,
  rename,
  onDelete,
  deleteDisabledReason,
  confirming,
  onDeleteConfirm,
  onDeleteCancel,
}: {
  session: SessionInfo;
  main?: boolean;
  sideTitle?: string;
  selected: boolean;
  running: boolean;
  unread?: "activity" | "problem";
  usage?: SessionUsageSummary;
  onSelect: () => void;
  onMarkRead?: (sessionId: string) => void;
  tabShown?: boolean;
  onToggleTab?: () => void;
  onOpenTab?: () => void;
  onNewSideChat?: () => void;
  newSideChatPending?: boolean;
  rename?: { editing: boolean; onStart: () => void; onSave: (name: string) => Promise<void>; onClose: () => void };
  onDelete?: () => void;
  deleteDisabledReason?: string;
  confirming?: boolean;
  onDeleteConfirm?: () => void;
  onDeleteCancel?: () => void;
}) {
  const { locale, t } = useI18n();
  const relation = session.relation?.kind === "subagent" ? session.relation : null;
  const side = session.relation?.kind === "side";
  const status: SubagentSessionStatus = running ? "running" : relation?.status ?? "completed";
  const unreadLabel = unread ? t(unread === "problem" ? "sidebar.unreadSubagentProblem" : "sidebar.newSessionActivity") : undefined;
  const markRead = unread === "activity" ? onMarkRead : undefined;
  const primary = main ? t("agentSwitcher.main") : side ? sideTitle ?? t("agentSwitcher.sideChat") : subagentTitle(session);
  const profile = side ? t("agentSwitcher.sideChat") : relation?.profile ?? t("agentSwitcher.subagent");
  const modelId = usage?.model?.modelId;
  const thinkingLevel = usage?.thinkingLevel && usage.thinkingLevel !== "off" ? usage.thinkingLevel : undefined;
  // Every side chat has the same name: when it last ran tells two rows apart.
  const secondary = main ? sessionTitle(session) : side ? formatRelativeTime(session.modified, locale) : profile;
  const secondaryTitle = main ? secondary : [
    profile,
    usage?.model ? `${usage.model.provider}/${usage.model.modelId}` : undefined,
    thinkingLevel,
    formatRelativeTime(session.modified, locale),
  ].filter(Boolean).join(" · ");
  const rowRef = useRef<HTMLDivElement>(null);
  const selectRef = useRef<HTMLButtonElement>(null);
  const renameRef = useRef<HTMLButtonElement>(null);
  // A usage line can make a row taller than 56px; keep the list still when an action replaces it.
  const [actionHeight, setActionHeight] = useState<number>();
  const handleEnter = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "Enter" || event.defaultPrevented) return;
    const { altKey, ctrlKey, metaKey, shiftKey, repeat } = event;
    const blocked = ctrlKey || metaKey || shiftKey || repeat || isImeKey(event);
    // Plain Enter uses the button's native click, so it cannot diverge from a mouse pick.
    if (!blocked && !altKey) return;
    event.preventDefault();
    if (!blocked) onOpenTab?.();
  };

  if (rename?.editing) {
    return <AgentRenameForm
      initialName={primary}
      minHeight={actionHeight ?? 56}
      onSave={rename.onSave}
      onClose={() => {
        rename.onClose();
        requestAnimationFrame(() => focusIfLost(document, renameRef.current));
      }}
    />;
  }

  if (confirming && onDeleteConfirm && onDeleteCancel) {
    return (
      // The sidebar's confirmation, in a row as tall as the one it replaces.
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 5,
          height: actionHeight,
          minHeight: 56,
          padding: "7px 12px",
          borderBottom: "1px solid var(--border)",
          background: "rgba(239, 68, 68, 0.06)",
          boxShadow: "inset 0 0 0 1px rgba(239, 68, 68, 0.35)",
        }}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          onDeleteCancel();
        }}
      >
        <DeleteConfirm
          label={deleteDisabledReason ?? t(relation ? "agentSwitcher.deleteSubagentSession" : "sidebar.deleteSession", { title: primary })}
          deleteLabel={t("sidebar.delete")}
          cancelLabel={t("sidebar.cancel")}
          disabledReason={deleteDisabledReason}
          onConfirm={onDeleteConfirm}
          onCancel={onDeleteCancel}
        />
      </div>
    );
  }

  return (
    <div
      ref={rowRef}
      style={{
        display: "flex",
        borderBottom: "1px solid var(--border)",
        borderLeft: selected ? "2px solid var(--accent)" : "2px solid transparent",
        background: selected ? "var(--bg-selected)" : "transparent",
      }}
    >
      <button
        ref={selectRef}
        type="button"
        role="option"
        aria-selected={selected}
        aria-keyshortcuts={onOpenTab ? "Alt+Enter" : undefined}
        onClick={onSelect}
        onKeyDown={handleEnter}
        className={`bg-transparent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent${selected ? "" : " hover:bg-bg-hover"}`}
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 56,
          display: "grid",
          gridTemplateColumns: "28px minmax(0, 1fr) auto",
          alignItems: "center",
          gap: 9,
          padding: markRead ? "7px 0 7px 12px" : "7px 12px",
          border: "none",
          color: "var(--text)",
          cursor: "pointer",
          textAlign: "left",
        }}
      >
        <span style={{ width: 28, height: 28, display: "grid", placeItems: "center", color: main ? "var(--text-muted)" : "var(--accent)" }}>
          <AgentKindIcon kind={main ? "main" : side ? "side" : "subagent"} size={17} />
        </span>
        <span style={{ minWidth: 0 }}>
          <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 12, fontWeight: selected ? 600 : 500 }} title={primary}>
            {primary}
          </span>
          <span style={{ display: "flex", alignItems: "baseline", gap: 4, marginTop: 2, minWidth: 0, whiteSpace: "nowrap", color: "var(--text-dim)", fontSize: 11 }} title={secondaryTitle}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", flexShrink: modelId && !main ? 0 : 1, maxWidth: modelId && !main ? "40%" : undefined }}>{secondary}</span>
            {!main && modelId && <>
              <span aria-hidden="true">·</span>
              <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{modelId}</span>
            </>}
            {!main && thinkingLevel && <span style={{ flexShrink: 0 }}>· {thinkingLevel}</span>}
          </span>
          {hasUsage(usage) && <UsageLine usage={usage} style={{ marginTop: 3 }} />}
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 6, color: (main || side) && !running ? "var(--text-dim)" : statusColor(status), fontSize: 11, whiteSpace: "nowrap" }}>
          {(main || side) && !running ? (
            selected ? t("agentSwitcher.current") : null
          ) : (
            <>
              <StatusIcon status={status} />
              <span>{t(`agentSwitcher.status.${status}`)}</span>
            </>
          )}
          {unreadLabel && (markRead
            ? <span className="sr-only">{unreadLabel}</span>
            : <SessionUnreadDot label={unreadLabel} problem={unread === "problem"} title={unreadLabel} />)}
        </span>
      </button>
      {markRead && (
        <button
          type="button"
          title={t("sidebar.markRead")}
          aria-label={t("agentSwitcher.markRead", { title: primary })}
          className="grid w-7 shrink-0 cursor-pointer place-items-center border-0 bg-transparent hover:bg-bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
          onClick={(event) => {
            // Keep keyboard focus in the row when the dot goes away.
            if (document.activeElement === event.currentTarget) selectRef.current?.focus({ preventScroll: true });
            markRead(session.id);
          }}
        >
          <SessionUnreadDot problem={false} />
        </button>
      )}
      {onNewSideChat && (
        <RowSideButton title={t("sideChat.new")} disabled={newSideChatPending} onClick={onNewSideChat}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a8 8 0 0 1-8 8H5.5a2 2 0 0 1-1.4-3.4A8 8 0 1 1 21 12z" /><path d="M13 8.5v7M9.5 12h7" />
          </svg>
        </RowSideButton>
      )}
      {onToggleTab && (
        // Greyed, not gone: the row open in the main chat has no tab (one session, one chat),
        // and the rows keep their layout.
        <RowSideButton
          title={selected ? t("agentSwitcher.openInMainChat") : t(tabShown ? (side ? "sideChat.closeTab" : "subagent.closeTab") : side ? "sideChat.openTab" : "subagent.openTab")}
          pressed={tabShown}
          disabled={selected}
          onClick={onToggleTab}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" />
            {tabShown && <path d="M15 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4z" fill="currentColor" />}
          </svg>
        </RowSideButton>
      )}
      {!main && <CopyIdButton sessionId={session.id} label={t("agentSwitcher.copySessionId", { title: primary })} />}
      {rename && (
        <RowSideButton
          ref={renameRef}
          title={t("agentSwitcher.renameMember", { title: primary })}
          onClick={() => {
            setActionHeight(rowRef.current?.offsetHeight);
            rename.onStart();
          }}
        >
          <PencilIcon size={14} />
        </RowSideButton>
      )}
      {onDelete && (
        <RowSideButton
          title={deleteDisabledReason ?? t("sidebar.delete")}
          disabled={Boolean(deleteDisabledReason)}
          danger
          onClick={() => {
            setActionHeight(rowRef.current?.offsetHeight);
            onDelete();
          }}
        >
          <TrashIcon size={14} />
        </RowSideButton>
      )}
    </div>
  );
}

/**
 * A member's session id, copied as the composer footer's title does: the id is what
 * `/…` commands and session files take, so the row's own title is only its label.
 */
function CopyIdButton({ sessionId, label }: { sessionId: string; label: string }) {
  const { t } = useI18n();
  const { copiedValue, copy } = useCopiedValue();
  const copied = copiedValue !== null;
  return (
    <RowSideButton
      title={copied ? t("session.copied") : label}
      ariaLabel={label}
      copied={copied}
      onClick={() => copy(sessionId)}
    >
      {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
    </RowSideButton>
  );
}

function RowSideButton({ ref, title, ariaLabel, pressed, copied, danger, disabled, onClick, children }: {
  ref?: Ref<HTMLButtonElement>;
  title: string;
  /** A name that stays put while `title` reports a copy. */
  ariaLabel?: string;
  pressed?: boolean;
  /** The last click copied: the icon stays accent-tinted until the title says “Copied”. */
  copied?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const state = disabled
    ? "cursor-not-allowed text-text-dim opacity-40"
    : danger
      ? "cursor-pointer text-text-muted hover:bg-[rgba(239,68,68,0.08)] hover:text-danger focus-visible:bg-[rgba(239,68,68,0.08)] focus-visible:text-danger"
      : pressed || copied
        ? "cursor-pointer text-accent hover:bg-bg-hover"
        : "cursor-pointer text-text-muted hover:bg-bg-hover hover:text-text";
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      title={title}
      aria-label={ariaLabel ?? title}
      aria-pressed={pressed}
      disabled={disabled}
      className={`bg-transparent ${state}`}
      style={{ width: 36, display: "grid", placeItems: "center", border: "none", borderLeft: "1px solid var(--border)", flexShrink: 0 }}
    >
      {children}
    </button>
  );
}

const AGENT_OPTION = 'button[role="option"]';

function focusAgentRowOnArrow(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(AGENT_OPTION)];
  const focusedIndex = rows.findIndex((row) => row === event.target);
  // The search can hand focus to the list; the row's auxiliary buttons keep their own keys.
  const fromSearch = event.target instanceof HTMLInputElement && event.target.type === "search";
  if (focusedIndex < 0 && !fromSearch) return;
  const down = event.key === "ArrowDown";
  const next = focusedIndex < 0 ? (down ? 0 : rows.length - 1)
    : down ? Math.min(focusedIndex + 1, rows.length - 1) : Math.max(focusedIndex - 1, 0);
  event.preventDefault();
  rows[next]?.focus();
}

export function AgentSessionPanel({ rootSession, subagents, selectedSessionId, runningSessionIds, unreadSessions, onMarkMemberRead, onSelectSession, onDismiss, openSubagentTabIds, onToggleSubagentTab, onOpenMemberTab, onNewSideChat, onRenameMember, onDeleteMember }: Props) {
  const { t } = useI18n();
  const panelRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const row = panel?.querySelector<HTMLButtonElement>(`${AGENT_OPTION}[aria-selected="true"]`)
      ?? panel?.querySelector<HTMLButtonElement>(AGENT_OPTION);
    row?.focus();
  }, []);
  const [query, setQuery] = useState("");
  const [newSideChatPending, setNewSideChatPending] = useState(false);
  const [newSideChatError, setNewSideChatError] = useState<string | null>(null);
  const [memberAction, setMemberAction] = useState<{ kind: "rename" | "delete"; id: string } | null>(null);
  const closeMemberAction = () => setMemberAction((current) => current === memberAction ? null : current);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const busySubtrees = useMemo(() => busySubagentSubtrees(subagents, runningSessionIds), [subagents, runningSessionIds]);
  // A confirmation from before a resume must not become valid again when the run settles.
  if (memberAction?.kind === "delete") {
    const target = subagents.find((session) => session.id === memberAction.id);
    if (!target || target.transient || !canDeleteFamilyMember(target, busySubtrees)) setMemberAction(null);
  }
  const handleNewSideChat = async () => {
    setNewSideChatPending(true);
    setNewSideChatError(null);
    try {
      setNewSideChatError(await onNewSideChat());
    } catch (error) {
      setNewSideChatError(errorMessage(error));
    } finally {
      setNewSideChatPending(false);
    }
  };
  // As the sidebar's: the confirmation goes at once, a failure shows above the rows.
  const handleDeleteMember = async (sessionId: string) => {
    setMemberAction(null);
    setDeleteError(null);
    let error: string | null;
    try {
      error = await onDeleteMember(sessionId);
    } catch (caught) {
      error = errorMessage(caught);
    }
    if (error) setDeleteError(t("sidebar.deleteFailed", { error }));
  };
  const sortedSubagents = useMemo(() => [...subagents].sort((a, b) => {
    const aRunning = runningSessionIds.has(a.id);
    const bRunning = runningSessionIds.has(b.id);
    if (aRunning !== bRunning) return aRunning ? -1 : 1;
    return b.modified.localeCompare(a.modified);
  }), [runningSessionIds, subagents]);
  const normalizedQuery = query.trim().toLowerCase();
  const visibleSubagents = normalizedQuery
    ? sortedSubagents.filter((session) => {
        const relation = session.relation?.kind === "subagent" ? session.relation : null;
        const sideLabel = session.relation?.kind === "side" ? t("agentSwitcher.sideChat") : null;
        return [relation?.description, relation?.profile, sideLabel, session.name, session.firstMessage]
          .some((value) => value?.toLowerCase().includes(normalizedQuery));
      })
    : sortedSubagents;
  const runningCount = countRunningSubagents(subagents, runningSessionIds);
  const familyIds = useMemo(() => [rootSession.id, ...subagents.map((session) => session.id)], [rootSession.id, subagents]);
  const runningKey = familyIds.filter((id) => runningSessionIds.has(id)).join(",");
  const usage = useAgentUsage(familyIds, runningKey);
  const familyUsage = useMemo(() => {
    const listed = familyIds.map((id) => usage[id]).filter(hasUsage);
    if (listed.length === 0) return null;
    const total: SessionUsageSummary = {
      tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      cost: 0,
      toolCalls: 0,
      totalActiveMs: 0,
    };
    for (const item of listed) {
      total.tokens.input += item.tokens.input;
      total.tokens.output += item.tokens.output;
      total.tokens.cacheRead += item.tokens.cacheRead;
      total.tokens.cacheWrite += item.tokens.cacheWrite;
      total.tokens.total += item.tokens.total;
      total.cost += item.cost;
      total.toolCalls += item.toolCalls;
      total.totalActiveMs += item.totalActiveMs;
    }
    return total;
  }, [familyIds, usage]);

  return (
    <div
      ref={panelRef}
      role="listbox"
      aria-label={t("agentSwitcher.title")}
      onKeyDown={(event) => {
        if (event.defaultPrevented || isImeKey(event)) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onDismiss();
          return;
        }
        focusAgentRowOnArrow(event);
      }}
      style={{
        background: "var(--bg-panel)",
        // No left border: the panel starts at the chat column's left edge, where the sidebar's
        // own right border already runs, as the full-width top panels have only a bottom line.
        borderRight: "1px solid var(--border)",
        borderBottom: "1px solid var(--border)",
        borderRadius: "0 0 6px 0",
        boxShadow: "0 10px 28px rgba(0,0,0,0.10)",
        overflow: "hidden",
      }}
    >
      <div>
        <div style={{ minHeight: 44, display: "flex", alignItems: "center", gap: 8, padding: "7px 12px", borderBottom: "1px solid var(--border)" }}>
          <strong style={{ fontSize: 12, fontWeight: 600 }}>{t("agentSwitcher.title")}</strong>
          {subagents.length > 0 && (
            <span style={{ color: "var(--text-dim)", fontSize: 11 }}>
              {subagents.length === 1
                ? t("agentSwitcher.countOne", { count: subagents.length })
                : t("agentSwitcher.count", { count: subagents.length })}
            </span>
          )}
          <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            {familyUsage && (
              <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, overflow: "hidden" }}>
                <span style={{ color: "var(--text-dim)", fontSize: 11, whiteSpace: "nowrap" }} title={t("agentSwitcher.totalUsageHint")}>{t("agentSwitcher.totalUsage")}</span>
                <UsageLine usage={familyUsage} />
              </span>
            )}
            {runningCount > 0 && (
              <span style={{ color: "var(--accent)", fontSize: 11, whiteSpace: "nowrap" }}>
                {t("agentSwitcher.runningCount", { count: runningCount })}
              </span>
            )}
          </span>
        </div>
        {subagents.length > 8 && (
          <div style={{ padding: 8, borderBottom: "1px solid var(--border)" }}>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("agentSwitcher.search")}
              aria-label={t("agentSwitcher.search")}
              style={{
                width: "100%", height: 32, padding: "0 10px",
                border: "1px solid var(--border)", borderRadius: 6,
                background: "var(--bg)", color: "var(--text)", fontSize: 12, outline: "none",
              }}
            />
          </div>
        )}
        <div style={{ maxHeight: "min(58dvh, 480px)", overflowY: "auto" }}>
          <AgentRow
            session={rootSession}
            main
            selected={rootSession.id === selectedSessionId}
            running={runningSessionIds.has(rootSession.id)}
            usage={usage[rootSession.id]}
            onSelect={() => onSelectSession(rootSession)}
            onNewSideChat={handleNewSideChat}
            newSideChatPending={newSideChatPending}
          />
          {(newSideChatError || deleteError) && (
            <div role="alert" style={{ padding: "6px 12px", borderBottom: "1px solid var(--border)", color: "var(--danger)", fontSize: 12, overflowWrap: "anywhere" }}>
              {newSideChatError ?? deleteError}
            </div>
          )}
          {visibleSubagents.map((session) => (
            <AgentRow
              key={session.id}
              session={session}
              sideTitle={session.relation?.kind === "side" ? sideChatTitle(session, t("agentSwitcher.sideChat"), subagents) : undefined}
              selected={session.id === selectedSessionId}
              running={runningSessionIds.has(session.id)}
              unread={unreadSessions.problemIds.has(session.id) ? "problem" : unreadSessions.ids.has(session.id) ? "activity" : undefined}
              usage={usage[session.id]}
              onSelect={() => onSelectSession(session)}
              onMarkRead={onMarkMemberRead}
              tabShown={openSubagentTabIds.has(session.id)}
              onToggleTab={() => onToggleSubagentTab(session)}
              onOpenTab={session.id === selectedSessionId ? undefined : () => onOpenMemberTab(session)}
              rename={session.transient ? undefined : {
                editing: memberAction?.kind === "rename" && memberAction.id === session.id,
                onStart: () => setMemberAction({ kind: "rename", id: session.id }),
                onSave: (name) => onRenameMember(session.id, name),
                onClose: closeMemberAction,
              }}
              onDelete={session.transient ? undefined : () => setMemberAction({ kind: "delete", id: session.id })}
              deleteDisabledReason={canDeleteFamilyMember(session, busySubtrees) ? undefined : t("agentSwitcher.deleteSubagentBusy")}
              confirming={memberAction?.kind === "delete" && memberAction.id === session.id}
              onDeleteConfirm={() => { void handleDeleteMember(session.id); }}
              onDeleteCancel={closeMemberAction}
            />
          ))}
          {subagents.length > 0 && visibleSubagents.length === 0 && (
            <div style={{ padding: "22px 12px", color: "var(--text-dim)", fontSize: 12, textAlign: "center" }}>
              {t("agentSwitcher.noMatches")}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

"use client";

import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import type { BranchPreview, SessionEntry, SessionEntryLabel, SessionTreeNode } from "@/lib/types";
import type { MessageKey } from "@/lib/i18n/types";
import { useI18n } from "@/hooks/useI18n";

interface Props {
  tree: SessionTreeNode[];
  activeLeafId: string | null;
  onLeafChange: (leafId: string | null) => void;
  /** When true, renders as a compact inline button for embedding in a top bar */
  inline?: boolean;
  /** When inline, use this ref's bounding rect to size/position the dropdown */
  containerRef?: React.RefObject<HTMLElement | null>;
  /** Controlled open state for inline mode */
  open?: boolean;
  /** Called when the button is clicked in inline mode */
  onToggle?: () => void;
  /** Whether a session is currently active (used to show appropriate empty reason) */
  hasSession?: boolean;
  /** When inline, render icon-only (no text label) to save horizontal space */
  compact?: boolean;
  /** Keep the inline dropdown mounted while another control supplies its trigger */
  hideInlineButton?: boolean;
  /** The session is running: the tree stays readable but branches cannot be switched */
  locked?: boolean;
  /** The session whose folded entries the +N rows fetch their labels from. */
  sessionId?: string | null;
}

// Find the visible entry IDs on the path from root to activeLeafId.
// Iterative DFS: a linear session degrades into a chain whose depth equals the
// entry count, so a recursive search overflows the call stack. Walk with an
// explicit stack instead (paths accumulate depth, not the call stack).
export function buildActivePath(nodes: SessionTreeNode[], targetId: string | null): Set<string> {
  if (!targetId) return new Set();
  const target = targetId;
  const stack: { node: SessionTreeNode; path: string[] }[] = nodes.map((n) => ({ node: n, path: [n.entry.id] }));
  while (stack.length > 0) {
    const { node, path } = stack.pop()!;
    if (node.entry.id === target || node.compressedEntryIds?.includes(target)) {
      return new Set(path);
    }
    for (const child of node.children) {
      stack.push({ node: child, path: [...path, child.entry.id] });
    }
  }
  return new Set();
}

// Transcript system messages hold the prompt, not a turn, so they never label a branch.
function isMessageEntry(entry: SessionEntry): boolean {
  return entry.type === "message" && "message" in entry && entry.message.role !== "system";
}

// Compress a visible linear chain into the first branching/leaf node.
// Server-side compressed IDs also count as skipped nodes.
// branchPreview is the bounded preview of the first message on the source
// chain. labelEntry keeps unprojected/test shapes working as a fallback.
export function compressChain(node: SessionTreeNode): {
  node: SessionTreeNode;
  skipped: number;
  branchPreview?: BranchPreview;
  labelEntry: SessionEntry;
} {
  let current = node;
  let branchPreview = current.branchPreview;
  let labelEntry: SessionEntry | null = isMessageEntry(current.entry) ? current.entry : null;
  let skipped = current.compressedEntryIds?.length ?? 0;
  while (current.children.length === 1) {
    current = current.children[0];
    branchPreview ??= current.branchPreview;
    if (!labelEntry && isMessageEntry(current.entry)) labelEntry = current.entry;
    skipped += 1 + (current.compressedEntryIds?.length ?? 0);
  }
  return { node: current, skipped, branchPreview, labelEntry: labelEntry ?? current.entry };
}

/**
 * The ids a row stands for, oldest first, ending with the row's own node: the
 * entries the server folded into it (`compressedEntryIds`, which arrive as ids
 * only) and the single-child steps the client compresses (`compressChain`).
 * Expanding `+N` fetches a bounded label for each id.
 */
export function compressedRowIds(node: SessionTreeNode): string[] {
  const ids: string[] = [];
  let current: SessionTreeNode | null = node;
  while (current) {
    ids.push(...(current.compressedEntryIds ?? []), current.entry.id);
    current = current.children.length === 1 ? current.children[0] : null;
  }
  return ids;
}

// Top-level rows of the panel: with multiple roots (a branch was started from
// the very first message) the roots themselves are the branches; otherwise the
// children of the first branching node.
export function selectTopLevelBranches(tree: SessionTreeNode[]): SessionTreeNode[] {
  if (tree.length > 1) return tree;
  if (tree.length === 0) return [];
  const first = compressChain(tree[0]).node;
  // A linear session has no fork, but the panel still lists its one branch:
  // the row folds the whole run, so its messages can be browsed (+N, filters).
  return first.children.length > 1 ? first.children : [tree[0]];
}

function getLabel(entry: SessionEntry): string {
  if (entry.type === "message" && isMessageEntry(entry)) {
    const msg = entry.message as { role: string; content: unknown };
    const content = msg.content;
    let text = "";
    if (typeof content === "string") {
      text = content;
    } else if (Array.isArray(content)) {
      text = content
        .filter((b): b is { type: "text"; text: string } => b.type === "text")
        .map((b) => b.text)
        .join(" ");
    }
    // Cut by code points: a cut through an emoji would show half of it.
    const points = Array.from(text);
    if (points.length > 40) text = points.slice(0, 40).join("") + "…";
    if (text) return text;
    if (msg.role === "assistant") return "[assistant]";
  }
  return entry.type;
}

// Does the tree have any branching at all? Iterative: a linear chain has no
// branching but recursing over it would overflow the stack, so walk with a stack.
export function hasSessionBranches(nodes: SessionTreeNode[]): boolean {
  // Sessions branched from the very first message have multiple root nodes.
  if (nodes.length > 1) return true;
  const stack: SessionTreeNode[] = [...nodes];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node.children.length > 1) return true;
    for (const child of node.children) stack.push(child);
  }
  return false;
}

/** Folded rows a single click reveals; a longer chain pages in older entries. */
export const EXPAND_PAGE_SIZE = 100;
/** The entries route answers this many labels per request. */
const ENTRY_LABEL_CHUNK = 500;

/**
 * The folded rows to draw for `pages` loaded pages: the entries closest to the
 * branch row first (the newest of the folded run), with the rest behind the
 * "older" row. A 3,000-entry fold does not become 3,000 rows at once.
 */
export function visibleFoldedIds(ids: readonly string[], pages: number, pageSize = EXPAND_PAGE_SIZE): { shown: string[]; hidden: number } {
  const limit = Math.max(1, pages) * pageSize;
  const shown = ids.slice(Math.max(0, ids.length - limit));
  return { shown, hidden: ids.length - shown.length };
}

/** The three kinds of folded entry the reader can show or hide. */
export type BranchFilterKind = "user" | "tool" | "assistant";

export const BRANCH_FILTER_KINDS: readonly BranchFilterKind[] = ["user", "tool", "assistant"];

const BRANCH_FILTER_LABEL_KEY: Record<BranchFilterKind, MessageKey> = {
  user: "i18n.branchFilterUser",
  tool: "i18n.branchFilterTool",
  assistant: "i18n.branchFilterAssistant",
};

/**
 * Whether a folded row passes the chips: a user message, a tool call (a tool
 * result, or an assistant message that calls a tool) or an agent message. A
 * row whose label has not arrived yet is shown, so a slow read never looks
 * like a filtered-out entry.
 */
export function matchesBranchFilter(
  label: SessionEntryLabel | undefined,
  filters: ReadonlySet<BranchFilterKind>,
): boolean {
  if (!label) return true;
  if (filters.has("user") && label.role === "user") return true;
  if (filters.has("assistant") && label.role === "assistant") return true;
  if (filters.has("tool") && (label.tool === true || label.role === "toolResult")) return true;
  return false;
}

/** What a folded chain needs from the panel: which rows are open, and their labels. */
interface ExpandState {
  expanded: ReadonlySet<string>;
  /** Per row: how many pages of matching folded entries are revealed. */
  pages: ReadonlyMap<string, number>;
  labels: ReadonlyMap<string, SessionEntryLabel>;
  loading: ReadonlySet<string>;
  failed: ReadonlySet<string>;
  filters: ReadonlySet<BranchFilterKind>;
  toggle: (nodeId: string, ids: string[]) => void;
  older: (nodeId: string) => void;
}

interface TreeNodeProps {
  node: SessionTreeNode;
  activePathIds: Set<string>;
  activeLeafId: string | null;
  depth: number;
  isLast: boolean;
  parentLines: boolean[]; // whether ancestor at each depth has more siblings after
  /** Absent while switching is locked */
  onSelect?: (id: string) => void;
  expand: ExpandState;
}

function BranchDot({ active, onPath }: { active: boolean; onPath: boolean }) {
  return (
    <div style={{
      width: 7,
      height: 7,
      borderRadius: "50%",
      flexShrink: 0,
      background: active ? "var(--accent)" : onPath ? "var(--text-muted)" : "var(--border)",
      border: active ? "none" : "1px solid var(--text-dim)",
      marginRight: 6,
      transition: "background 0.12s",
    }} />
  );
}

function RoleBadge({ role }: { role: string | null }) {
  if (!role) return null;
  return (
    <span style={{
      fontSize: 9,
      fontFamily: "var(--font-mono)",
      color: role === "user" ? "var(--accent)" : "var(--text-dim)",
      background: role === "user" ? "rgba(37,99,235,0.08)" : "var(--bg-hover)",
      border: `1px solid ${role === "user" ? "rgba(37,99,235,0.2)" : "var(--border)"}`,
      borderRadius: 3,
      padding: "0 4px",
      marginRight: 5,
      flexShrink: 0,
      lineHeight: "16px",
    }}>
      {role === "user" ? "U" : role === "toolResult" ? "T" : role === "assistant" ? "A" : "·"}
    </span>
  );
}

/** One entry of a folded chain, revealed under the branch row that folds it. */
function BranchEntryRow({
  id,
  label,
  indent,
  active,
  loading,
  failed,
  onSelect,
}: {
  id: string;
  label?: SessionEntryLabel;
  indent: number;
  active: boolean;
  loading: boolean;
  failed: boolean;
  onSelect?: (id: string) => void;
}) {
  const { t } = useI18n();
  const text = label?.text
    ?? (failed ? t("i18n.branchMessagesFailed") : loading || !label ? t("i18n.loading") : label.type);
  return (
    <div
      data-branch-entry={id}
      onClick={onSelect ? () => onSelect(id) : undefined}
      title={label?.text}
      style={{
        display: "flex",
        alignItems: "center",
        height: 22,
        paddingLeft: indent,
        cursor: onSelect ? "pointer" : "default",
      }}
    >
      <BranchDot active={active} onPath={false} />
      <RoleBadge role={label?.role ?? null} />
      <span style={{
        fontSize: 11,
        color: active ? "var(--text)" : "var(--text-dim)",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        flex: 1,
        minWidth: 0,
      }}>
        {text}
      </span>
    </div>
  );
}

function TreeNodeView({ node, activePathIds, activeLeafId, depth, isLast, parentLines, onSelect, expand }: TreeNodeProps) {
  const { t } = useI18n();
  const { node: rep, skipped, branchPreview, labelEntry } = compressChain(node);
  const isActive = activePathIds.has(rep.entry.id);
  const isOnPath = activePathIds.has(node.entry.id) || activePathIds.has(rep.entry.id);
  const rowIds = compressedRowIds(node);
  const foldedIds = rowIds.slice(0, -1);
  const expanded = expand.expanded.has(node.entry.id);
  // The chips filter the revealed rows; paging counts what passed them.
  const shownIds = foldedIds.filter((id) => matchesBranchFilter(expand.labels.get(id), expand.filters));
  const folded = visibleFoldedIds(shownIds, expand.pages.get(node.entry.id) ?? 1);
  // Expanded rows are the folded entries; the row itself keeps its own node,
  // labelled by its own message once the labels arrive.
  const ownLabel = expand.labels.get(rep.entry.id);
  const label = branchPreview?.text ?? getLabel(labelEntry);
  const role = branchPreview
    ? branchPreview.role ?? null
    : isMessageEntry(labelEntry)
      ? (labelEntry as { message: { role: string } }).message.role
      : null;

  return (
    <div>
      {expanded && folded.hidden > 0 && (
        <button
          type="button"
          data-branch-older={folded.hidden}
          onClick={(event) => {
            event.stopPropagation();
            expand.older(node.entry.id);
          }}
          title={t("i18n.loadOlderBranchMessages", { count: folded.hidden })}
          style={{
            display: "flex",
            alignItems: "center",
            width: "100%",
            height: 22,
            paddingLeft: (parentLines.length + 1) * 16 + 13,
            background: "none",
            border: "none",
            color: "var(--text-dim)",
            fontFamily: "inherit",
            fontSize: 10,
            fontStyle: "italic",
            textAlign: "left",
            cursor: "pointer",
          }}
          onMouseEnter={(event) => { event.currentTarget.style.color = "var(--text)"; }}
          onMouseLeave={(event) => { event.currentTarget.style.color = "var(--text-dim)"; }}
        >
          {t("i18n.loadOlderBranchMessages", { count: folded.hidden })}
        </button>
      )}
      {expanded && folded.shown.map((id, index) => (
        <BranchEntryRow
          key={`${id}-${index}`}
          id={id}
          label={expand.labels.get(id)}
          indent={(parentLines.length + 1) * 16}
          active={id === activeLeafId}
          loading={expand.loading.has(id)}
          failed={expand.failed.has(id)}
          onSelect={onSelect}
        />
      ))}

      {/* This node row */}
      <div
        data-branch-node={rep.entry.id}
        style={{
          display: "flex",
          alignItems: "center",
          height: 24,
          cursor: onSelect ? "pointer" : "default",
        }}
        onClick={onSelect ? () => onSelect(rep.entry.id) : undefined}
      >
        {/* Indent guide lines */}
        {parentLines.map((hasLine, i) => (
          <div key={i} style={{ width: 16, flexShrink: 0, position: "relative", height: "100%", alignSelf: "stretch" }}>
            {hasLine && (
              <div style={{
                position: "absolute",
                left: 7,
                top: 0,
                bottom: 0,
                width: 1,
                background: "var(--border)",
              }} />
            )}
          </div>
        ))}

        {/* Branch connector */}
        <div style={{ width: 16, flexShrink: 0, position: "relative", height: "100%", alignSelf: "stretch" }}>
          {/* vertical line up (to parent) */}
          <div style={{
            position: "absolute",
            left: 7,
            top: 0,
            bottom: isLast ? "50%" : 0,
            width: 1,
            background: "var(--border)",
          }} />
          {/* horizontal line to node */}
          <div style={{
            position: "absolute",
            left: 7,
            top: "50%",
            width: 9,
            height: 1,
            background: "var(--border)",
          }} />
        </div>

        <BranchDot active={isActive} onPath={isOnPath} />
        <RoleBadge role={expanded && ownLabel?.role ? ownLabel.role : role} />

        {/* Folded entries: click to expand them, one row each */}
        {skipped > 0 && (
          <button
            type="button"
            data-branch-expand={skipped}
            aria-expanded={expanded}
            title={expanded ? t("i18n.collapseBranchMessages") : t("i18n.expandBranchMessages", { count: skipped })}
            aria-label={expanded ? t("i18n.collapseBranchMessages") : t("i18n.expandBranchMessages", { count: skipped })}
            onClick={(event) => {
              event.stopPropagation();
              expand.toggle(node.entry.id, rowIds);
            }}
            style={{
              fontSize: 10,
              fontFamily: "inherit",
              color: "var(--text-dim)",
              background: "none",
              border: "none",
              borderRadius: 3,
              padding: "0 3px",
              marginRight: 5,
              flexShrink: 0,
              cursor: "pointer",
              lineHeight: "14px",
            }}
            onMouseEnter={(event) => {
              event.currentTarget.style.background = "var(--bg-hover)";
              event.currentTarget.style.color = "var(--text)";
            }}
            onMouseLeave={(event) => {
              event.currentTarget.style.background = "none";
              event.currentTarget.style.color = "var(--text-dim)";
            }}
          >
            +{skipped}
          </button>
        )}

        {/* Label */}
        <span style={{
          fontSize: 11,
          color: isActive ? "var(--text)" : isOnPath ? "var(--text-muted)" : "var(--text-dim)",
          fontWeight: isActive ? 500 : 400,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          flex: 1,
          minWidth: 0,
        }}>
          {expanded && ownLabel?.text ? ownLabel.text : label}
        </span>
      </div>

      {/* Children */}
      {rep.children.map((child, idx) => (
        <TreeNodeView
          key={child.entry.id}
          node={child}
          activePathIds={activePathIds}
          activeLeafId={activeLeafId}
          depth={depth + 1}
          isLast={idx === rep.children.length - 1}
          parentLines={[...parentLines, !isLast]}
          onSelect={onSelect}
          expand={expand}
        />
      ))}
    </div>
  );
}

export function BranchNavigator({ tree, activeLeafId, onLeafChange, inline, containerRef, open: openProp, onToggle, hasSession, compact, hideInlineButton, locked = false, sessionId }: Props) {
  const { t } = useI18n();
  const [openInternal, setOpenInternal] = useState(false);
  const open = openProp !== undefined ? openProp : openInternal;
  const btnRef = useRef<HTMLButtonElement>(null);
  const [dropdownPos, setDropdownPos] = useState<{ top: number; left: number; width: number } | null>(null);

  useEffect(() => {
    if (!open || !inline) return;
    const anchor = containerRef?.current ?? btnRef.current;
    if (!anchor) return;
    const update = () => {
      const rect = anchor.getBoundingClientRect();
      setDropdownPos({ top: rect.bottom, left: rect.left, width: rect.width });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(anchor);
    return () => ro.disconnect();
  }, [open, inline, containerRef]);

  const activePathIds = useMemo(
    () => buildActivePath(tree, activeLeafId),
    [tree, activeLeafId]
  );

  // Folded rows (+N): the summary tree carries only their ids, so a label per
  // entry is fetched the first time the row opens, and kept for the panel.
  const [expandedNodeIds, setExpandedNodeIds] = useState<ReadonlySet<string>>(new Set());
  const [expandedPages, setExpandedPages] = useState<ReadonlyMap<string, number>>(new Map());
  const [entryLabels, setEntryLabels] = useState<ReadonlyMap<string, SessionEntryLabel>>(new Map());
  const [loadingEntryIds, setLoadingEntryIds] = useState<ReadonlySet<string>>(new Set());
  const [failedEntryIds, setFailedEntryIds] = useState<ReadonlySet<string>>(new Set());
  const [filters, setFilters] = useState<ReadonlySet<BranchFilterKind>>(() => new Set(BRANCH_FILTER_KINDS));

  useEffect(() => {
    setExpandedNodeIds(new Set());
    setExpandedPages(new Map());
    setEntryLabels(new Map());
    setLoadingEntryIds(new Set());
    setFailedEntryIds(new Set());
  }, [sessionId]);

  // Labels for a whole folded chain, in requests the route accepts (it answers
  // up to 500 ids each); the chips then filter and page without another read.
  const loadEntryLabels = useCallback(async (ids: string[]) => {
    if (!sessionId || ids.length === 0) return;
    setLoadingEntryIds((current) => new Set([...current, ...ids]));
    setFailedEntryIds((current) => {
      const next = new Set(current);
      for (const id of ids) next.delete(id);
      return next;
    });
    for (let start = 0; start < ids.length; start += ENTRY_LABEL_CHUNK) {
      const chunk = ids.slice(start, start + ENTRY_LABEL_CHUNK);
      try {
        const response = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/entries?ids=${chunk.map(encodeURIComponent).join(",")}`);
        const body = (await response.json().catch(() => ({}))) as { entries?: SessionEntryLabel[]; error?: string };
        if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
        setEntryLabels((current) => {
          const next = new Map(current);
          for (const label of body.entries ?? []) next.set(label.id, label);
          return next;
        });
      } catch {
        setFailedEntryIds((current) => new Set([...current, ...chunk]));
      } finally {
        setLoadingEntryIds((current) => {
          const next = new Set(current);
          for (const id of chunk) next.delete(id);
          return next;
        });
      }
    }
  }, [sessionId]);

  const labelMissing = useCallback((ids: string[]) => ids.filter(
    (id) => !entryLabels.has(id) && !failedEntryIds.has(id) && !loadingEntryIds.has(id),
  ), [entryLabels, failedEntryIds, loadingEntryIds]);

  const toggleExpanded = useCallback((nodeId: string, ids: string[]) => {
    const wasOpen = expandedNodeIds.has(nodeId);
    setExpandedNodeIds((current) => {
      const next = new Set(current);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
    if (wasOpen) {
      setExpandedPages((current) => {
        if (!current.has(nodeId)) return current;
        const next = new Map(current);
        next.delete(nodeId);
        return next;
      });
      return;
    }
    setExpandedPages((current) => new Map(current).set(nodeId, 1));
    // Every folded id, not just the first page: the chips and paging then work
    // without another read.
    const missing = labelMissing(ids);
    if (missing.length > 0) void loadEntryLabels(missing);
  }, [expandedNodeIds, labelMissing, loadEntryLabels]);

  /** The next page of the revealed rows; every label is already cached. */
  const showOlder = useCallback((nodeId: string) => {
    const page = (expandedPages.get(nodeId) ?? 1) + 1;
    setExpandedPages((current) => new Map(current).set(nodeId, page));
  }, [expandedPages]);

  const toggleFilter = useCallback((kind: BranchFilterKind) => {
    setFilters((current) => {
      const next = new Set(current);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  }, []);

  const expand = useMemo<ExpandState>(() => ({
    expanded: expandedNodeIds,
    pages: expandedPages,
    labels: entryLabels,
    loading: loadingEntryIds,
    failed: failedEntryIds,
    filters,
    toggle: toggleExpanded,
    older: showOlder,
  }), [entryLabels, expandedNodeIds, expandedPages, failedEntryIds, filters, loadingEntryIds, toggleExpanded, showOlder]);

  const handleSelect = useCallback((id: string) => {
    onLeafChange(id);
  }, [onLeafChange]);
  const selectBranch = locked ? undefined : handleSelect;

  const lockedNotice = locked && (
    <div style={{ padding: "2px 0 4px", fontSize: 11, color: "var(--text-dim)", fontStyle: "italic" }}>
      {t("i18n.branchesLockedWhileRunning")}
    </div>
  );

  const topLevel = selectTopLevelBranches(tree);
  const noBranchReason = !hasSession
    ? t("i18n.noActiveSession")
    : topLevel.length === 0
      ? t("i18n.noBranches")
      : null;
  const hasContent = noBranchReason === null;

  // Which kinds of folded entry the revealed rows show (all of them at first).
  const filterRow = hasContent ? (
    <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 4, padding: "2px 0 4px" }}>
      <span style={{ fontSize: 10, color: "var(--text-dim)", marginRight: 2 }}>{t("i18n.branchFilter")}</span>
      {BRANCH_FILTER_KINDS.map((kind) => {
        const on = filters.has(kind);
        return (
          <button
            key={kind}
            type="button"
            data-branch-filter={kind}
            aria-pressed={on}
            title={t(BRANCH_FILTER_LABEL_KEY[kind])}
            onClick={(event) => {
              event.stopPropagation();
              toggleFilter(kind);
            }}
            style={{
              fontFamily: "inherit",
              fontSize: 10,
              lineHeight: "16px",
              padding: "0 6px",
              borderRadius: 8,
              border: `1px solid ${on ? "var(--accent)" : "var(--border)"}`,
              background: on ? "color-mix(in srgb, var(--accent) 14%, transparent)" : "transparent",
              color: on ? "var(--text)" : "var(--text-dim)",
              cursor: "pointer",
            }}
          >
            {t(BRANCH_FILTER_LABEL_KEY[kind])}
          </button>
        );
      })}
    </div>
  ) : null;

  const branchIcon = (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ color: hasContent ? "var(--accent)" : "var(--text-dim)", flexShrink: 0 }}>
      <line x1="6" y1="3" x2="6" y2="15" />
      <circle cx="18" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M18 9a9 9 0 0 1-9 9" />
    </svg>
  );

  const chevron = (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="var(--text-dim)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: 2, transform: open ? "rotate(180deg)" : "none", transition: "transform 0.15s" }}>
      <polyline points="2 3.5 5 6.5 8 3.5" />
    </svg>
  );


  if (inline) {
    return (
      <div style={{ height: "100%", display: "flex", alignItems: "stretch" }}>
        <button
          ref={btnRef}
          onClick={() => onToggle ? onToggle() : setOpenInternal((v) => !v)}
          style={{
            display: hideInlineButton ? "none" : "flex",
            alignItems: "center",
            gap: 6,
            height: "100%",
            padding: "0 12px",
            background: open ? "var(--bg-selected)" : "none",
            border: "none",
            borderTop: open ? "2px solid var(--accent)" : "2px solid transparent",
            borderRight: "1px solid var(--border)",
            cursor: "pointer",
            color: open ? "var(--text)" : "var(--text-muted)",
            fontSize: 11,
            whiteSpace: "nowrap",
          }}
          onMouseEnter={(e) => { e.currentTarget.style.color = "var(--text)"; }}
          onMouseLeave={(e) => { e.currentTarget.style.color = open ? "var(--text)" : "var(--text-muted)"; }}
           title={t("i18n.branches")}
           aria-label={t("i18n.branches")}
          aria-pressed={open}
        >
          {branchIcon}
           {!compact && <span>{t("i18n.branches")}</span>}
        </button>
        {open && dropdownPos && (
          <div style={{
            position: "fixed",
            top: dropdownPos.top,
            left: dropdownPos.left,
            width: dropdownPos.width,
            background: "var(--bg-panel)",
            borderBottom: "1px solid var(--border)",
            zIndex: 500,
          }}>
            {hasContent ? (
              <div style={{ padding: "4px 12px 8px 12px", maxHeight: 260, overflowY: "auto" }}>
                {filterRow}
                {lockedNotice}
                {topLevel.map((child, idx) => (
                  <TreeNodeView
                    key={child.entry.id}
                    node={child}
                    activePathIds={activePathIds}
                    activeLeafId={activeLeafId}
                    depth={0}
                    isLast={idx === topLevel.length - 1}
                    parentLines={[]}
                    onSelect={selectBranch}
                    expand={expand}
                  />
                ))}
              </div>
            ) : (
              <div style={{ padding: "10px 16px", fontSize: 12, color: "var(--text-muted)", fontStyle: "italic" }}>
                {noBranchReason}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ borderBottom: "1px solid var(--border)", background: "var(--bg)", flexShrink: 0, position: "relative" }}>
      {/* Header toggle */}
      <button
        onClick={() => setOpenInternal((v) => !v)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          width: "100%",
          padding: "5px 12px",
          background: "none",
          border: "none",
          cursor: "pointer",
          color: "var(--text-muted)",
          fontSize: 11,
          textAlign: "left",
        }}
      >
        {branchIcon}
         <span style={{ color: "var(--text-muted)" }}>{t("i18n.branches")}</span>
        {chevron}
      </button>

      {/* Tree panel - overlay */}
      {open && (
        <div className="motion-open-down" style={{
          position: "absolute",
          top: "100%",
          left: 0,
          right: 0,
          background: "var(--bg)",
          borderBottom: "1px solid var(--border)",
          boxShadow: "0 4px 12px rgba(0,0,0,0.1)",
          zIndex: 100,
        }}>
          {hasContent ? (
            <div style={{ padding: "4px 12px 8px 12px", maxHeight: 260, overflowY: "auto" }}>
              {filterRow}
              {lockedNotice}
              {topLevel.map((child, idx) => (
                <TreeNodeView
                  key={child.entry.id}
                  node={child}
                  activePathIds={activePathIds}
                  activeLeafId={activeLeafId}
                  depth={0}
                  isLast={idx === topLevel.length - 1}
                  parentLines={[]}
                  onSelect={selectBranch}
                  expand={expand}
                />
              ))}
            </div>
          ) : (
            <div style={{ padding: "10px 16px", fontSize: 12, color: "var(--text-muted)", fontStyle: "italic" }}>
              {noBranchReason ?? t("i18n.noBranches")}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

"use client";

import { memo } from "react";
import { isBlankAnsiLine, stripAnsi } from "@/lib/ansi";
import { useCopiedValue } from "@/hooks/useCopiedValue";
import type { ExtensionStatusItem, ExtensionWidgetItem } from "@/lib/types";
import { AnsiText } from "./AnsiText";
import { ExtensionWidgets } from "./ExtensionWidgets";

/**
 * `ctx.ui.setStatus("command:/mode toggle", "Build")` shows "Build" as a button
 * that sends `/mode toggle`. The command lives in the key because setStatus has
 * no room for it, and Pi's own footer prints only the text, so the same status
 * is still plain text there.
 */
export const EXTENSION_STATUS_COMMAND_PREFIX = "command:";

/** The slash command a status key asks for, or null for an ordinary status. */
export function extensionStatusCommand(key: string): string | null {
  if (!key.startsWith(EXTENSION_STATUS_COMMAND_PREFIX)) return null;
  const command = key.slice(EXTENSION_STATUS_COMMAND_PREFIX.length).trim();
  return command.length > 1 && command.startsWith("/") ? command : null;
}

export function sanitizeExtensionStatusText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\t/g, " ").replace(/ +/g, " ").trim())
    .join("\n")
    .trim();
}

function sortedStatuses(statuses: ExtensionStatusItem[]): ExtensionStatusItem[] {
  return [...statuses].sort((a, b) => a.key.localeCompare(b.key));
}

export function formatExtensionStatusLine(statuses: ExtensionStatusItem[]): string {
  return sortedStatuses(statuses)
    .map(({ text }) => sanitizeExtensionStatusText(text))
    .join(" ");
}

type StatusCell =
  /** `icon` is the wide screen's emoji: a status names its kind only there. */
  | { kind: "text"; text: string; icon?: string }
  | { kind: "field"; field: SessionFooterField }
  | { kind: "command"; command: string; label: string };

/** What a field is, which decides where it sits and what emoji names it on a wide screen. */
export type SessionFooterFieldKind = "worktree" | "branch" | "title";

// A branch has no emoji: its state marker stands in front of the name instead, and says
// more than a leaf could.
const FIELD_EMOJI: Partial<Record<SessionFooterFieldKind, string>> = { worktree: "🌳", title: "💬" };

/** Where the session runs and what a click on each part copies. */
export interface SessionFooterInfo {
  /** The checkout the session runs in: a linked worktree's path, else its project directory. */
  worktree: string;
  branch?: string;
  /** The branch's distance from its upstream and whether anything is uncommitted. */
  branchBadges?: SessionFooterBadge[];
  title?: string;
  sessionId: string;
}

export interface SessionFooterLabels {
  copyWorktree: string;
  copyBranch: string;
  copyTitle: string;
  copied: string;
}

/** The branch cell's state marker: its text, the tone that colours it and its full story. */
export interface SessionFooterBadge {
  text: string;
  tone: "dirty" | "diverged" | "ahead" | "behind" | "synced" | "local";
  title: string;
}

export interface SessionFooterField {
  kind: SessionFooterFieldKind;
  text: string;
  copy: { value: string; label: string; copiedLabel: string };
  /** The cell's state markers (the branch cell's distance from its upstream). */
  badges?: SessionFooterBadge[];
  /** A branch reads "state name": what it is relative to the remote comes first. */
  badgesFirst?: boolean;
}

function singleLine(text: string): string {
  return text.replace(/[\r\n\t]+/g, " ");
}

/**
 * The row's own fields, in display order: the worktree path, its branch, then the title.
 * A title copies the session id, which names the file and works in every command that
 * takes one; the path and branch copy as they show.
 */
export function sessionFooterFields(info: SessionFooterInfo, labels: SessionFooterLabels): SessionFooterField[] {
  const field = (
    kind: SessionFooterFieldKind,
    value: string | undefined,
    label: string,
    copyValue = value,
    badges?: SessionFooterBadge[],
  ): SessionFooterField[] => {
    const text = value === undefined ? "" : singleLine(value);
    return text.trim() ? [{ kind, text, copy: { value: copyValue ?? text, label, copiedLabel: labels.copied }, ...(badges?.length ? { badges } : {}) }] : [];
  };
  return [
    ...field("worktree", info.worktree, labels.copyWorktree),
    ...field("branch", info.branch, labels.copyBranch, info.branch, info.branchBadges).map((entry) => (
      entry.badges?.length ? { ...entry, badgesFirst: true } : entry
    )),
    ...field("title", info.title, labels.copyTitle, info.sessionId),
  ];
}

/**
 * The row's two sides: the session (its tracked PRs, title, other statuses and command
 * buttons) at the start, the checkout (worktree, branch) at the end. The terminal footer is
 * already laid out to a fixed width, so its status items are used as they are.
 */
function sessionFooterCells(
  fields: SessionFooterField[],
  statuses: ExtensionStatusItem[],
): { leading: StatusCell[]; trailing: StatusCell[] } {
  const field = (kind: SessionFooterFieldKind): StatusCell[] => {
    const found = fields.find((entry) => entry.kind === kind);
    return found ? [{ kind: "field", field: found }] : [];
  };
  // Pick the status keys the extensions publish rather than guessing from their text. A PR
  // link's label starts with the branch glyph pi-pr-status gives it (`⑂ owner/repo#12`); the
  // footer has a branch of its own, so the glyph goes and the link keeps its text.
  const summary = (key: string): StatusCell[] => {
    const status = statuses.find((item) => item.key === key);
    if (!status) return [];
    const text = status.text.replace(/[\r\n]+/g, " ");
    return buildExtensionStatusCells([{
      ...status,
      text: key === "github-pr" ? text.replace(/\u2442\s*/g, "") : text,
    }]);
  };
  return {
    leading: [
      ...summary("github-pr"),
      ...field("title"),
      ...summary("mcp"),
      ...buildExtensionStatusCells(statuses, { customFooter: true }),
    ],
    trailing: [...field("worktree"), ...field("branch")],
  };
}

/**
 * A footer field that copies its value on a click. The session info panel copies the
 * same things, with the same labels; a refused copy claims nothing.
 */
function FooterField({ field }: { field: SessionFooterField }) {
  const { copiedValue, copy } = useCopiedValue();
  const copied = copiedValue !== null;
  const emoji = FIELD_EMOJI[field.kind];
  const badges = field.badges?.map((badge, index) => (
    <span
      key={index}
      className={`extension-status-badge is-${badge.tone}${field.badgesFirst ? " is-leading" : ""}`}
      title={badge.title}
      aria-hidden="true"
    >
      {badge.text}
    </span>
  ));
  return (
    <button
      type="button"
      className={`extension-status-item extension-status-field${copied ? " is-copied" : ""}`}
      title={copied ? field.copy.copiedLabel : field.copy.label}
      aria-label={`${field.copy.label}: ${field.text}${field.badges?.length ? ` — ${field.badges.map((badge) => badge.title).join(" · ")}` : ""}`}
      onClick={() => copy(field.copy.value)}
    >
      {emoji && <FooterEmoji emoji={emoji} />}
      {field.badgesFirst && badges}
      {field.text}
      {!field.badgesFirst && badges}
    </button>
  );
}

/** Wide screens only: the row's parts name themselves before their text. */
function FooterEmoji({ emoji }: { emoji: string }) {
  return <span className="extension-status-emoji" aria-hidden="true">{emoji}</span>;
}

function StatusCellView({ cell, onCommand, commandsDisabled }: {
  cell: StatusCell;
  onCommand?: (command: string) => void;
  commandsDisabled: boolean;
}) {
  if (cell.kind === "field") return <FooterField field={cell.field} />;
  if (cell.kind === "text") {
    return (
      <span className="extension-status-item">
        {cell.icon && <FooterEmoji emoji={cell.icon} />}
        <AnsiText text={cell.text} />
      </span>
    );
  }
  return (
    <button
      type="button"
      className="extension-status-item extension-status-command"
      disabled={!onCommand || commandsDisabled}
      title={`${cell.label} · ${cell.command}`}
      aria-label={`${cell.label} (${cell.command})`}
      onClick={() => onCommand?.(cell.command)}
    >
      {cell.label}
    </button>
  );
}

/**
 * One cell per status, in key order. A status with nothing visible to show has no cell.
 *
 * Under a custom footer (`ctx.ui.setFooter()`) only the command buttons remain: the statuses
 * are the last line of pi's own footer, which the custom one replaces, so it is the footer
 * that prints them now (it reads them from `footerData`). A button is the page's, and a
 * footer's text cannot stand in for it.
 */
export function buildExtensionStatusCells(
  statuses: ExtensionStatusItem[],
  options: { customFooter?: boolean } = {},
): StatusCell[] {
  const cells: StatusCell[] = [];
  for (const item of sortedStatuses(statuses)) {
    const text = sanitizeExtensionStatusText(item.text);
    const command = extensionStatusCommand(item.key);
    if (options.customFooter && !command) continue;
    if (command) {
      const label = stripAnsi(text).replace(/\s+/g, " ").trim();
      cells.push({ kind: "command", command, label: label || command });
    } else if (stripAnsi(text).trim()) {
      cells.push({ kind: "text", text });
    }
  }
  return cells;
}

/** The lines of an extension's `ctx.ui.setHeader()` component, at the top of the transcript. */
export const ExtensionHeader = memo(function ExtensionHeader({ lines }: { lines: string[] | null }) {
  if (!lines || lines.every(isBlankAnsiLine)) return null;
  return (
    <pre className="extension-header">
      <AnsiText text={lines.join("\n")} />
    </pre>
  );
});

export function ExtensionStatusBar({
  statuses,
  widgets = [],
  footer = null,
  sessionFooter,
  onCommand,
  commandsDisabled = false,
}: {
  statuses: ExtensionStatusItem[];
  widgets?: ExtensionWidgetItem[];
  /** The lines of an extension's custom footer, `null` without one. */
  footer?: string[] | null;
  /** For a Web session, show its workspace and selected extension statuses instead. */
  sessionFooter?: SessionFooterField[];
  /** Sends the command of a `command:` status; without it those buttons stay disabled. */
  onCommand?: (command: string) => void;
  commandsDisabled?: boolean;
}) {
  const sides = sessionFooter ? sessionFooterCells(sessionFooter, statuses) : null;
  const leading = sides ? sides.leading : buildExtensionStatusCells(statuses, { customFooter: footer !== null });
  const trailing = sides?.trailing ?? [];
  const cells = [...leading, ...trailing];
  // A footer that draws nothing takes no room, as in pi's TUI.
  const footerText = !sessionFooter && footer && !footer.every(isBlankAnsiLine) ? footer.join("\n") : null;
  if (cells.length === 0 && widgets.length === 0 && !footerText) return null;

  const hasCommands = cells.some((cell) => cell.kind === "command");
  const plainStatusLine = cells
    .map((cell) => cell.kind === "command" ? cell.label
      : cell.kind === "field" ? (cell.field.badgesFirst
        ? [...(cell.field.badges ?? []).map((badge) => badge.text), cell.field.text]
        : [cell.field.text, ...(cell.field.badges ?? []).map((badge) => badge.text)]).join(" ")
      : stripAnsi(cell.text))
    .join(" ");

  const statusLine = cells.length > 0 ? (
    <div
      role="status"
      className="extension-status-line"
      aria-label={plainStatusLine}
      title={plainStatusLine}
    >
      <span className="extension-status-text">
        {leading.map((cell, index) => <StatusCellView key={index} cell={cell} onCommand={onCommand} commandsDisabled={commandsDisabled} />)}
        {trailing.length > 0 && (
          <span className="extension-status-end">
            {trailing.map((cell, index) => <StatusCellView key={index} cell={cell} onCommand={onCommand} commandsDisabled={commandsDisabled} />)}
          </span>
        )}
      </span>
    </div>
  ) : null;

  return (
    <div
      className={`extension-status-shelf${widgets.length > 0 ? " has-widgets" : ""}${cells.length > 0 ? " has-status" : ""}${hasCommands ? " has-commands" : ""}${footerText ? " has-footer" : ""}`}
    >
      {widgets.length > 0 ? (
        <ExtensionWidgets widgets={widgets} expandOnMount={!sessionFooter}>{statusLine}</ExtensionWidgets>
      ) : statusLine}
      {footerText && (
        <pre className="extension-footer">
          <AnsiText text={footerText} />
        </pre>
      )}
    </div>
  );
}

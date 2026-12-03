"use client";

import { useEffect } from "react";

// ---------------------------------------------------------------------------
// Module-level registry — ChatWindow registers the abort handler here so that
// the global Esc listener in AppShell can call it without prop-drilling.
// ---------------------------------------------------------------------------
let globalAbortHandler: (() => void) | null = null;

/**
 * Register (or clear) the abort handler for the global Esc shortcut.
 * Call this from ChatWindow whenever agentRunning or handleAbort changes.
 */
export function registerAbortHandler(handler: (() => void) | null): void {
  globalAbortHandler = handler;
}

/**
 * The global Esc shortcut: stops the running agent, unless the key belongs to
 * something else. Typed into a textarea or input, it is that field's (ChatInput
 * has its own Esc logic). Marked handled already (`defaultPrevented`), it was
 * something nearer's: Settings, a menu or a viewer that closed on it. Those
 * listen on `document` or below and run before this one on `window`, and
 * closing them must not stop a run as well. Returns whether it stopped the
 * agent.
 */
export function handleGlobalEscape(event: KeyboardEvent): boolean {
  if (event.key !== "Escape" || event.defaultPrevented || !globalAbortHandler) return false;

  const tag = (event.target as HTMLElement | null)?.tagName;
  // Let textarea/input handle Esc internally (ChatInput menus / stop).
  if (tag === "TEXTAREA" || tag === "INPUT") return false;

  event.preventDefault();
  globalAbortHandler();
  return true;
}

type ControlKeyEvent = Pick<KeyboardEvent, "key" | "ctrlKey"> &
  Partial<Pick<KeyboardEvent, "altKey" | "metaKey" | "shiftKey" | "isComposing">>;

type ControlChord = { key: string; shiftKey?: boolean };

function isControlKey(event: ControlKeyEvent, { key, shiftKey = false }: ControlChord): boolean {
  return event.ctrlKey && !event.altKey && !event.metaKey && Boolean(event.shiftKey) === shiftKey
    && !event.isComposing && event.key.toLowerCase() === key;
}

/**
 * Whether a keydown is the Ctrl+L "open the model picker" shortcut.
 *
 * Ctrl, not Cmd: macOS's Cmd+L focuses the address bar, and its Cmd+M
 * minimizes the window, both of which the browser keeps for itself. On
 * Windows and Linux Chrome/Firefox, Ctrl+L is the address bar too, so those
 * browsers may take the key before the page sees it; the picker's own click
 * remains the fallback there. Alt and Shift are excluded so Ctrl+Alt+L
 * (AltGr's second half on Windows) and Chrome's Ctrl+Shift+L stay theirs. The
 * letter decides, so the shortcut follows the layout.
 */
export function isModelSelectorShortcut(event: ControlKeyEvent): boolean {
  return isControlKey(event, { key: "l" });
}

type PanelShortcutEvent = ControlKeyEvent & { keyCode?: number };

function isPanelShortcut(event: PanelShortcutEvent, chord: ControlChord): boolean {
  // Safari can report the IME's committing key with isComposing already false.
  return event.keyCode !== 229 && isControlKey(event, chord);
}

export function isAgentSwitcherShortcut(event: PanelShortcutEvent): boolean {
  return isPanelShortcut(event, { key: "s" });
}

export function isSessionListShortcut(event: PanelShortcutEvent): boolean {
  return isPanelShortcut(event, { key: "b" });
}

export function isRightPanelShortcut(event: PanelShortcutEvent): boolean {
  return isPanelShortcut(event, { key: "b", shiftKey: true });
}

export function isQuoteSelectionShortcut(event: PanelShortcutEvent): boolean {
  return isPanelShortcut(event, { key: "q" });
}

export function isTerminalShortcut(event: PanelShortcutEvent): boolean {
  return isPanelShortcut(event, { key: "`" });
}

export function isNewSideChatShortcut(event: PanelShortcutEvent): boolean {
  return event.metaKey === true && event.shiftKey === true && !event.ctrlKey && !event.altKey
    && !event.isComposing && event.keyCode !== 229 && event.key.toLowerCase() === "n";
}

export function keepsWorkspaceShortcut(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('[role="dialog"], .xterm')) return true;
  if (target.matches("textarea.chat-input-textarea")) return false;
  return target.isContentEditable || target.matches("input, textarea, select");
}

/**
 * Whether a keydown is the Ctrl+Alt+N "new session" shortcut.
 *
 * The letter decides (`event.key`), so the shortcut follows the layout. Two
 * platforms bend that:
 * - macOS treats Option as a character-input modifier: `Option+N` is a dead
 *   key (`˜`) in the U.S., ABC and British layouts, and Chrome reports
 *   `key === "Dead"` with `ctrlKey`/`altKey` intact (#1335). A dead key types
 *   nothing yet, so the physical key (`code === "KeyN"`) decides there.
 * - Windows reports AltGr as Ctrl+Alt. When the combination types a character
 *   (Polish AltGr+N is `ń`), that `key` is the user's text: matching `code`
 *   alone would swallow it and open a session instead.
 */
export function isNewSessionShortcut(event: {
  key: string;
  code?: string | null;
  ctrlKey: boolean;
  altKey: boolean;
}): boolean {
  if (!event.ctrlKey || !event.altKey) return false;
  if (event.key.toLowerCase() === "n") return true;
  return event.key === "Dead" && event.code === "KeyN";
}

// ---------------------------------------------------------------------------
// Hook: global keyboard shortcuts
// ---------------------------------------------------------------------------

interface UseGlobalKeyboardShortcutsOptions {
  /** Called when Ctrl+Alt+N is pressed. Receives current cwd. */
  onNewSession?: (cwd: string) => void;
  /** Called when Ctrl+L is pressed: open the focused chat's model picker. */
  onOpenModelSelector?: () => void;
  /** Called on Ctrl+S; only consume the key when the switcher can open. */
  onOpenAgentSwitcher?: (event: KeyboardEvent) => void;
  onToggleSessionList?: (event: KeyboardEvent) => void;
  onToggleRightPanel?: (event: KeyboardEvent) => void;
  onToggleTerminal?: (event: KeyboardEvent) => void;
  /** The currently selected project directory (sidebar cwd). */
  activeCwd?: string | null;
}

/**
 * Register global keyboard shortcuts for the application.
 *
 * Shortcuts handled here:
 *   Esc          – stop the running agent (via module-level abort handler)
 *   Ctrl+Alt+N   – create a new session in the active project directory
 *                  (see `isNewSessionShortcut()` for macOS and AltGr)
 *   Ctrl+L       – open the composer's model picker (`ModelSelector`'s
 *                  imperative `open()`; ignored mid-composition)
 *   Ctrl+S       – open the Agents switcher for the current session
 *   Ctrl+B       – focus the session list, or hide it if already focused
 *   Ctrl+Shift+B – open the right panel, focus it, or hide it when focused
 *   Ctrl+`       – show or focus the terminal, or hide it when focused
 *
 * Note: Esc inside <textarea> or <input> is deliberately NOT handled here.
 * ChatInput manages its own Esc logic (closing slash / @ file menus, stopping
 * the agent when no menu is open) because it needs intimate knowledge of menu
 * state that is local to that component. Nor is an Esc something nearer
 * already handled (see `handleGlobalEscape()`).
 */
export function useGlobalKeyboardShortcuts(
  options: UseGlobalKeyboardShortcutsOptions,
): void {
  const {
    activeCwd, onNewSession, onOpenModelSelector, onOpenAgentSwitcher,
    onToggleSessionList, onToggleRightPanel, onToggleTerminal,
  } = options;

  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      // ---- Esc: stop agent ----
      if (e.key === "Escape") {
        handleGlobalEscape(e);
        return;
      }

      // ---- Ctrl+L: open the model picker ----
      if (onOpenModelSelector && !e.defaultPrevented && isModelSelectorShortcut(e)) {
        e.preventDefault();
        onOpenModelSelector();
        return;
      }

      if (onOpenAgentSwitcher && !e.defaultPrevented && isAgentSwitcherShortcut(e)) {
        onOpenAgentSwitcher(e);
        return;
      }

      if (onToggleSessionList && !e.defaultPrevented && isSessionListShortcut(e)) {
        onToggleSessionList(e);
        return;
      }

      if (onToggleRightPanel && !e.defaultPrevented && isRightPanelShortcut(e)) {
        onToggleRightPanel(e);
        return;
      }

      if (onToggleTerminal && !e.defaultPrevented && isTerminalShortcut(e)) {
        onToggleTerminal(e);
        return;
      }

      // ---- Ctrl+Alt+N: new session ----
      if (isNewSessionShortcut(e)) {
        if (!activeCwd || !onNewSession) return;
        e.preventDefault();
        onNewSession(activeCwd);
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [
    activeCwd, onNewSession, onOpenModelSelector, onOpenAgentSwitcher,
    onToggleSessionList, onToggleRightPanel, onToggleTerminal,
  ]);
}

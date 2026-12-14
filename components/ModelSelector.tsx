"use client";

import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useRef, useState, type CSSProperties, type RefObject } from "react";
import { useI18n } from "@/hooks/useI18n";
import { formatContextWindow } from "@/lib/model-context";
import { useIsMobile } from "@/hooks/useIsMobile";
import { SelectorRow } from "./SelectorRow";

export interface ModelSelectorOption {
  provider: string;
  /** The provider's display name; falls back to `provider` in the group heading. */
  providerName?: string;
  modelId: string;
  name: string;
  /** The effective context window in tokens; printed at the row's right. */
  contextWindow?: number;
}

export interface ModelSelectorGroup {
  provider: string;
  providerName: string;
  options: ModelSelectorOption[];
}

interface ModelSelectorProps {
  options: ModelSelectorOption[];
  value?: { provider: string; modelId: string } | null;
  onChange: (provider: string, modelId: string) => void;
  /** Live sessions can reapply saved metadata by choosing their current model again. */
  onReselect?: (provider: string, modelId: string) => void;
  onClear?: () => void;
  emptyLabel?: string;
  selectedLabel?: string;
  disabled?: boolean;
  busy?: boolean;
  isAutoSelection?: boolean;
  ariaLabel?: string;
  variant?: "toolbar" | "field";
  placement?: "up" | "auto";
  /** The model new sessions start with; its row gets a filled star. */
  defaultValue?: { provider: string; modelId: string } | null;
  /** Shows a star on every row that saves it as the default. */
  onSetDefault?: (provider: string, modelId: string) => void;
  /** Every available model, once loaded; listed under "all". */
  allOptions?: ModelSelectorOption[] | null;
  /** Set only while `enabledModels` narrows `options`: shows pi's `/model` "scoped | all" row and loads `allOptions`. */
  onShowAll?: () => void;
  /**
   * Where focus goes after a choice or Escape: the composer's textarea, so a
   * reader keeps typing. Falls back to the trigger (a Settings field).
   */
  returnFocusTo?: RefObject<HTMLElement | null>;
}

const MODEL_FILTER_THRESHOLD = 8;

/** The composer's shortcut (Ctrl+L) opens the picker from outside. */
export interface ModelSelectorHandle {
  open: () => void;
}

export function filterModelOptions(options: ModelSelectorOption[], query: string): ModelSelectorOption[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return options;

  return options.filter((option) => (
    `${option.name} ${option.providerName ?? ""} ${option.modelId} ${option.provider}/${option.modelId}`
      .toLocaleLowerCase()
      .includes(normalizedQuery)
  ));
}

/**
 * The row the arrow keys move to: wraps at either end, and stays at 0 for a
 * list of one (or none).
 */
export function stepModelIndex(current: number, length: number, step: -1 | 1): number {
  if (length <= 0) return 0;
  return (current + step + length) % length;
}

/** Groups in first-appearance order; never re-sorts, so a models.json provider keeps its file's order (#783). */
export function groupModelOptions(options: ModelSelectorOption[]): ModelSelectorGroup[] {
  const groups: ModelSelectorGroup[] = [];
  for (const option of options) {
    const existing = groups.find((group) => group.provider === option.provider);
    if (existing) {
      existing.options.push(option);
      if (existing.providerName === existing.provider && option.providerName?.trim()) {
        existing.providerName = option.providerName.trim();
      }
    } else {
      groups.push({
        provider: option.provider,
        providerName: option.providerName?.trim() || option.provider,
        options: [option],
      });
    }
  }
  return groups;
}

/**
 * A picked row closes the menu. Another model, or any pick while the current one was chosen
 * automatically, changes the model; the current model again is reapplied where the owner can.
 */
export function chooseModelOption(
  option: ModelSelectorOption,
  selector: Pick<ModelSelectorProps, "value" | "isAutoSelection" | "onChange" | "onReselect"> & {
    setOpen: (open: boolean) => void;
    setFilter: (filter: string) => void;
  },
): void {
  const { value, isAutoSelection, setOpen, setFilter, onChange, onReselect } = selector;
  const active = option.modelId === value?.modelId && option.provider === value?.provider;
  setOpen(false);
  setFilter("");
  if (!active || isAutoSelection) onChange(option.provider, option.modelId);
  else onReselect?.(option.provider, option.modelId);
}

export const ModelSelector = forwardRef<ModelSelectorHandle, ModelSelectorProps>(function ModelSelector({
  options,
  value,
  onChange,
  onReselect,
  onClear,
  emptyLabel,
  selectedLabel,
  disabled = false,
  busy = false,
  isAutoSelection = false,
  ariaLabel,
  variant = "toolbar",
  placement = "up",
  defaultValue,
  onSetDefault,
  allOptions,
  onShowAll,
  returnFocusTo,
}, ref) {
  const { t } = useI18n();
  const isMobile = useIsMobile();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [anchorRect, setAnchorRect] = useState<{ top: number; right: number; bottom: number; left: number; width: number } | null>(null);
  const [filter, setFilter] = useState("");
  // pi's /model starts on the scope; Tab on the filter or a tap switches.
  const [showAll, setShowAll] = useState(false);
  const locked = disabled || busy;
  const listed = showAll ? allOptions : options;
  // One opening path for the trigger click and the Ctrl+L shortcut: the panel
  // is placed against the trigger's rect either way.
  const openMenu = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger || locked) return;
    const rect = trigger.getBoundingClientRect();
    setAnchorRect({ top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left, width: rect.width });
    setShowAll(false);
    setFilter("");
    setOpen(true);
  }, [locked]);
  useImperativeHandle(ref, () => ({
    open() {
      if (locked || open) return;
      // A short list has no filter to take focus, so keyboard navigation starts on the trigger.
      triggerRef.current?.focus({ preventScroll: true });
      openMenu();
    },
  }), [locked, open, openMenu]);
  // Options arrive in pi's /model order (orderSelectorModels()); never re-sort
  // them, or a models.json provider loses the order its file gives (#783).
  const filteredOptions = filterModelOptions(listed ?? [], filter);
  const showFilter = Boolean(onShowAll) || options.length > MODEL_FILTER_THRESHOLD;
  const isListed = (list: ModelSelectorOption[] | null | undefined, ref: { provider: string; modelId: string }) => (
    list?.find((option) => option.modelId === ref.modelId && option.provider === ref.provider)
  );
  const switchScope = () => {
    if (!showAll) onShowAll?.();
    setShowAll(!showAll);
  };
  const modelsByProvider = groupModelOptions(filteredOptions);

  // Keyboard navigation: focus stays in the filter (so typing keeps working)
  // and the listbox points at the highlighted row with aria-activedescendant.
  const listboxId = useId();
  const showClearRow = Boolean(onClear) && !filter.trim();
  const rows: Array<{ kind: "clear" } | { kind: "option"; option: ModelSelectorOption }> = [
    ...(showClearRow ? [{ kind: "clear" as const }] : []),
    ...modelsByProvider.flatMap((group) => group.options.map((option) => ({ kind: "option" as const, option }))),
  ];
  const rowSignature = rows.map((row) => (row.kind === "clear" ? "clear" : `${row.option.provider}:${row.option.modelId}`)).join("\n");
  const optionId = (index: number) => `${listboxId}-option-${index}`;
  const [activeIndex, setActiveIndex] = useState(0);
  const restoreFocusRef = useRef(false);
  const wasOpenRef = useRef(false);

  // Opening, typing a filter or switching scope starts on the current model,
  // or at the top when it is not listed.
  useEffect(() => {
    if (!open) return;
    const current = rows.findIndex((row) => row.kind === "option"
      && row.option.modelId === value?.modelId && row.option.provider === value?.provider);
    setActiveIndex(current >= 0 ? current : 0);
    // `rows` is derived; its signature is what changes when the list does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, rowSignature, value?.modelId, value?.provider]);

  useEffect(() => {
    if (!open) return;
    document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeIndex]);

  // A keyboard choice (Enter, Escape) hands focus back to the trigger; a click
  // outside leaves it wherever the reader put it.
  useEffect(() => {
    if (wasOpenRef.current && !open && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      // The composer's textarea when there is one, so the next keystroke is the
      // message; a Settings field returns to its own trigger.
      (returnFocusTo?.current ?? triggerRef.current)?.focus();
    }
    wasOpenRef.current = open;
  }, [open, returnFocusTo]);

  const currentName = selectedLabel ?? (value
    ? (isListed(options, value) ?? isListed(allOptions, value))?.name ?? value.modelId
    : emptyLabel ?? (options.length > 0 ? t("chat.selectModel") : t("chat.noModels")));

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        rootRef.current && !rootRef.current.contains(event.target as Node)
        && panelRef.current && !panelRef.current.contains(event.target as Node)
      ) {
        restoreFocusRef.current = false;
        setOpen(false);
        setFilter("");
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  // While the picker is open, a phone keyboard shrinks the app height
  // (useViewportHeight writes the root's style, sometimes with no viewport
  // event) and moves the trigger; follow it instead of the rect from the tap.
  useEffect(() => {
    if (!open) return;
    const remeasure = () => {
      const rect = rootRef.current?.querySelector("button")?.getBoundingClientRect();
      // A new object even for an unmoved trigger: the panel also reads the
      // visual viewport, which may have changed alone.
      if (rect?.height) setAnchorRect({ top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left, width: rect.width });
    };
    const viewport = window.visualViewport;
    const rootObserver = new MutationObserver(remeasure);
    rootObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-keyboard-open"] });
    window.addEventListener("resize", remeasure);
    viewport?.addEventListener("resize", remeasure);
    viewport?.addEventListener("scroll", remeasure);
    return () => {
      rootObserver.disconnect();
      window.removeEventListener("resize", remeasure);
      viewport?.removeEventListener("resize", remeasure);
      viewport?.removeEventListener("scroll", remeasure);
    };
  }, [open]);

  useEffect(() => {
    if (!locked) return;
    setOpen(false);
    setFilter("");
  }, [locked]);

  const buttonStyle: CSSProperties = variant === "field"
    ? {
        display: "flex",
        alignItems: "center",
        gap: 7,
        width: "100%",
        minWidth: 0,
        height: 34,
        padding: "0 9px",
        overflow: "hidden",
        border: "1px solid var(--border)",
        borderRadius: 5,
        background: locked ? "var(--bg-panel)" : "var(--bg)",
        color: locked ? "var(--text-dim)" : "var(--text)",
        cursor: locked ? "default" : "pointer",
        fontSize: 12,
        textAlign: "left",
      }
    : {
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        width: "100%",
        // As tall as ChatInput's other controls: 44px on a phone.
        height: isMobile ? 44 : 32,
        padding: isMobile ? "8px 10px" : "8px 12px",
        overflow: "hidden",
        border: "none",
        borderRadius: 9,
        background: open ? "var(--bg-hover)" : "none",
        color: "var(--text-muted)",
        cursor: locked ? "not-allowed" : "pointer",
        fontSize: 12,
        opacity: locked ? 0.5 : 1,
      };

  const choose = (option: ModelSelectorOption) => {
    restoreFocusRef.current = true;
    chooseModelOption(option, {
      value, isAutoSelection, setOpen, setFilter, onChange, onReselect,
    });
  };

  const saveDefault = (option: ModelSelectorOption) => {
    restoreFocusRef.current = true;
    setOpen(false);
    setFilter("");
    onSetDefault?.(option.provider, option.modelId);
  };

  return (
    <div
      ref={rootRef}
      className={`model-selector is-${variant}${locked ? " is-disabled" : ""}`}
      style={{ position: "relative", width: variant === "field" ? "100%" : undefined, minWidth: 0, flex: variant === "toolbar" ? 1 : undefined }}
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          restoreFocusRef.current = true;
          setFilter("");
          setOpen(false);
          return;
        }
        // A row's star is its own button: Enter there saves the default.
        if ((event.target as HTMLElement | null)?.closest?.("[data-row-star]")) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          if (rows.length === 0) return;
          event.preventDefault();
          const step = event.key === "ArrowDown" ? 1 : -1;
          setActiveIndex((current) => stepModelIndex(current, rows.length, step));
          return;
        }
        if (event.key === "Home" || event.key === "End") {
          if (rows.length === 0) return;
          event.preventDefault();
          setActiveIndex(event.key === "Home" ? 0 : rows.length - 1);
          return;
        }
        if (event.key === "Enter") {
          const row = rows[activeIndex];
          if (!row) return;
          event.preventDefault();
          if (row.kind === "clear") {
            restoreFocusRef.current = true;
            setOpen(false);
            setFilter("");
            onClear?.();
            return;
          }
          choose(row.option);
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-busy={busy || undefined}
        aria-keyshortcuts={locked ? undefined : "Control+L"}
        disabled={locked}
        title={busy
          ? t("chat.switchingModel")
          : locked
            ? currentName
            : options.length > 0 || onClear
              ? `${t("chat.changeModel")} (Ctrl+L)`
              : t("chat.noAvailableModels")}
        style={buttonStyle}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setAnchorRect({ top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left, width: rect.width });
          setOpen((current) => {
            if (current) setFilter("");
            else setShowAll(false);
            return !current;
          });
        }}
        onMouseEnter={(event) => {
          if (locked) return;
          event.currentTarget.style.background = "var(--bg-hover)";
          event.currentTarget.style.color = "var(--text)";
        }}
        onMouseLeave={(event) => {
          if (locked) {
            event.currentTarget.style.background = variant === "field" ? "var(--bg-panel)" : "none";
            event.currentTarget.style.color = variant === "field" ? "var(--text-dim)" : "var(--text-muted)";
            return;
          }
          event.currentTarget.style.background = open ? "var(--bg-hover)" : variant === "field" ? "var(--bg)" : "none";
          event.currentTarget.style.color = variant === "field" ? "var(--text)" : "var(--text-muted)";
        }}
      >
        {busy ? (
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" style={{ animation: "spin 0.8s linear infinite", flexShrink: 0 }} aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          </svg>
        ) : (
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
            <rect x="4" y="4" width="16" height="16" rx="2" />
            <rect x="9" y="9" width="6" height="6" />
            <line x1="9" y1="1" x2="9" y2="4" /><line x1="15" y1="1" x2="15" y2="4" />
            <line x1="9" y1="20" x2="9" y2="23" /><line x1="15" y1="20" x2="15" y2="23" />
            <line x1="20" y1="9" x2="23" y2="9" /><line x1="20" y1="14" x2="23" y2="14" />
            <line x1="1" y1="9" x2="4" y2="9" /><line x1="1" y1="14" x2="4" y2="14" />
          </svg>
        )}
        <span style={{ flex: variant === "field" ? 1 : undefined, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "left" }}>{currentName}</span>
        {variant === "field" && (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, color: "var(--text-dim)" }}>
            <polyline points="6 9 12 15 18 9" />
          </svg>
        )}
      </button>

      {open && anchorRect && (() => {
        // Fixed coordinates belong to the layout viewport, which a phone
        // keyboard does not shrink and a pinch zoom can pan past: measure from
        // the visible part's edges and hang an upward panel from `top` rather
        // than from `bottom`. A phone panel spans the visible width, so a
        // zoomed (or auto-zoomed) page keeps its filter and rows on screen.
        const viewportTop = window.visualViewport?.offsetTop ?? 0;
        const viewportLeft = window.visualViewport?.offsetLeft ?? 0;
        const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
        const viewportWidth = window.visualViewport?.width ?? window.innerWidth;
        // A trigger the keyboard covers (a Settings field) still gets a
        // panel ending above the keyboard.
        const aboveEnd = Math.min(anchorRect.top - 6, viewportTop + viewportHeight - 8);
        const spaceAbove = aboveEnd - viewportTop - 8;
        const spaceBelow = viewportTop + viewportHeight - anchorRect.bottom - 6 - 8;
        const openAbove = placement === "up" || spaceAbove > spaceBelow;
        const maxHeight = Math.max(120, Math.min(openAbove ? spaceAbove : spaceBelow, viewportHeight * 0.6));
        const verticalPosition: CSSProperties = openAbove
          ? { top: aboveEnd, transform: "translateY(-100%)" }
          : { top: anchorRect.bottom + 6 };
        // The wide composer trigger shouldn't force the list to fill the toolbar too.
        const minWidth = variant === "field" ? anchorRect.width : Math.min(anchorRect.width, 220);
        const horizontalPosition: CSSProperties = isMobile
          ? { left: viewportLeft + 8, width: Math.max(0, viewportWidth - 16) }
          : { left: anchorRect.left, width: "max-content", minWidth, maxWidth: Math.max(minWidth, viewportWidth - anchorRect.left - 8) };

        return (
          <div
            ref={panelRef}
            id={listboxId}
            role="listbox"
            className={openAbove ? "motion-open-up" : "motion-open-down"}
            aria-label={ariaLabel}
            style={{
              position: "fixed",
              ...verticalPosition,
              ...horizontalPosition,
              zIndex: 500,
              display: "flex",
              flexDirection: "column",
              maxHeight,
              overflow: "hidden",
              border: "1px solid var(--border)",
              borderRadius: 8,
              background: "var(--bg)",
              boxShadow: openAbove ? "0 -4px 16px rgba(0,0,0,0.10)" : "0 4px 16px rgba(0,0,0,0.10)",
            }}
          >
            {onShowAll && (
              <div style={{ display: "flex", alignItems: "center", gap: 4, padding: "6px 8px 0", fontSize: 11 }}>
                {[false, true].map((all) => (
                  <button
                    key={String(all)}
                    type="button"
                    aria-pressed={showAll === all}
                    onClick={() => { if (showAll !== all) switchScope(); }}
                    style={{
                      padding: "2px 7px",
                      border: "1px solid",
                      borderColor: showAll === all ? "var(--border)" : "transparent",
                      borderRadius: 4,
                      background: showAll === all ? "var(--bg-hover)" : "none",
                      color: showAll === all ? "var(--text)" : "var(--text-muted)",
                      cursor: "pointer",
                      fontSize: 11,
                    }}
                  >
                    {t(all ? "chat.modelScopeAll" : "chat.modelScopeScoped")}
                  </button>
                ))}
                {!isMobile && <span style={{ marginLeft: "auto", color: "var(--text-dim)", fontFamily: "var(--font-mono)", fontSize: 10 }}>Tab</span>}
              </div>
            )}
            {showFilter && (
              <div style={{ flexShrink: 0, padding: "6px 8px", borderBottom: "1px solid var(--border)" }}>
                <input
                  role="combobox"
                  aria-expanded={open}
                  aria-controls={listboxId}
                  aria-autocomplete="list"
                  aria-activedescendant={rows[activeIndex] ? optionId(activeIndex) : undefined}
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  onKeyDown={(event) => {
                    if (!onShowAll || event.key !== "Tab") return;
                    event.preventDefault();
                    switchScope();
                  }}
                  placeholder={t("chat.filterModels")}
                  aria-label={t("chat.filterModels")}
                  // On phones, focusing the filter opens the on-screen keyboard,
                  // which shrinks the viewport and pushes the list off-screen
                  // before the user has decided to filter. Tap to filter instead.
                  autoFocus={!isMobile}
                  autoComplete="off"
                  spellCheck={false}
                  style={{
                    boxSizing: "border-box",
                    width: "100%",
                    minWidth: isMobile ? 0 : 220,
                    padding: "5px 8px",
                    border: "1px solid var(--border)",
                    borderRadius: 5,
                    outline: "none",
                    background: "var(--bg)",
                    color: "var(--text)",
                    fontFamily: "var(--font-mono)",
                    fontSize: 11,
                  }}
                />
              </div>
            )}
            <div style={{ minHeight: 0, overflowY: "auto" }}>
              {onClear && !filter.trim() && (
                <SelectorRow
                  id={optionId(0)}
                  highlighted={activeIndex === 0}
                  active={!value}
                  gutter={Boolean(onSetDefault)}
                  onSelect={() => {
                    restoreFocusRef.current = true;
                    setOpen(false);
                    setFilter("");
                    onClear();
                  }}
                >
                  <OptionLabel label={emptyLabel ?? t("i18n.default")} />
                </SelectorRow>
              )}
              {modelsByProvider.length === 0 ? (
                <div style={{ padding: "8px 12px", color: "var(--text-dim)", fontSize: 12, whiteSpace: "nowrap" }}>
                  {!listed ? t("agents.modelsLoading") : filter.trim() ? t("chat.noMatchingModels") : t("chat.noAvailableModels")}
                </div>
              ) : modelsByProvider.map((group, index) => (
                <div key={group.provider}>
                  {modelsByProvider.length > 1 && (
                    <div
                      title={group.providerName === group.provider ? undefined : group.provider}
                      style={{ padding: "6px 12px 4px", borderTop: index > 0 || onClear ? "1px solid var(--border)" : "none", color: "var(--text-dim)", fontSize: 10, fontWeight: 600, letterSpacing: 0, textTransform: group.providerName === group.provider ? "uppercase" : "none" }}
                    >
                      {group.providerName}
                    </div>
                  )}
                  {group.options.map((option) => {
                    const rowIndex = rows.findIndex((row) => row.kind === "option"
                      && row.option.provider === option.provider && row.option.modelId === option.modelId);
                    return (
                      <SelectorRow
                        key={`${option.provider}:${option.modelId}`}
                        id={rowIndex >= 0 ? optionId(rowIndex) : undefined}
                        highlighted={rowIndex === activeIndex}
                        active={option.modelId === value?.modelId && option.provider === value?.provider}
                        onSelect={() => choose(option)}
                        // The default is saved only from the scope: PUT /api/models/default refuses others.
                        star={onSetDefault && (!showAll || isListed(options, option)) ? {
                          isDefault: option.modelId === defaultValue?.modelId && option.provider === defaultValue?.provider,
                          saveLabel: t("chat.saveDefaultModel"),
                          defaultLabel: t("chat.defaultModel"),
                          onSave: () => saveDefault(option),
                        } : undefined}
                        copy={{ label: t("chat.copyModelReference"), value: `${option.provider}/${option.modelId}` }}
                      >
                        <OptionLabel
                          label={option.name}
                          detail={option.contextWindow ? formatContextWindow(option.contextWindow) : undefined}
                          detailTitle={option.contextWindow
                            ? t("chat.contextWindowTokens", { tokens: option.contextWindow.toLocaleString() })
                            : undefined}
                        />
                      </SelectorRow>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        );
      })()}
    </div>
  );
});

function OptionLabel({ label, detail, detailTitle }: { label: string; detail?: string; detailTitle?: string }) {
  if (!detail) {
    return <span title={label} style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>;
  }
  return (
    <span style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0, flex: 1 }}>
      <span title={label} style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
      <span
        title={detailTitle}
        style={{
          marginLeft: "auto",
          flexShrink: 0,
          color: "var(--text-dim)",
          fontFamily: "var(--font-mono)",
          fontSize: 10,
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {detail}
      </span>
    </span>
  );
}

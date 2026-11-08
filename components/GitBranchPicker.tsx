"use client";

import { useState, type CSSProperties, type MouseEvent } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useIsMobile } from "@/hooks/useIsMobile";
import { ChevronIcon } from "./SidebarIcons";
import { SidebarMenu, type SidebarMenuAnchor, type SidebarMenuItem } from "./SidebarMenu";

/** One choice of a branch picker: a branch, or one of the panel's own modes. */
export interface GitBranchOption {
  /** Handed back to the caller as is. */
  value: string;
  label: string;
  /** Right-aligned detail: a branch's short id. */
  note?: string;
  /** A branch name (monospace) rather than a mode such as "Current branch". */
  branch?: boolean;
}

interface Props {
  /** The control's accessible name and the sheet's heading. */
  label: string;
  value: string;
  options: GitBranchOption[];
  /** Shown when no option holds `value` (no base chosen, say). */
  placeholder: string;
  onChange: (value: string) => void;
  /** The choice is in effect (the compare base, say): accent border and background. */
  active?: boolean;
  disabled?: boolean;
  /** Marks the control for the panel's own checks: `data-git-picker="base"`. */
  name: "scope" | "base" | "target";
}

const BUTTON_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 4,
  minWidth: 0,
  maxWidth: 220,
  height: 22,
  padding: "0 6px",
  borderRadius: 5,
  border: "1px solid var(--border)",
  fontSize: 11,
  whiteSpace: "nowrap",
};

/**
 * A branch (or mode) picker: a compact button that opens the sidebar's menu,
 * whose filter field searches the branches by name and short id. A native
 * `<select>` cannot search, and a repository with twenty branches makes
 * scrolling one the slow path to a comparison's base.
 */
export function GitBranchPicker({
  label,
  value,
  options,
  placeholder,
  onChange,
  active = false,
  disabled = false,
  name,
}: Props) {
  const { t } = useI18n();
  const mobile = useIsMobile();
  const [menu, setMenu] = useState<{ anchor: SidebarMenuAnchor; opener: HTMLElement } | null>(null);
  // An empty value means "nothing picked yet" (the compare base, the target
  // that defaults to HEAD): the button says what the empty state is, and the
  // menu's own empty choice keeps its own wording.
  const current = value === "" ? null : options.find((option) => option.value === value) ?? null;

  const openMenu = (event: MouseEvent<HTMLButtonElement>) => {
    if (disabled) return;
    setMenu({
      anchor: { kind: "rect", rect: event.currentTarget.getBoundingClientRect(), align: "start" },
      opener: event.currentTarget,
    });
  };

  const items: SidebarMenuItem[] = options.map((option) => ({
    type: "item",
    id: `branch:${option.value}`,
    label: option.label,
    note: option.note,
    mono: option.branch === true,
    checked: option.value === value,
    onSelect: () => onChange(option.value),
  }));

  return (
    <>
      <button
        type="button"
        data-git-picker={name}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        disabled={disabled}
        onClick={openMenu}
        style={{
          ...BUTTON_STYLE,
          background: active ? "var(--bg-selected)" : "var(--bg)",
          borderColor: active ? "var(--accent)" : "var(--border)",
          color: "var(--text)",
          cursor: disabled ? "default" : "pointer",
          opacity: disabled ? 0.6 : 1,
        }}
      >
        <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{current?.label ?? placeholder}</span>
        <ChevronIcon size={9} className="sidebar-icon-down" />
      </button>
      <SidebarMenu
        open={menu !== null}
        anchor={menu?.anchor ?? null}
        sheet={mobile}
        ariaLabel={label}
        title={label}
        items={items}
        filter={{ placeholder: t("git.filterBranches"), emptyLabel: t("git.noBranchesMatch") }}
        cancelLabel={t("sidebar.cancel")}
        onClose={() => setMenu(null)}
        returnFocusTo={menu?.opener ?? null}
        width={280}
        classic
      />
    </>
  );
}

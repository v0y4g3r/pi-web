"use client";

import type { ReactNode } from "react";

interface Props {
  title: string;
  onClick: () => void;
  disabled?: boolean;
  /** A toggle's state (the diff layout switch); undefined for a plain action. */
  pressed?: boolean;
  /** A bordered button (a toolbar action) rather than one of a toggle group. */
  variant?: "plain" | "bordered";
  children: ReactNode;
}

/** One small button of the Git window's toolbars. */
export function GitPanelButton({ title, onClick, disabled = false, pressed, variant = "plain", children }: Props) {
  const active = pressed === true;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      aria-pressed={pressed}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        height: 22,
        padding: "0 8px",
        borderRadius: 5,
        border: `1px solid ${variant === "bordered" || active ? "var(--border)" : "transparent"}`,
        background: active ? "var(--bg-selected)" : "transparent",
        color: active ? "var(--text)" : "var(--text-muted)",
        fontSize: 11,
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.6 : 1,
        whiteSpace: "nowrap",
        flexShrink: 0,
      }}
    >
      {children}
    </button>
  );
}

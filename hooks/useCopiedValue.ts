"use client";

import { useEffect, useRef, useState } from "react";
import { copyText } from "@/lib/clipboard";

/** How long a copied control says so: one window for every caller. */
const COPIED_FEEDBACK_MS = 1400;

/**
 * Copies a value and answers which one was copied just now, for the label, icon or
 * tooltip a click confirms. A refused copy marks nothing (lib/clipboard.ts).
 */
export function useCopiedValue(): { copiedValue: string | null; copy: (value: string) => void } {
  const [copiedValue, setCopiedValue] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const copy = (value: string) => {
    void copyText(value).then(() => {
      if (timer.current) clearTimeout(timer.current);
      setCopiedValue(value);
      timer.current = setTimeout(() => setCopiedValue(null), COPIED_FEEDBACK_MS);
    }, () => {});
  };
  return { copiedValue, copy };
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The content width of the element a callback ref is attached to. `null` until
 * the ref is attached (and on the server), so a panel can render its wide form
 * first and switch once it knows how much room it has.
 */
export function useElementWidth<T extends HTMLElement>(): [(node: T | null) => void, number | null] {
  const observerRef = useRef<ResizeObserver | null>(null);
  const [width, setWidth] = useState<number | null>(null);

  const ref = useCallback((node: T | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (!node) return;
    setWidth(node.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(node);
    observerRef.current = observer;
  }, []);

  useEffect(() => () => observerRef.current?.disconnect(), []);

  return [ref, width];
}

"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { PromptScrollMode } from "./usePromptScrollMode";
import {
  CHAT_SCROLL_REATTACH_TOLERANCE,
  CHAT_SCROLL_TAIL_TOLERANCE,
  getLiveFollowAttached,
  shouldShowScrollToLatest,
} from "@/lib/chat-lazy-load";

// The chat transcript's scroll: the initial jump to the newest message, the live follow of a
// streaming reply while the reader is at the tail, the sent prompt anchored at the top while
// its reply streams, and the "scroll to latest" button. The session hook tells it when a prompt
// was sent (`anchorPrompt`) and when streamed output arrived (`followLiveOutput`); the rest it
// reads from the transcript's own scroll container.

export interface UseTranscriptScrollOptions {
  /** How many messages the transcript holds: a change scrolls (to the prompt, or the tail). */
  messageCount: number;
  /** The session is loading: the scroll container is not rendered yet. */
  loading: boolean;
  agentRunning: boolean;
  /**
   * Whether a run is under way, as the session hook keeps it: set as a prompt is sent, ahead
   * of the render `agentRunning` arrives with.
   */
  agentRunningRef: RefObject<boolean>;
  /** A saved scroll position will be restored: skip the first jump to the newest message. */
  deferInitialScroll: boolean;
  promptScrollMode: PromptScrollMode;
}

export interface TranscriptScroll {
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  /** The last user message's row, which a sent prompt is scrolled to the top of the view. */
  lastUserMsgRef: RefObject<HTMLDivElement | null>;
  showScrollToBottom: boolean;
  /** The sent prompt is held at the top of the view while its reply streams below it. */
  promptAnchorActive: boolean;
  scrollToBottom: (behavior?: ScrollBehavior) => void;
  /** The "scroll to latest" button: back to the tail, following what streams there from now on. */
  scrollToLatest: () => void;
  scrollToMessage: (element: HTMLElement, viewportOffset?: number) => void;
  scrollUserMsgToTop: () => void;
  /** A prompt was sent: reveal it once it renders, using the current scroll preference. */
  anchorPrompt: () => void;
  /** Streamed output arrived: follow it if the reader is at the tail. */
  followLiveOutput: (hasOutput: boolean) => void;
}

export function useTranscriptScroll({
  messageCount,
  loading,
  agentRunning,
  agentRunningRef,
  deferInitialScroll,
  promptScrollMode,
}: UseTranscriptScrollOptions): TranscriptScroll {
  const [promptAnchorActive, setPromptAnchorActive] = useState(false);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const initialScrollDoneRef = useRef(deferInitialScroll);
  const lastUserMsgRef = useRef<HTMLDivElement | null>(null);
  const pendingSendScrollRef = useRef<PromptScrollMode | null>(null);
  const isNearBottomRef = useRef(true);
  const previousScrollTopRef = useRef(0);
  const liveFollowFrameRef = useRef<number | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const cancelLiveFollow = useCallback(() => {
    if (liveFollowFrameRef.current !== null) {
      cancelAnimationFrame(liveFollowFrameRef.current);
      liveFollowFrameRef.current = null;
    }
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const container = scrollContainerRef.current;
    if (!container) return;
    // Scroll the chat container itself instead of scrolling a sentinel element
    // into view: that propagates to every scrollable ancestor, and on mobile
    // the keyboard-shifted document layer visibly jumps the whole app while
    // streaming content follows the tail.
    container.scrollTo({ top: container.scrollHeight, behavior });
    previousScrollTopRef.current = container.scrollTop;
  }, []);

  const scrollToLatest = useCallback(() => {
    // The reader asked for the tail, so the live follow attaches now, as if they had scrolled
    // there. Left to the scroll events, it would not: a smooth scroll ends where the bottom was
    // when it started, and a reply that grew meanwhile leaves it short of the reattach
    // tolerance. Attached, the scroll down keeps it so, and the next output reaches the bottom.
    isNearBottomRef.current = true;
    scrollToBottom("smooth");
  }, [scrollToBottom]);

  const followLiveOutput = useCallback((hasOutput: boolean) => {
    if (pendingSendScrollRef.current || !isNearBottomRef.current || liveFollowFrameRef.current !== null) return;
    if (promptScrollMode === "follow" && !hasOutput) return;
    const animate = promptScrollMode === "follow" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const step = () => {
      liveFollowFrameRef.current = null;
      const container = scrollContainerRef.current;
      if (!container || !isNearBottomRef.current) return;
      const remaining = container.scrollHeight - container.clientHeight - container.scrollTop;
      if (!animate || remaining <= 24) {
        scrollToBottom("auto");
        return;
      }
      // Retarget as the reply grows, without restarting a native smooth scroll on every chunk.
      container.scrollTo({ top: container.scrollTop + Math.max(24, remaining * 0.16), behavior: "instant" });
      previousScrollTopRef.current = container.scrollTop;
      liveFollowFrameRef.current = requestAnimationFrame(step);
    };
    liveFollowFrameRef.current = requestAnimationFrame(step);
  }, [promptScrollMode, scrollToBottom]);

  const anchorPrompt = useCallback(() => {
    pendingSendScrollRef.current = promptScrollMode;
    setPromptAnchorActive(promptScrollMode === "top");
    if (promptScrollMode === "follow") isNearBottomRef.current = true;
  }, [promptScrollMode]);

  const scrollToMessage = useCallback((element: HTMLElement, viewportOffset = 16) => {
    const container = scrollContainerRef.current;
    if (!container) return;
    cancelLiveFollow();
    initialScrollDoneRef.current = true;
    pendingSendScrollRef.current = null;
    isNearBottomRef.current = false;
    setPromptAnchorActive(false);
    container.scrollTo({
      top: element.getBoundingClientRect().top
        - container.getBoundingClientRect().top
        + container.scrollTop
        - viewportOffset,
      behavior: "instant",
    });
    previousScrollTopRef.current = container.scrollTop;
  }, [cancelLiveFollow]);

  const scrollUserMsgToTop = useCallback(() => {
    const container = scrollContainerRef.current;
    const el = lastUserMsgRef.current;
    if (!container || !el) return;
    const elAbsTop = el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
    const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
    const targetTop = Math.min(Math.max(0, elAbsTop - 16), maxScrollTop);

    cancelLiveFollow();
    isNearBottomRef.current = true;
    previousScrollTopRef.current = targetTop;
    container.scrollTo({ top: targetTop, behavior: "auto" });
  }, [cancelLiveFollow]);

  const handleScrollPositionChange = useCallback(() => {
    const container = scrollContainerRef.current;
    if (container) {
      const { scrollTop, clientHeight, scrollHeight } = container;
      const isAgentRunning = agentRunningRef.current;
      const wasAttached = isNearBottomRef.current;
      const isAttached = getLiveFollowAttached(
        wasAttached,
        previousScrollTopRef.current,
        scrollTop,
        clientHeight,
        scrollHeight,
        isAgentRunning
          ? CHAT_SCROLL_REATTACH_TOLERANCE
          : CHAT_SCROLL_TAIL_TOLERANCE,
      );
      isNearBottomRef.current = isAttached;
      previousScrollTopRef.current = scrollTop;
      const shouldShow = shouldShowScrollToLatest(scrollTop, clientHeight, scrollHeight);
      setShowScrollToBottom((previous) => (previous === shouldShow ? previous : shouldShow));
      if (!wasAttached && isAttached && isAgentRunning) {
        scrollToBottom("auto");
      } else if (!isAttached) {
        cancelLiveFollow();
      }
    }
  }, [agentRunningRef, cancelLiveFollow, scrollToBottom]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    previousScrollTopRef.current = container.scrollTop;
    container.addEventListener("scroll", handleScrollPositionChange, { passive: true });
    return () => {
      container.removeEventListener("scroll", handleScrollPositionChange);
    };
  }, [messageCount, loading, handleScrollPositionChange]);

  useEffect(() => {
    if (!agentRunning) setPromptAnchorActive(false);
  }, [agentRunning]);

  useLayoutEffect(() => {
    if (messageCount > 0) {
      const sendScroll = pendingSendScrollRef.current;
      if (sendScroll) {
        pendingSendScrollRef.current = null;
        initialScrollDoneRef.current = true;
        if (sendScroll === "top") scrollUserMsgToTop();
        else scrollToBottom("auto");
      } else if (!initialScrollDoneRef.current) {
        initialScrollDoneRef.current = true;
        scrollToBottom("instant");
      } else if (!agentRunningRef.current && isNearBottomRef.current) {
        scrollToBottom("auto");
      }
    }
  }, [messageCount, agentRunning, agentRunningRef, scrollToBottom, scrollUserMsgToTop]);

  // A follow still waiting for its frame when the chat closes.
  useEffect(() => cancelLiveFollow, [cancelLiveFollow]);

  return {
    scrollContainerRef,
    lastUserMsgRef,
    showScrollToBottom,
    promptAnchorActive,
    scrollToBottom,
    scrollToLatest,
    scrollToMessage,
    scrollUserMsgToTop,
    anchorPrompt,
    followLiveOutput,
  };
}

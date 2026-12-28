"use client";

import { useCallback, useLayoutEffect, useRef } from "react";

export function useChatViewport() {
  const historyRef = useRef<HTMLElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const followReply = useRef(false);
  const scrollToLatest = useCallback(() => {
    const history = historyRef.current;
    if (!history) return;
    const target = matchMedia("(pointer: coarse)").matches ? history : document.documentElement;
    target.scrollTo({ top: target.scrollHeight, behavior: "instant" });
  }, []);

  useLayoutEffect(() => {
    const history = historyRef.current;
    const composer = composerRef.current;
    const shell = history?.closest<HTMLElement>(".trip-shell");
    if (!history || !composer || !shell) return;
    const mobile = matchMedia("(pointer: coarse)");
    const viewport = window.visualViewport;
    let composing = false;
    let keyboardRange = 0;
    let start: { x: number; y: number; scroll: number } | null = null;

    // On iOS the visual viewport can pan across the layout viewport without
    // changing size. Move the whole frame together. Never infer a keyboard
    // dismissal from offsetTop, or resize the document under a native swipe.
    function fit() {
      if (!shell || !history || !viewport || !mobile.matches || viewport.scale !== 1) return;
      const height = viewport.height;
      const covered = window.innerHeight - height;
      // Ignore small browser toolbar changes. Once the keyboard is up,
      // wait until it is almost fully dismissed before returning the tabs.
      const open = covered > (shell.hasAttribute("data-chat-keyboard") ? 10 : 80);
      keyboardRange = Math.max(keyboardRange, covered);
      const oldHeight = history.clientHeight;
      const gap = history.scrollHeight - history.scrollTop - oldHeight;
      shell.style.setProperty("--chat-visible-h", height + "px");
      shell.style.setProperty("--chat-visible-top", Math.max(0, Math.min(covered, viewport.offsetTop)) + "px");
      shell.toggleAttribute("data-chat-keyboard", open);
      // Expanding the list can clamp a short swipe back to the end. Keep
      // its distance through every animation step. Farther up, leave the
      // top line alone so a reader in history doesn't move.
      const nextHeight = history.clientHeight;
      // The last frame can shrink the list when the bottom tabs return.
      if ((nextHeight > oldHeight || !open) && !followReply.current && gap > 0 && gap <= keyboardRange) {
        history.scrollTop = history.scrollHeight - nextHeight - gap;
      }
      if (!open) keyboardRange = 0;
    }

    function release() {
      start = null;
      followReply.current = false;
      const field = document.activeElement;
      if (field instanceof HTMLTextAreaElement && composer?.contains(field) && !composing &&
          field.selectionStart === field.selectionEnd && !window.getSelection()?.toString()) {
        field.blur();
      }
    }
    function begin(event: TouchEvent) {
      const finger = event.touches[0];
      start = mobile.matches && event.touches.length === 1 && history
        ? { x: finger.clientX, y: finger.clientY, scroll: history.scrollTop } : null;
    }
    function end() { start = null; }
    function move(event: TouchEvent) {
      if (!start || event.touches.length !== 1) return end();
      const finger = event.touches[0];
      const dy = finger.clientY - start.y;
      if (Math.abs(dy) < 12) return;
      if (dy > Math.abs(finger.clientX - start.x)) release();
      else end();
    }
    function track(event: Event) {
      // Window movement on iOS is viewport panning, not reader intent.
      if (!history || mobile.matches !== (event.currentTarget === history)) return;
      const target = mobile.matches ? history : document.documentElement;
      // Native scrolling may take over before another touchmove is sent.
      if (start && start.scroll - target.scrollTop >= 12) release();
      followReply.current = target.scrollHeight - target.clientHeight - target.scrollTop <= (mobile.matches ? 3 : 64);
    }
    // Never cancel a touch. The original swipe must keep its native momentum.
    const listeners = new AbortController();
    const passive = { signal: listeners.signal, passive: true };
    composer.addEventListener("compositionstart", () => { composing = true; }, passive);
    composer.addEventListener("compositionend", () => { composing = false; }, passive);
    history.addEventListener("touchstart", begin, passive);
    history.addEventListener("touchmove", move, passive);
    history.addEventListener("touchend", end, passive);
    history.addEventListener("touchcancel", end, passive);
    history.addEventListener("scroll", track, passive);
    window.addEventListener("scroll", track, passive);
    viewport?.addEventListener("scroll", fit, passive);
    viewport?.addEventListener("resize", fit, passive);
    window.addEventListener("resize", fit, passive);
    window.addEventListener("pageshow", fit, passive);
    fit();
    const observer = new ResizeObserver(() => {
      if (!mobile.matches) history.style.setProperty("--chat-composer-h", composer.offsetHeight + "px");
      if (followReply.current) scrollToLatest();
    });
    observer.observe(composer);
    if (mobile.matches) observer.observe(history);
    return () => {
      observer.disconnect();
      listeners.abort();
      shell.removeAttribute("data-chat-keyboard");
      shell.style.removeProperty("--chat-visible-top");
      shell.style.removeProperty("--chat-visible-h");
    };
  }, [scrollToLatest]);

  return { historyRef, composerRef, followReply, scrollToLatest };
}

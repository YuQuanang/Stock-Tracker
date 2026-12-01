"use client";

import { useEffect, useState } from "react";

const TEXT_INPUT_TYPES = new Set([
  "text",
  "search",
  "number",
  "password",
  "email",
  "tel",
  "url",
]);

function isTextEntryElement(el: Element | null): boolean {
  if (!el) {
    return false;
  }
  if (el instanceof HTMLTextAreaElement) {
    return !el.disabled && !el.readOnly;
  }
  if (el instanceof HTMLInputElement) {
    const inputType = (el.type || "text").toLowerCase();
    return TEXT_INPUT_TYPES.has(inputType) && !el.disabled && !el.readOnly;
  }
  return el instanceof HTMLElement && el.isContentEditable;
}

/**
 * Detects whether a mobile software keyboard is open on `< 768px` viewports:
 *  - Hides fixed bottom chrome immediately on editable focus (`pendingFocusOpen`)
 *    so `MobileTabBar` never rides up during the keyboard slide-in animation.
 *  - Tracks `visualViewport` / `innerHeight` compression (`> 120px`) while open,
 *    and immediately restores `false` when the user dismisses the Android keyboard
 *    with the system back/down chevron even if the `<input>` retains DOM focus.
 */
export function useVirtualKeyboardOpen(): boolean {
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    let baselineHeight = Math.max(
      window.visualViewport?.height ?? window.innerHeight,
      window.innerHeight,
    );
    let pendingFocusOpen = false;
    let focusSettleTimer: number | null = null;
    let blurTimer: number | null = null;

    function getViewportHeight(): number {
      return Math.min(
        window.visualViewport?.height ?? window.innerHeight,
        window.innerHeight,
      );
    }

    function computeState(): void {
      if (window.innerWidth >= 768) {
        setIsKeyboardOpen(false);
        return;
      }

      const currentHeight = getViewportHeight();
      if (currentHeight > baselineHeight) {
        baselineHeight = currentHeight;
      }

      const shrunkByViewport = baselineHeight - currentHeight > 120;
      if (shrunkByViewport && pendingFocusOpen) {
        pendingFocusOpen = false;
      }

      setIsKeyboardOpen(shrunkByViewport || pendingFocusOpen);
    }

    function handleFocusIn(event: FocusEvent): void {
      if (window.innerWidth >= 768) {
        return;
      }
      if (!isTextEntryElement(event.target as Element | null)) {
        return;
      }
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }
      if (focusSettleTimer !== null) {
        window.clearTimeout(focusSettleTimer);
      }

      pendingFocusOpen = true;
      computeState();

      // After 380ms the software keyboard (if any) has resized the viewport;
      // fall back purely to `shrunkByViewport` so dismissing the keyboard via
      // Android's chevron without blurring the input immediately restores UI.
      focusSettleTimer = window.setTimeout(() => {
        focusSettleTimer = null;
        pendingFocusOpen = false;
        computeState();
      }, 380);
    }

    function handleFocusOut(): void {
      if (focusSettleTimer !== null) {
        window.clearTimeout(focusSettleTimer);
        focusSettleTimer = null;
      }
      pendingFocusOpen = false;
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
      }
      blurTimer = window.setTimeout(() => {
        blurTimer = null;
        computeState();
      }, 100);
    }

    function handleOrientationChange(): void {
      window.setTimeout(() => {
        baselineHeight = getViewportHeight();
        computeState();
      }, 200);
    }

    const vv = window.visualViewport;
    vv?.addEventListener("resize", computeState);
    window.addEventListener("resize", computeState);
    window.addEventListener("orientationchange", handleOrientationChange);
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("focusout", handleFocusOut);

    return () => {
      if (focusSettleTimer !== null) {
        window.clearTimeout(focusSettleTimer);
      }
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
      }
      vv?.removeEventListener("resize", computeState);
      window.removeEventListener("resize", computeState);
      window.removeEventListener("orientationchange", handleOrientationChange);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("focusout", handleFocusOut);
    };
  }, []);

  return isKeyboardOpen;
}

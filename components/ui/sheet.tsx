"use client";

import { AnimatePresence, motion, useDragControls } from "framer-motion";
import { X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useVirtualKeyboardOpen } from "@/hooks/use-virtual-keyboard";
import { fadeExitQuick, fadeQuick, sheetDismiss, springSmooth } from "@/lib/motion";

interface SheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  maxWidthClass?: string;
  /* Use "modal" strictly for destructive confirmations; default is mobile bottom sheet / desktop side drawer. */
  variant?: "drawer" | "modal";
}

function subscribeDesktopViewport(onChange: () => void): () => void {
  const mql = window.matchMedia("(min-width: 640px)");
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

function getDesktopViewportSnapshot(): boolean {
  return window.matchMedia("(min-width: 640px)").matches;
}

function getServerDesktopViewportSnapshot(): boolean {
  return false;
}

function useIsDesktopViewport(): boolean {
  return useSyncExternalStore(
    subscribeDesktopViewport,
    getDesktopViewportSnapshot,
    getServerDesktopViewportSnapshot,
  );
}

export function Sheet({
  isOpen,
  onClose,
  title,
  description,
  children,
  maxWidthClass = "sm:max-w-[520px]",
  variant = "drawer",
}: SheetProps) {
  const dragControls = useDragControls();
  const bodyRef = useRef<HTMLDivElement>(null);
  const focusScrollTimerRef = useRef<number | null>(null);
  const isKeyboardOpen = useVirtualKeyboardOpen();
  const isDesktop = useIsDesktopViewport();
  const [isExpanded, setIsExpanded] = useState(false);
  const effectiveExpanded = isOpen && isExpanded;

  const isSideDrawer = variant === "drawer" && isDesktop;
  const isBottomSheet = variant === "drawer" && !isDesktop;

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape" && !event.defaultPrevented) {
        onClose();
      }
    }
    function handleBackRequest(event: Event): void {
      if (!event.defaultPrevented) {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("kestrel:back-request", handleBackRequest);
    return () => {
      if (focusScrollTimerRef.current !== null) {
        window.clearTimeout(focusScrollTimerRef.current);
        focusScrollTimerRef.current = null;
      }
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("kestrel:back-request", handleBackRequest);
    };
  }, [isOpen, onClose]);

  const panelMotion = isSideDrawer
    ? {
        initial: { x: "100%", y: 0, opacity: 0.96 },
        animate: { x: 0, y: 0, opacity: 1, transition: springSmooth },
        exit: { x: "100%", y: 0, opacity: 0.96, transition: sheetDismiss },
      }
    : isBottomSheet
      ? {
          initial: { x: 0, y: "100%", opacity: 0.98 },
          animate: { x: 0, y: 0, opacity: 1, transition: springSmooth },
          exit: { x: 0, y: "100%", opacity: 0.98, transition: sheetDismiss },
        }
      : {
          initial: { x: 0, y: 8, opacity: 0, scale: 0.94 },
          animate: { x: 0, y: 0, opacity: 1, scale: 1, transition: springSmooth },
          exit: { x: 0, y: 4, opacity: 0, scale: 0.96, transition: sheetDismiss },
        };

  const backdropAlignClass =
    variant === "modal"
      ? "items-center justify-center p-4"
      : "items-end justify-center sm:items-stretch sm:justify-end";

  const panelChromeClass =
    variant === "modal"
      ? `w-full max-w-md rounded-[var(--radius-card)] border border-line bg-surface shadow-raised max-h-[88dvh]`
      : `w-full ${maxWidthClass} rounded-t-[var(--radius-sheet)] border-t border-x border-line bg-surface shadow-raised sm:h-dvh sm:max-h-dvh sm:rounded-none sm:border-t-0 sm:border-r-0 sm:border-l ${
          isKeyboardOpen
            ? "max-h-[calc(100dvh-0.375rem)]"
            : effectiveExpanded
              ? "max-h-[94dvh]"
              : "max-h-[88dvh]"
        }`;

  const content = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          data-portal="true"
          className={`fixed inset-0 z-50 flex bg-scrim/75 ${backdropAlignClass}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: fadeQuick }}
          exit={{ opacity: 0, transition: fadeExitQuick }}
          onMouseDown={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            drag={isBottomSheet && !isKeyboardOpen ? "y" : false}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.12, bottom: 0.45 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 105 || info.velocity.y > 520) {
                setIsExpanded(false);
                onClose();
              } else if (info.offset.y < -60) {
                setIsExpanded(true);
              } else if (info.offset.y > 40 && effectiveExpanded) {
                setIsExpanded(false);
              }
            }}
            initial={panelMotion.initial}
            animate={panelMotion.animate}
            exit={panelMotion.exit}
            style={{ willChange: "transform, opacity" }}
            onMouseDown={(event) => event.stopPropagation()}
            className={`flex flex-col overflow-hidden ${panelChromeClass}`}
          >
            {variant === "drawer" && (
              <div
                aria-hidden="true"
                onPointerDown={(event) => {
                  if (!isKeyboardOpen) {
                    dragControls.start(event);
                  }
                }}
                className="flex shrink-0 cursor-grab touch-none justify-center pt-2.5 pb-1 sm:hidden"
              >
                <span className="h-1 w-9 rounded-full bg-ink-3/50" />
              </div>
            )}

            <div
              className={`flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 sm:px-6 sm:pt-5 sm:pb-4 ${
                isKeyboardOpen ? "pt-2 pb-2.5" : "pt-3 pb-3.5"
              }`}
            >
              <div className="min-w-0">
                <h2 className="text-balance text-[18px] font-semibold tracking-[-0.015em] text-ink">
                  {title}
                </h2>
                {description && !isKeyboardOpen && (
                  <p className="prose-measure mt-0.5 text-[12.5px] leading-[1.4] text-ink-2">
                    {description}
                  </p>
                )}
                {description && isKeyboardOpen && (
                  <p className="prose-measure mt-0.5 hidden text-[12.5px] leading-[1.4] text-ink-2 sm:block">
                    {description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="relative flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border border-line bg-surface-2 text-ink-2 transition-colors hover:bg-surface-hover hover:text-ink after:absolute after:-inset-1.5 after:content-[''] sm:h-8 sm:w-8 sm:after:hidden"
              >
                <X size={16} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>

            <div
              ref={bodyRef}
              onFocusCapture={(event) => {
                const target = event.target;
                if (
                  !(
                    target instanceof HTMLInputElement ||
                    target instanceof HTMLTextAreaElement ||
                    target instanceof HTMLSelectElement
                  )
                ) {
                  return;
                }
                if (focusScrollTimerRef.current !== null) {
                  window.clearTimeout(focusScrollTimerRef.current);
                }
                focusScrollTimerRef.current = window.setTimeout(() => {
                  focusScrollTimerRef.current = null;
                  const container = bodyRef.current;
                  if (!container) {
                    return;
                  }
                  const containerRect = container.getBoundingClientRect();
                  const targetRect = target.getBoundingClientRect();
                  const hasAutocomplete =
                    target.dataset.hasAutocomplete === "true";

                  if (hasAutocomplete) {
                    const desiredTopOffset = 28;
                    const deltaTop =
                      targetRect.top - (containerRect.top + desiredTopOffset);
                    if (Math.abs(deltaTop) > 12) {
                      container.scrollTo({
                        top: Math.max(0, container.scrollTop + deltaTop),
                        behavior: "smooth",
                      });
                    }
                    return;
                  }

                  const bottomClearance = 24;
                  const topClearance = 12;
                  if (targetRect.bottom + bottomClearance > containerRect.bottom) {
                    const delta =
                      targetRect.bottom + bottomClearance - containerRect.bottom;
                    container.scrollTo({
                      top: container.scrollTop + delta,
                      behavior: "smooth",
                    });
                  } else if (targetRect.top - topClearance < containerRect.top) {
                    const delta =
                      containerRect.top - (targetRect.top - topClearance);
                    container.scrollTo({
                      top: Math.max(0, container.scrollTop - delta),
                      behavior: "smooth",
                    });
                  }
                }, 200);
              }}
              className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-5"
            >
              {children}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  /* Portal to document.body so fixed overlays never get trapped inside transformed route containers. */
  if (typeof document === "undefined") {
    return null;
  }
  return createPortal(content, document.body);
}

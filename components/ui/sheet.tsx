"use client";

import { AnimatePresence, motion, useDragControls } from "framer-motion";
import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { useVirtualKeyboardOpen } from "@/hooks/use-virtual-keyboard";
import { fadeQuick, sheetDismiss, springSmooth } from "@/lib/motion";

interface SheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  maxWidthClass?: string;
}

/**
 * Apple HIG Sheet:
 *  - Mobile (< 640px): Bottom-anchored sheet (`rounded-t-[16px]`) with pull-down
 *    grabber, pinned header, container-scoped keyboard scroll (never scrolling
 *    `window`), and full dynamic viewport height adaptation when the software
 *    keyboard opens.
 *  - Desktop (>= 640px): Centered floating sheet (`rounded-[16px]`) with crisp
 *    hairline chrome and pinned header.
 */
export function Sheet({
  isOpen,
  onClose,
  title,
  description,
  children,
  maxWidthClass = "sm:max-w-[520px]",
}: SheetProps) {
  const dragControls = useDragControls();
  const bodyRef = useRef<HTMLDivElement>(null);
  const focusScrollTimerRef = useRef<number | null>(null);
  const isKeyboardOpen = useVirtualKeyboardOpen();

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

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0E1117]/80 sm:items-center sm:px-4 sm:py-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={fadeQuick}
          onMouseDown={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            drag={isKeyboardOpen ? false : "y"}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.04, bottom: 0.45 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 550) {
                onClose();
              }
            }}
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0, transition: springSmooth }}
            exit={{ opacity: 0, y: 20, transition: sheetDismiss }}
            style={{ willChange: "transform, opacity" }}
            onMouseDown={(event) => event.stopPropagation()}
            className={`flex w-full flex-col overflow-hidden rounded-t-[16px] border border-line bg-surface shadow-raised sm:max-h-[88dvh] sm:rounded-[16px] ${
              isKeyboardOpen ? "max-h-[calc(100dvh-0.375rem)]" : "max-h-[92dvh]"
            } ${maxWidthClass}`}
          >
            {/* Mobile grabber handle */}
            <div
              aria-hidden="true"
              onPointerDown={(event) => {
                if (!isKeyboardOpen) {
                  dragControls.start(event);
                }
              }}
              className="flex shrink-0 cursor-grab touch-none justify-center pt-2 pb-1 sm:hidden"
            >
              <span className="h-1 w-9 rounded-full bg-ink-3/50" />
            </div>

            {/* Pinned Sheet Header */}
            <div
              className={`flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 sm:pt-5 sm:pb-4 ${
                isKeyboardOpen ? "pt-2 pb-2.5" : "pt-3 pb-3.5"
              }`}
            >
              <div className="min-w-0">
                <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-ink">
                  {title}
                </h2>
                {description && !isKeyboardOpen && (
                  <p className="mt-0.5 text-[12px] leading-[1.35] text-ink-2">
                    {description}
                  </p>
                )}
                {description && isKeyboardOpen && (
                  <p className="mt-0.5 hidden text-[12px] leading-[1.35] text-ink-2 sm:block">
                    {description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-surface-2 text-ink-2 transition-colors hover:text-ink sm:h-8 sm:w-8"
              >
                <X size={16} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>

            {/* Scrollable Sheet Body — adjusts ONLY its own scrollTop on mobile focus */}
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
                    // Place autocomplete inputs near the top of the sheet body so
                    // live dropdown suggestions have ~180px of clear room below.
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
}

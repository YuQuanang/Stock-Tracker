"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { CircleHelp, Info } from "lucide-react";

interface MetricTooltipProps {
  label: string;
  explanation: string;
  variant?: "info" | "help";
}

/**
 * Accessible info popover explaining complex portfolio metrics (TWR, XIRR,
 * Sharpe, Beta, Alpha, Drawdown) in plain English without cluttering cards.
 * Supports hover on mouse pointers and reliable tap-to-toggle + viewport edge
 * clamping on Android / iOS touch screens.
 */
export function MetricTooltip({
  label,
  explanation,
  variant = "info",
}: MetricTooltipProps) {
  const [open, setOpen] = useState(false);
  const tooltipId = useId();
  const containerRef = useRef<HTMLDivElement>(null);

  const clampPopoverPosition = useCallback((node: HTMLDivElement | null) => {
    if (!node) {
      return;
    }
    node.style.transform = "translateX(-50%)";
    const rect = node.getBoundingClientRect();
    const margin = 12;
    let delta = 0;
    if (rect.left < margin) {
      delta = margin - rect.left;
    } else if (rect.right > window.innerWidth - margin) {
      delta = window.innerWidth - margin - rect.right;
    }
    if (Math.abs(delta) > 0.5) {
      node.style.transform = `translateX(calc(-50% + ${Math.round(delta)}px))`;
    }
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }

    function handleOutside(event: PointerEvent | KeyboardEvent) {
      if (event instanceof KeyboardEvent) {
        if (event.key === "Escape") {
          setOpen(false);
        }
        return;
      }
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("keydown", handleOutside);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("keydown", handleOutside);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        aria-label={`Explain ${label}`}
        aria-expanded={open}
        aria-controls={open ? tooltipId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") {
            setOpen(true);
          }
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") {
            setOpen(false);
          }
        }}
        className="relative inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[8px] text-ink-3 transition-colors after:absolute after:-inset-2.5 after:content-[''] sm:after:hidden hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {variant === "help" ? (
          <CircleHelp size={16} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Info size={16} strokeWidth={1.75} aria-hidden="true" />
        )}
      </button>

      {open && (
        <div
          ref={clampPopoverPosition}
          id={tooltipId}
          role="tooltip"
          className="absolute bottom-full left-1/2 z-40 mb-2 w-64 max-w-[calc(100vw-24px)] -translate-x-1/2 rounded-[12px] border border-line bg-surface-2 p-3 text-[12px] leading-[1.45] font-normal text-ink shadow-raised"
        >
          <p className="font-semibold text-ink">{label}</p>
          <p className="mt-0.5 text-ink-2">{explanation}</p>
        </div>
      )}
    </div>
  );
}

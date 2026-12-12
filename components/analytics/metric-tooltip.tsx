"use client";

import { AnimatePresence, motion } from "framer-motion";
import { CircleHelp, Info } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { menuEnter, menuExit } from "@/lib/motion";

interface MetricTooltipProps {
  label: string;
  explanation: string;
  variant?: "info" | "help";
}

export function MetricTooltip({
  label,
  explanation,
  variant = "info",
}: MetricTooltipProps) {
  const [hoverOpen, setHoverOpen] = useState(false);
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [offsetX, setOffsetX] = useState(0);
  const tooltipId = useId();
  const containerRef = useRef<HTMLDivElement>(null);

  const open = hoverOpen || pinnedOpen;

  const clampPopoverPosition = useCallback((node: HTMLDivElement | null) => {
    if (!node) {
      return;
    }
    const rect = node.getBoundingClientRect();
    const margin = 12;
    let delta = 0;
    if (rect.left < margin) {
      delta = margin - rect.left;
    } else if (rect.right > window.innerWidth - margin) {
      delta = window.innerWidth - margin - rect.right;
    }
    setOffsetX(Math.abs(delta) > 0.5 ? Math.round(delta) : 0);
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }

    function handleOutside(event: PointerEvent | KeyboardEvent) {
      if (event instanceof KeyboardEvent) {
        if (event.key === "Escape") {
          setHoverOpen(false);
          setPinnedOpen(false);
          setOffsetX(0);
        }
        return;
      }
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setHoverOpen(false);
        setPinnedOpen(false);
        setOffsetX(0);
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
        onClick={() => {
          setPinnedOpen((prev) => {
            const next = !prev;
            if (!next) {
              setHoverOpen(false);
              setOffsetX(0);
            }
            return next;
          });
        }}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") {
            setHoverOpen(true);
          }
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") {
            setHoverOpen(false);
            if (!pinnedOpen) {
              setOffsetX(0);
            }
          }
        }}
        className="relative inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[var(--radius-badge)] text-ink-3 transition-colors after:absolute after:-inset-3 after:content-[''] hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {variant === "help" ? (
          <CircleHelp size={16} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Info size={16} strokeWidth={1.75} aria-hidden="true" />
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            ref={clampPopoverPosition}
            id={tooltipId}
            role="tooltip"
            style={{
              transformOrigin: "bottom center",
              left: `calc(50% + ${offsetX}px)`,
            }}
            initial={{ opacity: 0, scale: 0.9, y: 4, x: "-50%" }}
            animate={{ opacity: 1, scale: 1, y: 0, x: "-50%", transition: menuEnter }}
            exit={{ opacity: 0, scale: 0.92, y: 3, x: "-50%", transition: menuExit }}
            className="absolute bottom-full z-40 mb-2 w-64 max-w-[calc(100vw-24px)] rounded-[var(--radius-inner)] border border-line bg-surface-2 p-3 text-[12px] leading-[1.5] font-normal text-ink shadow-raised"
          >
            <p className="font-semibold text-ink">{label}</p>
            <p className="mt-0.5 text-pretty text-ink-2">{explanation}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

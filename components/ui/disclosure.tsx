"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { EASE_IN, EASE_OUT, springSmooth } from "@/lib/motion";

interface DisclosureProps {
  label: string;
  summary?: string;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (nextOpen: boolean) => void;
  children: ReactNode;
  className?: string;
}

export function Disclosure({
  label,
  summary,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  children,
  className = "",
}: DisclosureProps) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = controlledOpen ?? internalOpen;
  const contentId = useId();

  function toggle(): void {
    const next = !isOpen;
    if (controlledOpen === undefined) {
      setInternalOpen(next);
    }
    onOpenChange?.(next);
  }

  return (
    <div
      className={`rounded-[var(--radius-inner)] border border-line bg-field-bg/60 ${className}`}
    >
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={contentId}
        onClick={toggle}
        className="flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-inner)] px-3.5 py-2.5 text-left transition-colors hover:bg-surface-2/60"
      >
        <span className="min-w-0">
          <span className="block text-[13px] font-medium text-ink">{label}</span>
          {summary && !isOpen && (
            <span className="mt-0.5 block truncate text-[12px] text-ink-3">
              {summary}
            </span>
          )}
        </span>
        <motion.span
          animate={{ rotate: isOpen ? 180 : 0 }}
          transition={springSmooth}
          className="flex h-6 w-6 shrink-0 items-center justify-center text-ink-2"
          aria-hidden="true"
        >
          <ChevronDown size={16} strokeWidth={1.9} />
        </motion.span>
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            id={contentId}
            initial={{ height: 0, opacity: 0 }}
            animate={{
              height: "auto",
              opacity: 1,
              transition: {
                height: { duration: 0.24, ease: EASE_OUT },
                opacity: { duration: 0.2, delay: 0.04, ease: EASE_OUT },
              },
            }}
            exit={{
              height: 0,
              opacity: 0,
              transition: {
                height: { duration: 0.17, ease: EASE_IN },
                opacity: { duration: 0.12, ease: EASE_IN },
              },
            }}
            className="overflow-hidden"
          >
            <div className="border-t border-line/70 px-3.5 py-3.5">
              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

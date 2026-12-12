"use client";

import { motion, useReducedMotion } from "framer-motion";
import { EASE_OUT } from "@/lib/motion";

interface AnimatedCheckboxProps {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}

export function AnimatedCheckbox({
  id,
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  className = "",
}: AnimatedCheckboxProps) {
  const prefersReduced = useReducedMotion();

  return (
    <button
      id={id}
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border transition-colors duration-150 after:absolute after:-inset-3 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50 ${
        checked
          ? "border-accent bg-accent text-accent-ink"
          : "border-line bg-field-bg text-transparent hover:border-ink-3"
      } ${className}`}
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 12 12"
        fill="none"
        aria-hidden="true"
        className="overflow-visible"
      >
        <motion.path
          d="M2.25 6.35L4.85 8.95L9.75 3.25"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={false}
          animate={{
            pathLength: checked ? 1 : 0,
            opacity: checked ? 1 : 0,
          }}
          transition={{
            duration: prefersReduced ? 0.01 : checked ? 0.2 : 0.13,
            ease: EASE_OUT,
          }}
        />
      </svg>
    </button>
  );
}

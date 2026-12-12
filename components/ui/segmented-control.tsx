"use client";

import { LayoutGroup, motion } from "framer-motion";
import { springSnappy } from "@/lib/motion";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  ariaLabel: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (nextValue: T) => void;
  layoutId: string;
  fullWidth?: boolean;
  size?: "sm" | "md";
}

export function SegmentedControl<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
  layoutId,
  fullWidth = false,
  size = "md",
}: SegmentedControlProps<T>) {
  const isSmall = size === "sm";
  /* Inner radius = outer (10px) - padding (3px) = 7px (or 2px padding -> 8px). */
  const trackPadding = isSmall ? "p-[2px]" : "p-[3px]";
  const thumbBorderRadius = isSmall ? 8 : 7;

  return (
    <LayoutGroup id={layoutId}>
      <div
        role="radiogroup"
        aria-label={ariaLabel}
        style={{
          backgroundColor: "var(--seg-track)",
          ...(fullWidth
            ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }
            : {}),
        }}
        className={
          fullWidth
            ? `grid w-full rounded-[var(--radius-control)] border border-line ${trackPadding}`
            : `no-scrollbar inline-flex max-w-full overflow-x-auto rounded-[var(--radius-control)] border border-line ${trackPadding}`
        }
      >
        {options.map((option) => {
          const isSelected = option.value === value;
          return (
            <motion.button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={isSelected}
              whileTap={{ scale: 0.97 }}
              transition={springSnappy}
              onClick={() => onChange(option.value)}
              className={`relative flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap font-medium tracking-[-0.01em] transition-colors duration-150 after:absolute after:-inset-y-2 after:inset-x-0 after:content-[''] sm:after:hidden ${
                isSmall
                  ? "num h-7 px-2 text-[11.5px] sm:px-2.5"
                  : "h-8.5 px-3 text-[13px]"
              } ${isSelected ? "text-ink" : "text-ink-2 hover:text-ink"}`}
            >
              {isSelected && (
                <motion.span
                  layoutId="seg-thumb"
                  layout
                  transition={springSnappy}
                  style={{
                    borderRadius: thumbBorderRadius,
                    backgroundColor: "var(--seg-thumb)",
                    borderColor: "var(--seg-thumb-border)",
                    boxShadow: "var(--seg-thumb-shadow)",
                  }}
                  className="pointer-events-none absolute inset-0 border"
                />
              )}
              <span className="relative z-10">{option.label}</span>
            </motion.button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}

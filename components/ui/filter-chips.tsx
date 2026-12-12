"use client";

import { motion } from "framer-motion";
import { springSnappy } from "@/lib/motion";

export interface FilterChipOption<T extends string = string> {
  value: T;
  label: string;
  count?: number;
}

interface FilterChipsProps<T extends string = string> {
  ariaLabel: string;
  options: readonly FilterChipOption<T>[];
  value: T;
  onChange: (nextValue: T) => void;
  className?: string;
}

export function FilterChips<T extends string = string>({
  ariaLabel,
  options,
  value,
  onChange,
  className = "",
}: FilterChipsProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`no-scrollbar flex flex-wrap items-center gap-1.5 ${className}`}
    >
      {options.map((option) => {
        const isSelected = option.value === value;
        return (
          <motion.button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isSelected}
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            onClick={() => onChange(option.value)}
            className={`relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[var(--radius-chip)] border px-3 text-[12.5px] font-medium whitespace-nowrap transition-colors duration-150 after:absolute after:-inset-y-1.5 after:-inset-x-0.5 after:content-[''] ${
              isSelected
                ? "border-accent/60 bg-accent/14 text-accent"
                : "border-line bg-field-bg text-ink-2 hover:border-ink-3/60 hover:text-ink"
            }`}
          >
            <span>{option.label}</span>
            {option.count !== undefined && (
              <span
                className={`num text-[11px] ${
                  isSelected ? "text-accent/85" : "text-ink-3"
                }`}
              >
                {option.count}
              </span>
            )}
          </motion.button>
        );
      })}
    </div>
  );
}

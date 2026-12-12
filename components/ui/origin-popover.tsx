"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { menuEnter, menuExit } from "@/lib/motion";

export type PopoverAlign = "start" | "end";
export type PopoverSide = "bottom" | "top";

interface FloatingCoords {
  top: number;
  left: number;
  minWidth: number;
  resolvedSide: PopoverSide;
}

interface OriginPopoverProps {
  open: boolean;
  onOpenChange: (nextOpen: boolean) => void;
  trigger: (props: {
    isOpen: boolean;
    toggle: () => void;
    ariaProps: {
      "aria-expanded": boolean;
      "aria-haspopup": "menu" | "listbox";
      "aria-controls": string | undefined;
    };
  }) => ReactNode;
  children: ReactNode;
  align?: PopoverAlign;
  side?: PopoverSide;
  role?: "menu" | "listbox";
  panelClassName?: string;
}

export function OriginPopover({
  open,
  onOpenChange,
  trigger,
  children,
  align = "start",
  side = "bottom",
  role = "menu",
  panelClassName = "",
}: OriginPopoverProps) {
  const triggerWrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const [coords, setCoords] = useState<FloatingCoords | null>(null);

  const updateCoords = useCallback(() => {
    const triggerEl = triggerWrapRef.current;
    if (!triggerEl) {
      return;
    }
    const rect = triggerEl.getBoundingClientRect();
    const minWidth = Math.max(180, Math.round(rect.width));
    const panelWidth = Math.max(minWidth, panelRef.current?.offsetWidth ?? minWidth);
    const panelHeight = panelRef.current?.offsetHeight ?? 200;
    const margin = 10;

    let resolvedSide: PopoverSide = side;
    if (
      side === "bottom" &&
      rect.bottom + 6 + panelHeight > window.innerHeight - margin &&
      rect.top - 6 - panelHeight > margin
    ) {
      resolvedSide = "top";
    }

    const rawLeft = align === "end" ? rect.right - panelWidth : rect.left;
    const clampedLeft = Math.max(
      margin,
      Math.min(rawLeft, window.innerWidth - panelWidth - margin),
    );
    const top =
      resolvedSide === "bottom"
        ? rect.bottom + 6
        : Math.max(margin, rect.top - 6 - panelHeight);

    setCoords({
      top: Math.round(top),
      left: Math.round(clampedLeft),
      minWidth,
      resolvedSide,
    });
  }, [align, side]);

  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    updateCoords();
    window.addEventListener("resize", updateCoords);
    window.addEventListener("scroll", updateCoords, true);
    return () => {
      window.removeEventListener("resize", updateCoords);
      window.removeEventListener("scroll", updateCoords, true);
    };
  }, [open, updateCoords]);

  useEffect(() => {
    if (!open) {
      return;
    }
    function handleOutside(event: PointerEvent): void {
      const target = event.target as Node;
      if (
        triggerWrapRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      onOpenChange(false);
    }
    function handleKeyDown(event: globalThis.KeyboardEvent): void {
      if (event.key === "Escape") {
        event.stopPropagation();
        onOpenChange(false);
      }
    }
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onOpenChange]);

  const resolvedSide = coords?.resolvedSide ?? side;
  const transformOrigin =
    resolvedSide === "bottom"
      ? align === "end"
        ? "top right"
        : "top left"
      : align === "end"
        ? "bottom right"
        : "bottom left";

  const floatingPanel =
    typeof document !== "undefined"
      ? createPortal(
          <AnimatePresence>
            {open && coords && (
              <motion.div
                ref={panelRef}
                id={panelId}
                role={role}
                data-portal="true"
                style={{
                  position: "fixed",
                  top: coords.top,
                  left: coords.left,
                  minWidth: coords.minWidth,
                  transformOrigin,
                }}
                initial={{
                  opacity: 0,
                  scale: 0.9,
                  y: resolvedSide === "bottom" ? -4 : 4,
                }}
                animate={{
                  opacity: 1,
                  scale: 1,
                  y: 0,
                  transition: menuEnter,
                }}
                exit={{
                  opacity: 0,
                  scale: 0.92,
                  y: resolvedSide === "bottom" ? -3 : 3,
                  transition: menuExit,
                }}
                className={`z-[60] overflow-hidden rounded-[var(--radius-inner)] border border-line bg-surface-2 p-1 shadow-raised ${panelClassName}`}
              >
                {children}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )
      : null;

  return (
    <div ref={triggerWrapRef} className="relative inline-block">
      {trigger({
        isOpen: open,
        toggle: () => onOpenChange(!open),
        ariaProps: {
          "aria-expanded": open,
          "aria-haspopup": role,
          "aria-controls": open ? panelId : undefined,
        },
      })}
      {floatingPanel}
    </div>
  );
}

export interface OriginSelectOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
}

interface OriginSelectProps<T extends string = string> {
  ariaLabel: string;
  value: T;
  options: readonly OriginSelectOption<T>[];
  onChange: (nextValue: T) => void;
  align?: PopoverAlign;
  className?: string;
  panelClassName?: string;
  disabled?: boolean;
}

export function OriginSelect<T extends string = string>({
  ariaLabel,
  value,
  options,
  onChange,
  align = "start",
  className = "",
  panelClassName = "",
  disabled = false,
}: OriginSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(() =>
    Math.max(0, options.findIndex((opt) => opt.value === value)),
  );

  const selected = options.find((opt) => opt.value === value) ?? options[0];

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (disabled) {
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        const idx = Math.max(0, options.findIndex((opt) => opt.value === value));
        setHighlighted(idx);
        setOpen(true);
        return;
      }
      setHighlighted((prev) =>
        event.key === "ArrowDown"
          ? Math.min(options.length - 1, prev + 1)
          : Math.max(0, prev - 1),
      );
    } else if (event.key === "Enter" || event.key === " ") {
      if (open && options[highlighted]) {
        event.preventDefault();
        onChange(options[highlighted].value);
        setOpen(false);
      }
    }
  }

  return (
    <OriginPopover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setHighlighted(
            Math.max(0, options.findIndex((opt) => opt.value === value)),
          );
        }
        setOpen(next);
      }}
      align={align}
      role="listbox"
      panelClassName={`no-scrollbar max-h-72 overflow-y-auto ${panelClassName}`}
      trigger={({ isOpen, toggle, ariaProps }) => (
        <button
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          onClick={toggle}
          onKeyDown={handleTriggerKeyDown}
          {...ariaProps}
          className={`field-input inline-flex cursor-pointer items-center justify-between gap-2 text-left text-[13.5px] font-medium ${className}`}
        >
          <span className="min-w-0 truncate">{selected?.label ?? ""}</span>
          <ChevronDown
            size={15}
            strokeWidth={1.9}
            aria-hidden="true"
            className={`shrink-0 text-ink-2 transition-transform duration-150 ${
              isOpen ? "rotate-180" : ""
            }`}
          />
        </button>
      )}
    >
      {options.map((option, index) => {
        const isSelected = option.value === value;
        const isHighlighted = index === highlighted;
        return (
          <button
            key={option.value}
            type="button"
            role="option"
            aria-selected={isSelected}
            onMouseEnter={() => setHighlighted(index)}
            onClick={() => {
              onChange(option.value);
              setOpen(false);
            }}
            className={`flex min-h-[40px] w-full cursor-pointer items-center justify-between gap-2.5 rounded-[var(--radius-badge)] px-2.5 py-2 text-left text-[13px] transition-colors ${
              isSelected
                ? "bg-surface-hover font-medium text-ink"
                : isHighlighted
                  ? "bg-surface-hover/65 text-ink"
                  : "text-ink-2 hover:bg-surface-hover/65 hover:text-ink"
            }`}
          >
            <span className="min-w-0">
              <span className="block truncate">{option.label}</span>
              {option.hint && (
                <span className="block truncate text-[11.5px] text-ink-3">
                  {option.hint}
                </span>
              )}
            </span>
            {isSelected && (
              <Check
                size={14}
                strokeWidth={2.2}
                className="shrink-0 text-accent"
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </OriginPopover>
  );
}

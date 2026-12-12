"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toastEnter, toastExit } from "@/lib/motion";

export type ToastTone = "success" | "error" | "info";

export interface ToastInput {
  message: string;
  tone?: ToastTone;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastItem extends ToastInput {
  id: number;
  tone: ToastTone;
}

interface ToastContextValue {
  push: (input: ToastInput) => number;
  success: (message: string, options?: Omit<ToastInput, "message" | "tone">) => number;
  error: (message: string, options?: Omit<ToastInput, "message" | "tone">) => number;
  info: (message: string, options?: Omit<ToastInput, "message" | "tone">) => number;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const NOOP_TOAST: ToastContextValue = {
  push: () => 0,
  success: () => 0,
  error: () => 0,
  info: () => 0,
  dismiss: () => {},
};

export function useToast(): ToastContextValue {
  return useContext(ToastContext) ?? NOOP_TOAST;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, number>>(new Map());

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    (input: ToastInput): number => {
      const id = nextIdRef.current++;
      const tone: ToastTone = input.tone ?? "info";
      const durationMs = input.durationMs ?? (tone === "error" ? 4800 : 3200);

      setItems((prev) => [...prev.slice(-2), { ...input, id, tone }]);

      if (durationMs > 0 && typeof window !== "undefined") {
        const timer = window.setTimeout(() => {
          timersRef.current.delete(id);
          setItems((prev) => prev.filter((item) => item.id !== id));
        }, durationMs);
        timersRef.current.set(id, timer);
      }

      return id;
    },
    [],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({
      push,
      success: (message, options) => push({ ...options, message, tone: "success" }),
      error: (message, options) => push({ ...options, message, tone: "error" }),
      info: (message, options) => push({ ...options, message, tone: "info" }),
      dismiss,
    }),
    [push, dismiss],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[65] flex flex-col items-center gap-2 md:inset-x-auto md:right-6 md:bottom-6 md:items-end"
      >
        <AnimatePresence mode="popLayout">
          {items.map((item) => {
            const Icon =
              item.tone === "success"
                ? CheckCircle2
                : item.tone === "error"
                  ? AlertCircle
                  : Info;
            const iconColor =
              item.tone === "success"
                ? "text-gain"
                : item.tone === "error"
                  ? "text-loss"
                  : "text-accent";
            const borderColor =
              item.tone === "error"
                ? "border-loss/40"
                : item.tone === "success"
                  ? "border-gain/35"
                  : "border-line";

            return (
              <motion.div
                key={item.id}
                layout
                role={item.tone === "error" ? "alert" : "status"}
                initial={{ opacity: 0, y: 12, scale: 0.96, filter: "blur(4px)" }}
                animate={{
                  opacity: 1,
                  y: 0,
                  scale: 1,
                  filter: "blur(0px)",
                  transition: toastEnter,
                }}
                exit={{
                  opacity: 0,
                  y: 8,
                  scale: 0.96,
                  filter: "blur(3px)",
                  transition: toastExit,
                }}
                className={`pointer-events-auto flex w-full max-w-sm items-center gap-2.5 rounded-[var(--radius-inner)] border ${borderColor} bg-surface-2 py-2.5 pl-3.5 pr-2 text-[13px] font-medium text-ink shadow-raised`}
              >
                <Icon
                  size={16}
                  strokeWidth={2}
                  className={`shrink-0 ${iconColor}`}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 leading-snug text-pretty">
                  {item.message}
                </span>
                {item.actionLabel && item.onAction && (
                  <button
                    type="button"
                    onClick={() => {
                      item.onAction?.();
                      dismiss(item.id);
                    }}
                    className="relative shrink-0 cursor-pointer rounded-[var(--radius-badge)] px-2.5 py-1 text-[12px] font-semibold text-accent transition-colors hover:bg-surface-hover after:absolute after:-inset-2 after:content-['']"
                  >
                    {item.actionLabel}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  aria-label="Dismiss notification"
                  className="relative flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-badge)] text-ink-3 transition-colors hover:bg-surface-hover hover:text-ink after:absolute after:-inset-2 after:content-['']"
                >
                  <X size={14} strokeWidth={2} aria-hidden="true" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

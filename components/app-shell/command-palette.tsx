"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Clock, CornerDownLeft, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { NAV_ITEMS } from "@/components/app-shell/nav-items";
import { fadeExitQuick, fadeQuick, menuEnter, menuExit } from "@/lib/motion";

const RECENT_JUMPS_KEY = "kestrel-recent-jumps";
const MAX_RECENT = 3;

function readRecentHrefs(): string[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(RECENT_JUMPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function recordRecentHref(href: string): string[] {
  const next = [href, ...readRecentHrefs().filter((item) => item !== href)].slice(
    0,
    MAX_RECENT,
  );
  try {
    window.localStorage.setItem(RECENT_JUMPS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
}

export function CommandPalette({ isOpen, onClose }: CommandPaletteProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [recentHrefs, setRecentHrefs] = useState<string[]>(() =>
    readRecentHrefs(),
  );

  const orderedItems = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle !== "") {
      return NAV_ITEMS.filter((item) =>
        `${item.label} ${item.keywords}`.toLowerCase().includes(needle),
      ).map((item) => ({ ...item, isRecent: false }));
    }

    const recentSet = new Set(recentHrefs);
    const recentItems = recentHrefs
      .map((href) => NAV_ITEMS.find((item) => item.href === href))
      .filter((item): item is (typeof NAV_ITEMS)[number] => Boolean(item))
      .map((item) => ({ ...item, isRecent: true }));
    const restItems = NAV_ITEMS.filter((item) => !recentSet.has(item.href)).map(
      (item) => ({ ...item, isRecent: false }),
    );
    return [...recentItems, ...restItems];
  }, [query, recentHrefs]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    inputRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  function close(): void {
    setQuery("");
    setHighlightedIndex(0);
    onClose();
  }

  function goTo(href: string): void {
    setRecentHrefs(recordRecentHref(href));
    close();
    router.push(href);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightedIndex((index) => Math.min(index + 1, orderedItems.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightedIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Home") {
      event.preventDefault();
      setHighlightedIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setHighlightedIndex(Math.max(orderedItems.length - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const chosen = orderedItems[highlightedIndex];
      if (chosen !== undefined) {
        goTo(chosen.href);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  }

  const showSectionLabels = query.trim() === "" && recentHrefs.length > 0;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="fixed inset-0 z-50 flex items-start justify-center bg-scrim/75 px-4 pt-[max(12vh,calc(env(safe-area-inset-top)+1rem))]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: fadeQuick }}
          exit={{ opacity: 0, transition: fadeExitQuick }}
          onMouseDown={close}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Quick navigation"
            style={{ transformOrigin: "top center" }}
            className="w-full max-w-lg overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-raised"
            initial={{ opacity: 0, y: -6, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: menuEnter }}
            exit={{ opacity: 0, y: -4, scale: 0.95, transition: menuExit }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-line px-4">
              <Search size={18} strokeWidth={1.75} className="text-ink-2" aria-hidden="true" />
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setHighlightedIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder="Jump to a screen…"
                role="combobox"
                aria-expanded="true"
                aria-autocomplete="list"
                aria-controls="command-palette-list"
                aria-activedescendant={
                  orderedItems[highlightedIndex]
                    ? `command-option-${highlightedIndex}`
                    : undefined
                }
                className="h-12 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-3"
              />
            </div>

            <ul id="command-palette-list" role="listbox" className="no-scrollbar max-h-80 overflow-y-auto p-2">
              {orderedItems.length === 0 && (
                <li className="px-3 py-6 text-center text-[14px] text-ink-2">
                  Nothing matches &ldquo;{query}&rdquo;. Try Holdings, Watchlist, or Benchmarks.
                </li>
              )}
              {orderedItems.map(({ href, label, Icon, isRecent }, index) => {
                const isHighlighted = index === highlightedIndex;
                const prev = orderedItems[index - 1];
                const isRecentHeader = showSectionLabels && index === 0 && isRecent;
                const isAllPagesHeader =
                  showSectionLabels && !isRecent && (index === 0 || prev?.isRecent);

                return (
                  <li key={href}>
                    {isRecentHeader && (
                      <div className="label-caps flex items-center gap-1.5 px-3 pt-1 pb-1.5">
                        <Clock size={11} strokeWidth={2} aria-hidden="true" />
                        <span>Recent</span>
                      </div>
                    )}
                    {isAllPagesHeader && (
                      <div className="label-caps px-3 pt-2.5 pb-1.5">
                        All screens
                      </div>
                    )}
                    <button
                      type="button"
                      id={`command-option-${index}`}
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseEnter={() => {
                        setHighlightedIndex(index);
                        router.prefetch(href);
                      }}
                      onPointerDown={() => router.prefetch(href)}
                      onClick={() => goTo(href)}
                      className={`flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-[var(--radius-control)] px-3 text-left text-[14px] transition-colors sm:h-10 ${
                        isHighlighted ? "bg-surface-2 text-ink" : "text-ink-2"
                      }`}
                    >
                      <Icon
                        size={19}
                        strokeWidth={1.75}
                        className={isHighlighted ? "text-accent" : "text-ink-2"}
                        aria-hidden="true"
                      />
                      <span className="flex-1 font-medium">{label}</span>
                      {isHighlighted && (
                        <CornerDownLeft size={15} className="text-ink-2" aria-hidden="true" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

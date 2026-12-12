"use client";

import Link, { type LinkProps } from "next/link";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import {
  useContext,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

export function stockTransitionId(symbol: string): string {
  return `stock-${symbol.toLowerCase().replace(/[^a-z0-9]/g, "-")}`;
}

let activeSharedTransitionId: string | null = null;

export function getActiveSharedTransitionId(): string | null {
  return activeSharedTransitionId;
}

export function setActiveSharedTransitionId(id: string | null): void {
  activeSharedTransitionId = id;
}

interface SharedLinkProps
  extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">,
    Pick<LinkProps, "href" | "replace" | "scroll"> {
  children: ReactNode;
  transitionKey?: string;
}

/* Prefetches on press-down/hover and uses View Transitions API when supported. */
export function SharedLink({
  href,
  replace,
  scroll,
  transitionKey,
  onClick,
  onMouseEnter,
  onPointerDown,
  style,
  children,
  ...rest
}: SharedLinkProps) {
  /* Reading AppRouterContext directly keeps static SSR/unit tests safe without a mounted router. */
  const router = useContext(AppRouterContext);
  const hrefString = typeof href === "string" ? href : href.pathname ?? "";

  function prefetchNow(): void {
    if (router && hrefString) {
      router.prefetch(hrefString);
    }
  }

  function handleMouseEnter(event: MouseEvent<HTMLAnchorElement>): void {
    prefetchNow();
    onMouseEnter?.(event);
  }

  function handlePointerDown(event: PointerEvent<HTMLAnchorElement>): void {
    prefetchNow();
    onPointerDown?.(event);
  }

  function handleClick(event: MouseEvent<HTMLAnchorElement>): void {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0 ||
      !router ||
      !hrefString
    ) {
      return;
    }

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const startViewTransition =
      typeof document.startViewTransition === "function"
        ? document.startViewTransition.bind(document)
        : null;

    if (!prefersReduced && startViewTransition) {
      event.preventDefault();
      const targetEl = event.currentTarget;
      const vtName = transitionKey ?? null;
      if (vtName) {
        activeSharedTransitionId = vtName;
        targetEl.style.viewTransitionName = vtName;
      }
      const transition = startViewTransition(() => {
        if (replace) {
          router.replace(hrefString, { scroll });
        } else {
          router.push(hrefString, { scroll });
        }
      });
      void transition.finished.finally(() => {
        targetEl.style.viewTransitionName = "";
        window.setTimeout(() => {
          if (activeSharedTransitionId === vtName) {
            activeSharedTransitionId = null;
          }
        }, 350);
      });
    }
  }

  return (
    <Link
      href={href}
      replace={replace}
      scroll={scroll}
      onMouseEnter={handleMouseEnter}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      style={style}
      {...rest}
    >
      {children}
    </Link>
  );
}

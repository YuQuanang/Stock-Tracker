"use client";

import type { ButtonHTMLAttributes } from "react";
import {
  getButtonClasses,
  type ButtonShape,
  type ButtonSize,
  type ButtonVariant,
} from "@/components/ui/button-styles";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  shape?: ButtonShape;
}

/**
 * Tactile button using GPU-composited `active:scale-[0.98]` feedback so press
 * animations stay 120Hz-smooth with zero per-button JS motion overhead.
 */
export function Button({
  variant = "primary",
  size = "md",
  shape = "rounded",
  className = "",
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={getButtonClasses(variant, className, size, shape)}
      {...rest}
    />
  );
}

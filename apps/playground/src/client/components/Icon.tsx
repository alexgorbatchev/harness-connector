import type { LucideIcon } from "lucide-react";

import { cn } from "../lib/cn";

export type IconSize = "xs" | "sm" | "md" | "lg";
export type IconTone = "inherit" | "muted" | "primary" | "success" | "warning" | "danger";

type IconProps = {
  icon: LucideIcon;
  size: IconSize;
  tone?: IconTone;
  isSpinning?: boolean;
  isRotated?: boolean;
  isFilled?: boolean;
  /** Accessible name; icons without one are decorative. */
  label?: string;
};

const PIXELS: Record<IconSize, number> = { xs: 12, sm: 14, md: 16, lg: 20 };

const TONES: Record<IconTone, string> = {
  inherit: "",
  muted: "text-muted-foreground",
  primary: "text-primary",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

export function Icon({ icon: Glyph, size, tone = "inherit", isSpinning, isRotated, isFilled, label }: IconProps) {
  return (
    <span
      data-testid="Icon"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(
        "inline-flex shrink-0 items-center justify-center transition-transform",
        TONES[tone],
        isSpinning ? "animate-spin" : "",
        isRotated ? "rotate-90" : "",
      )}
    >
      <Glyph size={PIXELS[size]} fill={isFilled ? "currentColor" : "none"} />
    </span>
  );
}

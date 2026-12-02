import { cn } from "@/lib/utils";

/**
 * Shared class recipes for buttons and links, so every chapter, the palette
 * and the footer use the same shapes. Small radii, hairlines, and the signal
 * orange only on the primary action.
 */
export type ButtonVariant = "primary" | "secondary" | "quiet";

export function buttonClass(variant: ButtonVariant = "secondary", className?: string): string {
  return cn(
    "group inline-flex h-10 items-center gap-2.5 rounded-xs px-4 text-sm font-medium whitespace-nowrap",
    "transition-colors duration-200 ease-out disabled:cursor-not-allowed disabled:opacity-50",
    variant === "primary" && "bg-signal text-night hover:bg-[#ff7440]",
    variant === "secondary" && "border border-rule-strong bg-night/60 text-paper hover:border-mist hover:bg-panel",
    variant === "quiet" && "px-0 text-mist hover:text-paper",
    className,
  );
}

/** Underlined text link in running copy. */
export const textLinkClass =
  "text-paper underline decoration-rule-strong underline-offset-[0.22em] transition-colors hover:decoration-signal";

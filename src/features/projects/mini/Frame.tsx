import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The instrument panel every mini visual sits in: a label strip, the live
 * graphic and a footer strip. Text is HTML at fixed sizes, so it stays legible
 * when the panel is small; only the graphics scale. The whole panel is one
 * image to assistive tech, described by `description`.
 */
export function VizFrame({
  title,
  tag,
  footer,
  description,
  className,
  children,
}: {
  title: ReactNode;
  /** Right side of the label strip, e.g. "SIM". */
  tag?: ReactNode;
  footer?: ReactNode;
  description: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="img"
      aria-label={description}
      className={cn(
        "@container relative flex aspect-[4/3] w-full flex-col overflow-hidden rounded-sm border border-rule bg-panel text-paper",
        className,
      )}
    >
      <div aria-hidden="true" className="flex items-center justify-between gap-3 border-b border-rule px-3 py-2">
        <span className="label min-w-0 truncate text-mist">{title}</span>
        {tag ? <span className="label shrink-0 text-ash">{tag}</span> : null}
      </div>
      <div aria-hidden="true" className="relative min-h-0 flex-1">
        {children}
      </div>
      {footer ? (
        <div
          aria-hidden="true"
          className="label flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-rule px-3 py-2 text-ash"
        >
          {footer}
        </div>
      ) : null}
    </div>
  );
}

/** A small status lamp with its word, for footers: OK, HELD, STALE. */
export function StatusChip({ tone, children }: { tone: "p0" | "p1" | "p2" | "ash"; children: ReactNode }) {
  const color = { p0: "bg-p0", p1: "bg-p1", p2: "bg-p2", ash: "bg-ash" }[tone];
  const text = { p0: "text-p0", p1: "text-p1", p2: "text-p2", ash: "text-ash" }[tone];
  return (
    <span className={cn("inline-flex items-center gap-1.5", text)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", color)} />
      {children}
    </span>
  );
}

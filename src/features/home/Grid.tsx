import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The home's 12-column grid (4 columns on phones). On large screens the left
 * gutters match the site header.
 */
export function Grid({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        "grid grid-cols-4 gap-x-4 px-5 sm:px-8 md:grid-cols-12 md:gap-x-6 md:px-10",
        "lg:px-12",
        className,
      )}
    >
      {children}
    </div>
  );
}

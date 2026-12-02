import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { SCREEN_SIZE, type ProjectScreenName } from "./sizes";

/**
 * A garage monitor's content box at the screen's design size from the scene
 * contract (docs/HANDOFF.md 6.4, mirrored in ./sizes). Fixed pixels: it never
 * reads the window, and the scene scales it onto the mesh.
 */
export function ScreenSurface({
  name,
  label,
  className,
  style,
  children,
}: {
  name: ProjectScreenName;
  label: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const { width, height } = SCREEN_SIZE[name];
  return (
    <div
      role="img"
      aria-label={label}
      data-screen={name}
      className={cn("relative shrink-0 overflow-hidden text-left select-none", className)}
      style={{ width, height, ...style }}
    >
      <div aria-hidden="true" className="contents">
        {children}
      </div>
    </div>
  );
}

"use client";

import { useSyncExternalStore } from "react";

const noop = () => () => {};

function isApple(): boolean {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform ?? nav.platform ?? "";
  return /mac|iphone|ipad|ipod/i.test(platform) || /mac os x|iphone|ipad/i.test(nav.userAgent);
}

/** "⌘K" on Apple devices, "Ctrl K" elsewhere. The server renders "⌘K". */
export function usePaletteShortcut(): string {
  return useSyncExternalStore(
    noop,
    () => (isApple() ? "⌘K" : "Ctrl K"),
    () => "⌘K",
  );
}

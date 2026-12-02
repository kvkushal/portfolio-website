"use client";

import { useEffect } from "react";
import { track } from "@/lib/telemetry";

/** Records the first interaction with each lab tool (sections with id "tool-*"). */
export function LabTelemetry() {
  useEffect(() => {
    const seen = new Set<string>();
    const onUse = (e: Event) => {
      const tool = (e.target as Element | null)?.closest?.('section[id^="tool-"]')?.id;
      if (!tool || seen.has(tool)) return;
      seen.add(tool);
      track("lab_tool", { tool: tool.slice(5) });
    };
    document.addEventListener("pointerdown", onUse, { capture: true });
    document.addEventListener("keydown", onUse, { capture: true });
    return () => {
      document.removeEventListener("pointerdown", onUse, { capture: true });
      document.removeEventListener("keydown", onUse, { capture: true });
    };
  }, []);
  return null;
}

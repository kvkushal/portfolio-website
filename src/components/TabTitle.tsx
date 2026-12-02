"use client";

import { useEffect } from "react";
import { profile } from "@/content/profile";

/** What the tab says while it is in the background, after HALO's "link lost" alert. */
export const LINK_LOST_TITLE = `LINK LOST · ${profile.name}`;

/**
 * Swaps document.title to "LINK LOST · Kushal KV" while the tab is hidden and
 * puts the page's own title back when the visitor returns. If the title
 * changed in the meantime (a navigation), the new one is kept.
 */
export function TabTitle() {
  useEffect(() => {
    let saved: string | null = null;
    const onVisibility = () => {
      if (document.hidden) {
        if (document.title !== LINK_LOST_TITLE) {
          saved = document.title;
          document.title = LINK_LOST_TITLE;
        }
      } else if (saved !== null) {
        if (document.title === LINK_LOST_TITLE) document.title = saved;
        saved = null;
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (saved !== null && document.title === LINK_LOST_TITLE) document.title = saved;
    };
  }, []);
  return null;
}

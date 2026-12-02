/**
 * The visitor's sound preference, kept in localStorage under "kv-sound" as
 * "on" or "off". Written only when the visitor toggles sound themselves.
 */

export const SOUND_PREF_KEY = "kv-sound";
export type SoundPref = "on" | "off";

type Reader = Pick<Storage, "getItem">;
type Writer = Pick<Storage, "setItem">;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    // storage disabled (some private modes)
    return null;
  }
}

export function readSoundPref(store: Reader | null = storage()): SoundPref | null {
  try {
    const v = store?.getItem(SOUND_PREF_KEY);
    return v === "on" || v === "off" ? v : null;
  } catch {
    return null;
  }
}

export function writeSoundPref(on: boolean, store: Writer | null = storage()): void {
  try {
    store?.setItem(SOUND_PREF_KEY, on ? "on" : "off");
  } catch {
    // full or blocked: the setting lasts for this page only
  }
}

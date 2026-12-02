import { describe, expect, it } from "vitest";
import { readSoundPref, SOUND_PREF_KEY, writeSoundPref } from "../prefs";

function memory() {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
}

describe("sound preference", () => {
  it("is stored under kv-sound as on or off", () => {
    const s = memory();
    writeSoundPref(true, s);
    expect(s.m.get(SOUND_PREF_KEY)).toBe("on");
    expect(readSoundPref(s)).toBe("on");
    writeSoundPref(false, s);
    expect(readSoundPref(s)).toBe("off");
  });

  it("reads nothing from an empty or odd value", () => {
    const s = memory();
    expect(readSoundPref(s)).toBeNull();
    s.m.set(SOUND_PREF_KEY, "true");
    expect(readSoundPref(s)).toBeNull();
  });

  it("survives storage that throws or does not exist", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(readSoundPref(broken)).toBeNull();
    expect(() => writeSoundPref(true, broken)).not.toThrow();
    expect(readSoundPref(null)).toBeNull();
  });
});

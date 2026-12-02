import { describe, expect, it } from "vitest";
import { findSources, MAX_SOURCES } from "./sources";

describe("findSources", () => {
  it("finds the chapter an answer is about", () => {
    expect(findSources("369.7 ms. That's the 62-byte LoRa packet.")).toEqual(["halo"]);
    expect(findSources("19 rules fold 57 phoneme symbols into 39 classes.")).toEqual(["g2p"]);
    expect(findSources("Kushal KV is a software engineer who works on ML and backends.")).toEqual(["hero"]);
  });

  it("orders links by first mention and caps them", () => {
    expect(findSources("At Samsung the team trained a G2P model; at Amazon he built a feedback feature.")).toEqual([
      "experience",
      "g2p",
    ]);
    const many = findSources("HALO, then G2P, then DetectAI, then ScamShield.");
    expect(many).toEqual(["halo", "g2p", "detectai"]);
    expect(many).toHaveLength(MAX_SOURCES);
  });

  it("puts action targets first and drops duplicates", () => {
    expect(findSources("Running the fall scenario on the HALO command center.", ["halo"])).toEqual(["halo"]);
    expect(findSources("Opening the resume.", ["radio", "boot"])).toEqual(["radio"]);
  });

  it("matches whole words only", () => {
    expect(findSources("He kept the internal tools out of it.")).toEqual([]);
    expect(findSources("A halogen lamp.")).toEqual([]);
    expect(findSources("He was a software development engineer intern.")).toEqual(["experience"]);
  });

  it("finds terms in a reply written in Hindi", () => {
    expect(findSources("HALO एक पहनने वाला डिवाइस है, जो LoRa पर डेटा भेजता है।")).toEqual(["halo"]);
  });

  it("does not link the old name entry to the hero", () => {
    expect(findSources("The entry is from Wiktionary.")).toEqual([]);
  });

  it("returns nothing for off-topic replies", () => {
    expect(findSources("That's outside what I cover.")).toEqual([]);
  });
});

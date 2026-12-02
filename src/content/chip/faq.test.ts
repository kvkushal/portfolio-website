import { describe, expect, it } from "vitest";
import { toRadioAction } from "@/features/radio/protocol";
import { chapters } from "../chapters";
import { experience } from "../experience";
import { profile } from "../profile";
import { projects } from "../projects";
import { CHAPTER_IDS, type ChapterId } from "../types";
import { FAQ, faqById, faqFor } from "./faq";

const entries = Object.values(FAQ).flat();
const corpus = JSON.stringify({ profile, experience, projects, chapters });

describe("FAQ", () => {
  it("has three questions for every chapter except the boot screen", () => {
    for (const id of CHAPTER_IDS) {
      if (id === "boot") continue;
      expect(FAQ[id]).toHaveLength(3);
    }
    expect(faqFor("boot")).toBe(FAQ.hero);
  });

  it("uses unique ids", () => {
    expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
    expect(Object.keys(faqById)).toHaveLength(entries.length);
  });

  it("keeps answers short enough to send back as history", () => {
    for (const e of entries) {
      expect(e.answer.length, e.id).toBeLessThanOrEqual(600);
      expect(e.question.length, e.id).toBeLessThanOrEqual(60);
    }
  });

  it("links every answer to a real chapter", () => {
    for (const e of entries) {
      expect(e.sources.length, e.id).toBeGreaterThan(0);
      for (const id of e.sources) expect(CHAPTER_IDS, e.id).toContain(id);
    }
  });

  it("only uses valid page actions", () => {
    for (const e of entries) if (e.action) expect(toRadioAction(e.action.name, e.action.args), e.id).toEqual(e.action);
  });

  it("only quotes numbers that appear in the content files", () => {
    for (const e of entries) {
      for (const number of e.answer.match(/\d[\d,.]*\d|\d/g) ?? []) {
        expect(corpus, `${e.id}: ${number}`).toContain(number);
      }
    }
  });

  it("never gives a phone number and keeps to plain punctuation", () => {
    for (const e of entries) {
      expect(e.answer, e.id).not.toMatch(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/);
      expect(e.answer, e.id).not.toMatch(/[—–“”‘’]/);
      expect(e.answer, e.id).not.toMatch(/\*\*|#|`/);
    }
  });

  it("quotes the contact details from the profile", () => {
    expect(FAQ.radio[0].answer).toContain(profile.email);
  });

  it("never says who built which part of a team project", () => {
    const teamProjects: readonly ChapterId[] = ["halo", "g2p", "detectai", "hls-monitor"];
    for (const e of entries.filter((entry) => entry.sources.some((id) => teamProjects.includes(id)))) {
      const text = `${e.question} ${e.answer}`;
      expect(text, e.id).not.toMatch(
        /\b(Kushal|Hemanth Raj|Rohan R|he)( KV| MV)?( also)? (built|wrote|owned|led|designed|developed|trained|scored|chose|used|handled) (the|its|HALO's|a|\d)\b/i,
      );
      expect(text, e.id).not.toMatch(/\b(Kushal's|his) (part|role|share)\b|\bon (hardware|firmware)\b/i);
    }
  });

  it("keeps the hero in English, with no dictionary entry", () => {
    for (const e of FAQ.hero) {
      expect(`${e.question} ${e.answer}`, e.id).not.toMatch(/\p{Script=Devanagari}|wiktionary/iu);
    }
  });
});

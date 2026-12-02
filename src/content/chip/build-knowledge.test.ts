import { describe, expect, it } from "vitest";
import { experience } from "../experience";
import { profile } from "../profile";
import { projects } from "../projects";
import { buildKnowledge, isFirstPerson, OWN_WORDS, siteCopy, TEAM_RULE, VOICE_NOTE } from "./build-knowledge";

const knowledge = buildKnowledge();

describe("buildKnowledge", () => {
  it("includes every project with its chip notes", () => {
    for (const project of projects) {
      expect(knowledge).toContain(`[id: ${project.slug}]`);
      for (const note of project.chipNotes) expect(knowledge).toContain(note);
      for (const metric of project.metrics) expect(knowledge).toContain(metric.value);
    }
  });

  it("includes every resume bullet word for word", () => {
    for (const item of experience) for (const bullet of item.bullets) expect(knowledge).toContain(bullet);
  });

  it("introduces Kushal with the profile's name, role, intro and hero numbers", () => {
    expect(knowledge).toContain(`## ${profile.name}`);
    expect(knowledge).toContain(profile.role);
    expect(knowledge).toContain(profile.intro);
    for (const stat of profile.heroStats) expect(knowledge).toContain(`${stat.label}: ${stat.value}`);
    expect(knowledge).not.toMatch(/कुशल|wiktionary|firmware engineer/i);
  });

  it("marks team projects as team work and has no role lines", () => {
    for (const project of projects) {
      if (project.team) expect(knowledge).toContain(`Team: ${siteCopy(project.team.note)} ${TEAM_RULE}`);
    }
    expect(knowledge).not.toMatch(/Kushal's part|Kushal (built|wrote|owned|led)|(Rohan R|Hemanth Raj MV) built/);
    expect(knowledge).not.toMatch(/\bI (built|wrote|owned|led)\b|\bmy (part|role|share)\b/);
    expect(knowledge).not.toMatch(/\bon (hardware|firmware)\b|on the backend and dashboard/);
  });

  it("labels first-person site copy as Kushal's own words, so Chip never speaks as him", () => {
    expect(knowledge).toContain(VOICE_NOTE);
    expect(isFirstPerson(profile.intro)).toBe(true);
    expect(knowledge).toContain(siteCopy(profile.intro));
    expect(knowledge).toContain(siteCopy(profile.about.join(" ")));
    const unlabelled = knowledge.split("\n").filter((line) => isFirstPerson(line) && !line.includes(OWN_WORDS));
    expect(unlabelled).toEqual([]);
  });

  it("keeps Chip's notes in the third person", () => {
    for (const project of projects) {
      for (const note of project.chipNotes) expect(isFirstPerson(note), note).toBe(false);
    }
  });

  it("tells first-person text from look-alikes", () => {
    expect(isFirstPerson("I work on systems")).toBe(true);
    expect(isFirstPerson("My copy is a fork of it.")).toBe(true);
    expect(isFirstPerson("Arm I2C bus on GPIO 21")).toBe(false);
    expect(isFirstPerson("Kushal's copy is a fork of it.")).toBe(false);
    expect(siteCopy("Two LightGBM models.")).toBe("Two LightGBM models.");
    expect(siteCopy("my fork")).toBe(`${OWN_WORDS}: my fork`);
  });

  it("includes the public contact details and the resume path", () => {
    expect(knowledge).toContain(profile.email);
    expect(knowledge).toContain("https://github.com/kvkushal");
    expect(knowledge).toContain("https://www.linkedin.com/in/kushal-kv/");
    expect(knowledge).toContain(profile.resumeHref);
  });

  it("has no phone number", () => {
    // Indian mobile numbers, with or without +91 and separators.
    expect(knowledge).not.toMatch(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/);
  });

  it("lists only valid action targets", () => {
    expect(knowledge).toContain("These ids are the only valid values for flyTo");
    expect(knowledge).not.toMatch(/^\s+- boot:/m);
  });

  it("stays a reasonable prompt size", () => {
    // About 10k tokens. Growing far past this slows the first token.
    expect(knowledge.length).toBeLessThan(60_000);
  });

  it("is stable between calls (good for prompt caching)", () => {
    expect(buildKnowledge()).toBe(knowledge);
  });
});

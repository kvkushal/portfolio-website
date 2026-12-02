import { chapters } from "../chapters";
import { experience } from "../experience";
import { profile } from "../profile";
import { projects } from "../projects";
import type { ExperienceItem, LinkRef, Metric, Profile, Project } from "../types";

/**
 * Turns src/content into the plain-text knowledge Chip answers from. The chat
 * route puts it in the system instruction, so the site and the radio always
 * say the same thing. Pure and synchronous: unit tests import it directly.
 * Server code should import ./knowledge instead, which is marked server-only.
 */

/** HALO command center scenarios the radio can start, described for the model. */
export const HALO_SCENARIO_NOTES = [
  ["fall", "a simulated responder falls, lies still and later gets up; the dashboard raises a P0 fall alert"],
  ["co-leak", "a simulated responder walks through carbon monoxide that keeps rising"],
  ["heat-stress", "a simulated responder works hard indoors while the heat index climbs"],
  ["link-loss", "nothing from one simulated responder reaches the gateway for a while"],
  ["arm-dropout", "a simulated responder's arm strap goes silent; after 4 s the dashboard shows ARM STRAP OFFLINE"],
  ["calm", "a normal shift with no alerts"],
] as const;

const list = (items: readonly string[], indent = "") => items.map((item) => `${indent}- ${item}`).join("\n");

/** Added to every team project's team line, so Chip never splits the credit. */
export const TEAM_RULE = "The site describes this as a team project and does not say who built which part.";

/**
 * The site speaks as Kushal ("I work on…"), while Chip talks about him in the
 * third person. Site copy in the first person goes into the knowledge behind
 * this label, so the model reads "I" and "my" as Kushal and never answers as him.
 */
export const OWN_WORDS = "Kushal's own words on the site (first person)";

/** The first line of the knowledge: how to read the labelled lines. */
export const VOICE_NOTE = `The site is written in Kushal's voice. Lines marked "${OWN_WORDS}" quote it, so I, me and my in those lines mean Kushal. Keep talking about him in the third person.`;

/** Case-sensitive, so "US" and "I2C" do not count as first person. */
const FIRST_PERSON = /\b(I|[Mm]e|[Mm]y|[Mm]ine|[Mm]yself|[Ww]e|[Uu]s|[Oo]urs?)\b/;

export function isFirstPerson(text: string): boolean {
  return FIRST_PERSON.test(text);
}

/** Site copy as it goes into the knowledge: first-person text carries the OWN_WORDS label. */
export function siteCopy(text: string): string {
  return isFirstPerson(text) ? `${OWN_WORDS}: ${text}` : text;
}

function linkLine(links: readonly LinkRef[]): string {
  return links.map((link) => `${link.label}: ${link.href.replace(/^mailto:/, "")}`).join("; ");
}

function metricLine(m: Metric): string {
  const value = !m.unit ? m.value : m.unit === "%" ? `${m.value}%` : `${m.value} ${m.unit}`;
  return m.context ? `${m.label}: ${value} (${m.context})` : `${m.label}: ${value}`;
}

function profileSection(p: Profile): string {
  const contact = p.links
    .filter((link) => link.kind !== "resume")
    .map((link) => `${link.label} ${link.href.replace(/^mailto:/, "")}`)
    .join("; ");
  return [
    `## ${p.name}`,
    `- Described on the site as: ${p.role}`,
    `- Intro at the top of the home page. ${siteCopy(p.intro)}`,
    `- About section. ${siteCopy(p.about.join(" "))}`,
    "- Numbers at the top of the home page:",
    list(p.heroStats.map(metricLine), "  "),
    `- Based in ${p.location}.`,
    `- Education: ${p.education.degree}, ${p.education.school}, ${p.education.periodLabel}. Graduates in ${p.education.graduation}.`,
    `- Contact: ${contact}. Resume (PDF on this site): ${p.resumeHref}. Chip does not give out a phone number.`,
    "- Leadership:",
    list(
      p.leadership.map((item) => `${item.role}, ${item.org}, ${item.periodLabel}. ${siteCopy(item.note)}`),
      "  ",
    ),
    "- Awards:",
    list(p.awards, "  "),
    "- Skills:",
    list(
      p.skills.map((group) => `${group.group}: ${group.items.join(", ")}`),
      "  ",
    ),
  ].join("\n");
}

function experienceSection(items: readonly ExperienceItem[]): string {
  const blocks = items.map((item) => {
    const head = [item.org, item.role, item.team, item.periodLabel].filter(Boolean).join(" · ");
    const page = item.project ? `\nProject page on this site: ${item.project}.` : "";
    return `### ${head}${page}\nResume bullets (use only these):\n${list(item.bullets)}`;
  });
  return ["## Experience (resume level only; add nothing beyond these bullets)", ...blocks].join("\n\n");
}

function projectSection(project: Project): string {
  // Page copy may speak as Kushal, so it goes through siteCopy. Chip notes are
  // third person by rule and go in as they are; a test fails if one is not.
  const copy = (items: readonly string[]) => list(items.map(siteCopy));
  const lines: string[] = [`### P${project.p} ${project.title} [id: ${project.slug}] · ${project.kicker}`];
  lines.push(`What it is: ${siteCopy(project.oneLiner)}`);
  lines.push(`Context: ${siteCopy(project.context)}`);
  if (project.team) lines.push(`Team: ${siteCopy(project.team.note)} ${TEAM_RULE}`);
  if (project.award) lines.push(`Award: ${project.award}`);
  lines.push(`Stack: ${project.stack.join(", ")}`);
  lines.push(`Problem:\n${copy(project.problem)}`);
  for (const section of project.built) {
    lines.push(`How it works, ${section.heading}:\n${copy(section.points)}`);
  }
  lines.push(`Numbers:\n${copy(project.metrics.map(metricLine))}`);
  lines.push(`Decisions:\n${copy(project.decisions)}`);
  if (project.links.length) lines.push(`Links: ${siteCopy(linkLine(project.links))}`);
  lines.push(`Notes:\n${list(project.chipNotes)}`);
  return lines.join("\n");
}

function siteSection(): string {
  const chapterLines = chapters
    .filter((chapter) => chapter.id !== "boot")
    .map((chapter) => {
      const p = chapter.p ? `P${chapter.p} ` : "";
      return `${chapter.id}: ${p}${chapter.label} (${chapter.kicker})`;
    });
  return [
    "## This site",
    "- Home page chapters, in scroll order. These ids are the only valid values for flyTo:",
    list(chapterLines, "  "),
    `- Every project has a full write-up page. These ids are the only valid values for openProject: ${projects
      .map((project) => project.slug)
      .join(", ")}.`,
    "- The HALO chapter has a command center that replays scenarios on simulated data (responders are badged SIM). Valid values for startHaloScenario:",
    list(
      HALO_SCENARIO_NOTES.map(([name, note]) => `${name}: ${note}`),
      "  ",
    ),
    "- The radio chapter is the contact section: email, LinkedIn, GitHub and the resume.",
    "- /lab has small tools built from HALO and G2P: a LoRa airtime calculator, a PPG filter playground, a fall detector and a phoneme folder.",
  ].join("\n");
}

/** The full knowledge text, in a stable order (good for prompt caching). */
export function buildKnowledge(): string {
  return [
    "# Knowledge (the only facts you may use)",
    VOICE_NOTE,
    profileSection(profile),
    experienceSection(experience),
    ["## Projects (P-number is the order on the site)", ...projects.map(projectSection)].join("\n\n"),
    siteSection(),
  ].join("\n\n");
}

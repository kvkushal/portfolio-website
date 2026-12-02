import { describe, expect, it } from "vitest";
import { projects } from "@/content/projects";
import { homeMetrics } from "./homeMetrics";

describe("homeMetrics", () => {
  it("picks three content metrics for every project", () => {
    for (const project of projects) {
      const picked = homeMetrics(project);
      expect(picked, project.slug).toHaveLength(Math.min(3, project.metrics.length));
      for (const m of picked) {
        expect(project.metrics.some((c) => c.label === m.label && c.value === m.value), `${project.slug}: ${m.label}`).toBe(true);
      }
    }
  });

  it("finds every label it asks for (a content rename would silently change the chapter)", () => {
    for (const project of projects) {
      const labels = homeMetrics(project).map((m) => m.label);
      expect(new Set(labels).size, project.slug).toBe(labels.length);
    }
    const halo = projects.find((p) => p.slug === "halo");
    expect(halo).toBeDefined();
    if (!halo) return;
    const [airtime, busy] = homeMetrics(halo);
    expect(airtime.label).toBe("LoRa airtime per packet");
    expect(airtime.value).toBe("369.7");
    expect(airtime.from).toBe(963.6);
    expect(busy.from).toBe(96.4);
  });

  it("swaps HALO's numbers on the full tier, where the scene labels airtime", () => {
    const halo = projects.find((p) => p.slug === "halo");
    if (!halo) throw new Error("no HALO");
    const full = homeMetrics(halo, "full").map((m) => m.value);
    expect(full).toEqual(["1", "2", "17/17"]);
    for (const project of projects) expect(homeMetrics(project, "full"), project.slug).toHaveLength(3);
  });
});

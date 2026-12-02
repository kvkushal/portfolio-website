import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { NodeIO, type Document, type Node as GltfNode } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { Matrix4, Quaternion, Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { ANCHORS, SCREEN_SPECS, type ScreenName } from "./anchors";
import { ATLASES, BENCH_PROBE_URL, ENV_URL, GARAGE_URL, LIGHTMAP_DIR } from "./config";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const pub = (url: string) => path.join(ROOT, "public", url);
const GLB = pub(GARAGE_URL);
const SCREENS = Object.keys(SCREEN_SPECS) as ScreenName[];

let doc: Document;
const nodes = new Map<string, GltfNode>();

function extrasJson(n: GltfNode, key: string): unknown {
  const raw = (n.getExtras() as Record<string, unknown>)[key];
  return typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
}

describe.skipIf(!existsSync(GLB))("public/models/garage.glb", () => {
  beforeAll(async () => {
    await MeshoptDecoder.ready;
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
    doc = await io.read(GLB);
    for (const n of doc.getRoot().listNodes()) nodes.set(n.getName(), n);
  });

  it("stays within its 8 MB budget", () => {
    expect(statSync(GLB).size).toBeLessThanOrEqual(8 * 1024 * 1024);
  });

  it("has every anchor and screen node", () => {
    for (const name of [...ANCHORS, ...SCREENS]) expect(nodes.has(name)).toBe(true);
  });

  it("puts ANCHOR_HALO on the bench top, centre of the clear area", () => {
    const t = nodes.get("ANCHOR_HALO")?.getWorldTranslation() ?? [NaN, NaN, NaN];
    expect(t[0]).toBeCloseTo(0, 2);
    expect(t[1]).toBeCloseTo(0.92, 2);
    expect(t[2]).toBeCloseTo(-4.585, 2);
  });

  describe.each(SCREENS)("%s", (name) => {
    it("is a flat plane with exactly the design aspect ratio", () => {
      const node = nodes.get(name);
      const spec = SCREEN_SPECS[name];
      const size = extrasJson(node!, "screen") as { width: number; height: number };
      expect(size.width / size.height).toBeCloseTo(spec.width / spec.height, 4);

      const prim = node!.getMesh()!.listPrimitives()[0];
      const pos = prim.getAttribute("POSITION")!;
      const s = node!.getScale();
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      const v: number[] = [];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        for (let a = 0; a < 3; a++) {
          min[a] = Math.min(min[a], v[a] * s[a]);
          max[a] = Math.max(max[a], v[a] * s[a]);
        }
      }
      expect(max[0] - min[0]).toBeCloseTo(size.width, 3);
      expect(max[1] - min[1]).toBeCloseTo(size.height, 3);
      expect(max[2] - min[2]).toBeLessThan(1e-4);
    });

    it("has UVs covering 0..1, upright when viewed from the front", () => {
      const prim = nodes.get(name)!.getMesh()!.listPrimitives()[0];
      const pos = prim.getAttribute("POSITION")!;
      const uv = prim.getAttribute("TEXCOORD_0")!;
      const p: number[] = [];
      const t: number[] = [];
      let uMin = Infinity;
      let uMax = -Infinity;
      let vMin = Infinity;
      let vMax = -Infinity;
      let corner = { score: Infinity, u: NaN, v: NaN };
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, p);
        uv.getElement(i, t);
        uMin = Math.min(uMin, t[0]);
        uMax = Math.max(uMax, t[0]);
        vMin = Math.min(vMin, t[1]);
        vMax = Math.max(vMax, t[1]);
        // Bottom-left as seen from the front (local -X, -Y).
        const score = p[0] + p[1];
        if (score < corner.score) corner = { score, u: t[0], v: t[1] };
      }
      expect([uMin, vMin, uMax, vMax].map((x) => Math.round(x * 1000) / 1000 + 0)).toEqual([0, 0, 1, 1]);
      // glTF UVs start top-left, so the bottom-left corner is (0, 1).
      expect(corner.u).toBeCloseTo(0, 3);
      expect(corner.v).toBeCloseTo(1, 3);
    });

    it("faces its viewer", () => {
      const node = nodes.get(name)!;
      const prim = node.getMesh()!.listPrimitives()[0];
      const nrm: number[] = [];
      prim.getAttribute("NORMAL")!.getElement(0, nrm);
      const local = new Vector3(nrm[0], nrm[1], nrm[2]).normalize();
      expect(local.z).toBeGreaterThan(0.99);
      const m = new Matrix4().fromArray(node.getWorldMatrix());
      const q = new Quaternion();
      m.decompose(new Vector3(), q, new Vector3());
      const n = new Vector3(0, 0, 1).applyQuaternion(q);
      if (name.startsWith("SCREEN_TV_")) expect(n.x).toBeGreaterThan(0.95);
      else if (name === "SCREEN_LAPTOP" || name === "SCREEN_PHONE") {
        expect(n.z).toBeGreaterThan(0.7);
        expect(n.y).toBeGreaterThan(0.1);
      } else expect(n.z).toBeGreaterThan(0.85);
    });
  });

  it("gives every baked node a lightmap UV set and a known atlas", () => {
    const baked = [...nodes.values()].filter((n) => typeof (n.getExtras() as Record<string, unknown>).lm === "string");
    expect(baked.map((n) => (n.getExtras() as Record<string, unknown>).lm).sort()).toEqual([...ATLASES].sort());
    for (const n of baked) {
      for (const p of n.getMesh()!.listPrimitives()) expect(p.getAttribute("TEXCOORD_1")).not.toBeNull();
    }
  });

  it("records a lightmap scale per atlas, and the files exist", () => {
    const scene = doc.getRoot().listScenes()[0];
    const raw = (scene.getExtras() as Record<string, unknown>).lightmaps;
    const meta = JSON.parse(raw as string) as Record<string, { scale: number; file: string }>;
    for (const a of ATLASES) {
      expect(meta[a].scale).toBeGreaterThan(0);
      expect(existsSync(pub(`${LIGHTMAP_DIR}${meta[a].file}`))).toBe(true);
    }
    expect(existsSync(pub(ENV_URL))).toBe(true);
    expect(existsSync(pub(BENCH_PROBE_URL))).toBe(true);
  });
});

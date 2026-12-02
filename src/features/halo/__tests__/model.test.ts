import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { HALO_PART_META, HALO_PARTS } from "../parts";
import { HALO_XRAY_URLS } from "../rigModel";

interface GltfNode {
  name?: string;
  extras?: Record<string, unknown>;
  mesh?: number;
  children?: number[];
}
interface GltfJson {
  nodes: GltfNode[];
  meshes: { name?: string; primitives: { attributes: Record<string, number> }[] }[];
  materials: { name?: string }[];
}

const root = process.cwd();
const glbPath = path.join(root, "public/models/halo.glb");

function readGlbJson(file: string): GltfJson {
  const buf = fs.readFileSync(file);
  expect(buf.readUInt32LE(0)).toBe(0x46546c67); // "glTF"
  const len = buf.readUInt32LE(12);
  expect(buf.readUInt32LE(16)).toBe(0x4e4f534a); // "JSON"
  return JSON.parse(buf.subarray(20, 20 + len).toString("utf8")) as GltfJson;
}

describe("public/models/halo.glb", () => {
  const gltf = readGlbJson(glbPath);
  const parts = gltf.nodes.filter((n) => typeof n.extras?.halo_part === "string");
  const ids = parts.map((n) => n.extras?.halo_part as string);

  it("stays inside the 4 MB budget", () => {
    expect(fs.statSync(glbPath).size).toBeLessThanOrEqual(4 * 1024 * 1024);
  });

  it("has the three nodes and the packet ports the rig needs", () => {
    const names = new Set(gltf.nodes.map((n) => n.name));
    for (const n of ["HALO", "ARM_NODE", "CHEST_NODE", "GATEWAY"]) expect(names.has(n)).toBe(true);
    for (const p of ["PORT_ARM_ESPNOW", "PORT_CHEST_ESPNOW", "PORT_CHEST_LORA", "PORT_GATEWAY_LORA", "PORT_GATEWAY_USB", "PORT_GATEWAY_USB_END"]) {
      expect(names.has(p)).toBe(true);
    }
    const usb = gltf.nodes.find((n) => n.name === "PORT_GATEWAY_USB");
    expect(Array.isArray(usb?.extras?.path)).toBe(true);
  });

  it("gives every modelled part a label, and every labelled part a model", () => {
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(HALO_PART_META.some((p) => p.id === id)).toBe(true);
    for (const p of HALO_PARTS) expect(ids).toContain(p.id);
  });

  it("stores explode offsets as three numbers in metres", () => {
    for (const n of parts) {
      const e = n.extras?.explode;
      if (e === undefined) continue;
      expect(Array.isArray(e)).toBe(true);
      const v = e as number[];
      expect(v).toHaveLength(3);
      for (const c of v) expect(Math.abs(c)).toBeLessThan(0.12);
    }
  });

  it("maps the x-ray layer onto the boards", () => {
    const boards = parts.filter((n) => n.extras?.xray === "board");
    expect(boards.map((n) => n.extras?.halo_part).sort()).toEqual(["arm-board", "chest-board", "gateway-breadboard"]);
    for (const b of boards) {
      const mesh = gltf.meshes[b.mesh ?? -1];
      expect(mesh.primitives.every((p) => p.attributes.TEXCOORD_1 !== undefined)).toBe(true);
    }
    for (const url of Object.values(HALO_XRAY_URLS)) expect(fs.existsSync(path.join(root, "public", url))).toBe(true);
  });
});

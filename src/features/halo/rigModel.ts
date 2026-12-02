import {
  Box3,
  Group,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Quaternion,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  type IUniform,
  type Material,
  type MeshStandardMaterial,
  type Object3D,
  type Texture,
} from "three";
import { haloPart, type HaloNodeKey, type HaloPartMeta } from "./parts";
import { NODE_ORDER } from "./timeline";
import { applyXray, createXrayUniforms, isStandardMaterial, type XrayUniforms } from "./xrayMaterial";

export const HALO_MODEL_URL = "/models/halo.glb";
export const HALO_XRAY_URLS: Record<HaloNodeKey, string> = {
  arm: "/textures/halo/xray-arm.webp",
  chest: "/textures/halo/xray-chest.webp",
  gateway: "/textures/halo/xray-gateway.webp",
};

const NODE_NAMES: Record<HaloNodeKey, string> = { arm: "ARM_NODE", chest: "CHEST_NODE", gateway: "GATEWAY" };

/**
 * Camera-facing layout reached at the end of the settle phase: the outer
 * nodes turn a little toward the middle and come forward, so the three
 * read as one row from a camera in front of the bench (+Z).
 */
export const SETTLE: Record<HaloNodeKey, { dx: number; dz: number; yaw: number }> = {
  gateway: { dx: 0.028, dz: 0.022, yaw: 0.13 },
  chest: { dx: 0, dz: -0.004, yaw: 0 },
  arm: { dx: -0.028, dz: 0.022, yaw: -0.13 },
};

export interface RigNode {
  key: HaloNodeKey;
  object: Object3D;
  restPos: Vector3;
  restQuat: Quaternion;
  settledPos: Vector3;
  settledQuat: Quaternion;
}

export interface RigPart {
  id: string;
  node: HaloNodeKey;
  object: Object3D;
  rest: Vector3;
  explode: Vector3;
  /** 0..1 stagger inside its node (higher parts leave a little later). */
  delay: number;
  meta?: HaloPartMeta;
  /** Callout anchor in the part's local frame (top centre of its bounds). */
  anchor: Vector3;
}

export interface RigModel {
  scene: Group;
  nodes: Record<HaloNodeKey, RigNode>;
  parts: RigPart[];
  callouts: RigPart[];
  /** Port positions in the settled layout, rig-local metres. */
  ports: Record<string, Vector3>;
  /** USB cable centreline in the settled layout, rig-local. */
  usbPath: Vector3[];
  uniforms: XrayUniforms;
  schematics: Record<HaloNodeKey, IUniform<Texture | null>>;
  loadSchematics(): void;
  dispose(): void;
}

function nodeKeyOf(o: Object3D): HaloNodeKey | null {
  let cur: Object3D | null = o;
  while (cur) {
    const k = cur.userData?.halo_node;
    if (k === "arm" || k === "chest" || k === "gateway") return k;
    cur = cur.parent;
  }
  return null;
}

function flagOf(o: Object3D, key: string): unknown {
  let cur: Object3D | null = o;
  while (cur) {
    if (cur.userData && key in cur.userData) return cur.userData[key];
    cur = cur.parent;
  }
  return undefined;
}

/**
 * Small corrections the glTF format cannot carry: the photo crops of the
 * shield cans are lit for a white table, so as metal albedo they read too
 * dark (glTF clamps baseColorFactor at 1).
 */
function tune(m: MeshStandardMaterial): void {
  if (m.name === "HALO_metal") {
    m.color.setScalar(1.7);
    m.roughness = 0.3;
  }
  if (m.name === "HALO_wrap" && m instanceof MeshPhysicalMaterial) {
    m.clearcoat = 0.35;
    m.clearcoatRoughness = 0.22;
  }
}

function toVector(v: unknown): Vector3 | null {
  if (Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number")) return new Vector3(v[0], v[1], v[2]);
  return null;
}

export function buildRigModel(source: Object3D): RigModel {
  const scene = new Group();
  scene.name = "HALO_RIG";
  scene.add(source.clone(true));
  scene.updateMatrixWorld(true);

  const uniforms = createXrayUniforms();
  const schematics = {
    arm: { value: null },
    chest: { value: null },
    gateway: { value: null },
  } as Record<HaloNodeKey, IUniform<Texture | null>>;

  // ---- materials: ghost variant per original, board variant per node
  const ghost = new Map<Material, Material>();
  const board = new Map<string, Material>();
  const owned: Material[] = [];
  const variantOf = (m: Material, isBoard: boolean, key: HaloNodeKey | null): Material => {
    if (!isStandardMaterial(m)) return m;
    if (isBoard && key) {
      const id = `${key}:${m.uuid}`;
      let v = board.get(id);
      if (!v) {
        const c = m.clone();
        tune(c);
        applyXray(c, uniforms, "board", schematics[key]);
        board.set(id, c);
        owned.push(c);
        v = c;
      }
      return v;
    }
    let v = ghost.get(m);
    if (!v) {
      const c = m.clone();
      tune(c);
      applyXray(c, uniforms, "ghost");
      ghost.set(m, c);
      owned.push(c);
      v = c;
    }
    return v;
  };
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const isBoard = flagOf(o, "xray") === "board";
    const key = nodeKeyOf(o);
    o.material = Array.isArray(o.material) ? o.material.map((m) => variantOf(m, isBoard, key)) : variantOf(o.material, isBoard, key);
  });

  // ---- nodes and their settled transforms
  const nodes = {} as Record<HaloNodeKey, RigNode>;
  for (const key of NODE_ORDER) {
    const object = scene.getObjectByName(NODE_NAMES[key]);
    if (!object) throw new Error(`halo.glb is missing ${NODE_NAMES[key]}`);
    const s = SETTLE[key];
    const restPos = object.position.clone();
    const restQuat = object.quaternion.clone();
    const settledPos = restPos.clone().add(new Vector3(s.dx, 0, s.dz));
    const settledQuat = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), s.yaw).multiply(restQuat);
    nodes[key] = { key, object, restPos, restQuat, settledPos, settledQuat };
  }

  // ---- parts
  const parts: RigPart[] = [];
  scene.traverse((o) => {
    const id = o.userData?.halo_part;
    if (typeof id !== "string") return;
    const node = nodeKeyOf(o);
    if (!node) return;
    const explode = toVector(o.userData.explode) ?? new Vector3();
    const box = new Box3().setFromObject(o);
    const top = new Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2);
    parts.push({ id, node, object: o, rest: o.position.clone(), explode, delay: 0, meta: haloPart(id), anchor: o.worldToLocal(top) });
  });
  for (const key of NODE_ORDER) {
    const list = parts.filter((p) => p.node === key && p.explode.lengthSq() > 0).sort((a, b) => a.explode.y - b.explode.y);
    list.forEach((p, i) => (p.delay = list.length > 1 ? i / (list.length - 1) : 0));
  }
  const callouts = parts.filter((p) => p.meta?.callout);

  // ---- ports and the USB path, measured in the settled layout
  for (const key of NODE_ORDER) {
    const n = nodes[key];
    n.object.position.copy(n.settledPos);
    n.object.quaternion.copy(n.settledQuat);
  }
  scene.updateMatrixWorld(true);
  const ports: Record<string, Vector3> = {};
  let usbPath: Vector3[] = [];
  scene.traverse((o) => {
    if (!o.name.startsWith("PORT_")) return;
    ports[o.name] = o.getWorldPosition(new Vector3());
    const path = o.userData?.path;
    if (Array.isArray(path) && o.parent) {
      const m = new Matrix4().copy(o.parent.matrixWorld);
      const pts: Vector3[] = [];
      for (let i = 0; i + 2 < path.length; i += 3) {
        const x = path[i], y = path[i + 1], z = path[i + 2];
        if (typeof x === "number" && typeof y === "number" && typeof z === "number") pts.push(new Vector3(x, y, z).applyMatrix4(m));
      }
      usbPath = pts;
    }
  });
  for (const key of NODE_ORDER) {
    const n = nodes[key];
    n.object.position.copy(n.restPos);
    n.object.quaternion.copy(n.restQuat);
  }
  scene.updateMatrixWorld(true);

  let loaded = false;
  const textures: Texture[] = [];
  return {
    scene,
    nodes,
    parts,
    callouts,
    ports,
    usbPath,
    uniforms,
    schematics,
    loadSchematics() {
      if (loaded) return;
      loaded = true;
      const loader = new TextureLoader();
      for (const key of NODE_ORDER) {
        loader.load(HALO_XRAY_URLS[key], (t) => {
          t.flipY = false;
          t.colorSpace = SRGBColorSpace;
          t.anisotropy = 4;
          schematics[key].value = t;
          textures.push(t);
        });
      }
    },
    dispose() {
      for (const m of owned) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}

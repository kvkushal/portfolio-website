import { Matrix4, Mesh, Quaternion, Vector3, type Camera, type Object3D } from "three";
import { inFrame } from "./visibility";

/** Physical size of a screen mesh in metres, from the GLB extras or its geometry. */
export function screenSize(node: Object3D): { width: number; height: number } {
  const raw: unknown = node.userData.screen;
  if (typeof raw === "string") {
    try {
      const v = JSON.parse(raw) as { width?: unknown; height?: unknown };
      if (typeof v.width === "number" && typeof v.height === "number") return { width: v.width, height: v.height };
    } catch {
      // fall through to the geometry
    }
  }
  if (node instanceof Mesh) {
    node.geometry.computeBoundingBox();
    const b = node.geometry.boundingBox;
    if (b) return { width: b.max.x - b.min.x, height: b.max.y - b.min.y };
  }
  return { width: 1, height: 1 };
}

/** Where a screen is, without the node's quantisation scale. Reused scratch objects. */
export interface ScreenPose {
  centre: Vector3;
  normal: Vector3;
  rotation: Quaternion;
  /** World matrix with unit scale (local units are metres). */
  matrix: Matrix4;
}

export function makePose(): ScreenPose {
  return { centre: new Vector3(), normal: new Vector3(), rotation: new Quaternion(), matrix: new Matrix4() };
}

const scale = new Vector3();
const toCamera = new Vector3();
const ndc = new Vector3();

export function readPose(node: Object3D, out: ScreenPose): ScreenPose {
  node.updateWorldMatrix(true, false);
  node.matrixWorld.decompose(out.centre, out.rotation, scale);
  out.matrix.compose(out.centre, out.rotation, scale.set(1, 1, 1));
  out.normal.set(0, 0, 1).applyQuaternion(out.rotation);
  return out;
}

/**
 * The camera is in front of the screen and its centre is in (or, for a
 * screen already shown, near) the frame. Cheap; no occlusion.
 */
export function inView(pose: ScreenPose, camera: Camera, shown: boolean): boolean {
  toCamera.subVectors(camera.position, pose.centre);
  // A screen seen almost edge-on reads as a sliver either way; the margin keeps it from flipping.
  if (toCamera.dot(pose.normal) <= (shown ? 0.005 : 0.03) * toCamera.length()) return false;
  ndc.copy(pose.centre).project(camera);
  return inFrame(ndc.x, ndc.y, ndc.z, shown);
}

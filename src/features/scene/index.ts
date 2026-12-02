export { SceneHost } from "./SceneHost";
export { ScreenMount, type ScreenMountProps } from "./ScreenMount";
export {
  ANCHORS,
  SCREEN_SPECS,
  getSceneNode,
  registerSceneNode,
  useAnchor,
  type AnchorName,
  type SceneNodeName,
  type ScreenName,
} from "./anchors";
export { SHOTS, BEATS, STOPS, VIAS, RAIL, type Beat, type Shot, type Stop, type Via, type Vec3 } from "./rail/shots";
export { Rail, railParam, chapterIndex, stopIndex, lastStopIndex, TRANSITION, HALO_COMMAND_HOLD, type RailSample } from "./rail/path";
export { cameraState } from "./CameraRig";
export { extendGLTFLoader } from "./loaders";
export { sceneUniforms } from "./materials";
export { SCREEN_REGISTRY, type ScreenEntry, type ScreenProps } from "./screens/registry";
export { CHAPTER_SCREENS, MAX_DOM_SCREENS, domScreens } from "./screens/schedule";
export { BOOT_DURATION } from "./boot";

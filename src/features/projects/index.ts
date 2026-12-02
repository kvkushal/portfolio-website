// Page template (server component, no server-only APIs).
export { ProjectPage } from "./ProjectPage";

// Mini visuals and garage screens (client).
export {
  PROJECT_SCREEN_COMPONENTS,
  PROJECT_SCREENS,
  ProjectMiniViz,
  ProjectScreen,
  ScreenContent,
  screensFor,
  type ProjectScreenName,
  type TvIndex,
} from "./screens";
export type { MiniVizProps } from "./mini/ProjectMiniViz";

// Architecture diagram.
export { FlowDiagram, type FlowDiagramProps } from "./diagram/FlowDiagram";

// Shared-element names for the home card to project header morph.
export {
  PROJECT_MORPH_CLASS,
  ProjectTitleTransition,
  ProjectVizTransition,
  projectTitleTransitionName,
  projectVizTransitionName,
} from "./transitions";

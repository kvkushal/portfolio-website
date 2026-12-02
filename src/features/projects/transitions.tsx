import { ViewTransition, type ReactNode } from "react";
import type { ProjectSlug } from "@/content/types";
import "./projects.css";

/**
 * Shared-element names for the morph from a home card into a project page
 * header. Wrap the card's title and mini visual with the same components (or
 * the same names) on the home page and the browser animates one into the
 * other during the navigation. Each name may appear once per page.
 */
export const projectTitleTransitionName = (slug: ProjectSlug) => `project-${slug}-title`;
export const projectVizTransitionName = (slug: ProjectSlug) => `project-${slug}-viz`;

/** View-transition class used by the morph (styled in projects.css). */
export const PROJECT_MORPH_CLASS = "project-morph";

export function ProjectTitleTransition({ slug, children }: { slug: ProjectSlug; children: ReactNode }) {
  return (
    <ViewTransition name={projectTitleTransitionName(slug)} share={PROJECT_MORPH_CLASS} default="none">
      {children}
    </ViewTransition>
  );
}

export function ProjectVizTransition({ slug, children }: { slug: ProjectSlug; children: ReactNode }) {
  return (
    <ViewTransition name={projectVizTransitionName(slug)} share={PROJECT_MORPH_CLASS} default="none">
      {children}
    </ViewTransition>
  );
}

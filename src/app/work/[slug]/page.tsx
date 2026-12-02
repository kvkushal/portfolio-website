import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getProject } from "@/content/projects";
import { profile } from "@/content/profile";
import { PROJECT_SLUGS } from "@/content/types";
import { ProjectPage } from "@/features/projects/ProjectPage";

/** Every project page is prerendered in full; request-time work would fail the build. */
export const ensureStatic = "navigation";

/**
 * Navigations into a project wait for the prerendered page instead of showing
 * a fallback first. The whole page then commits at once, so the home card's
 * title and visual can morph into the header (a fallback would break the
 * pair), and the HTML is complete for direct visits.
 */
export const instant = false;

export function generateStaticParams() {
  return PROJECT_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/work/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const project = getProject(slug);
  if (!project) return {};
  const path = `/work/${project.slug}`;
  const title = `${project.title} · ${profile.name}`;
  return {
    title: project.title,
    description: project.oneLiner,
    alternates: { canonical: path },
    openGraph: {
      type: "article",
      url: path,
      siteName: profile.name,
      locale: "en_IN",
      title,
      description: project.oneLiner,
    },
    twitter: { card: "summary_large_image", title, description: project.oneLiner },
  };
}

export default async function WorkPage({ params }: PageProps<"/work/[slug]">) {
  const { slug } = await params;
  const project = getProject(slug);
  if (!project) notFound();
  return <ProjectPage slug={project.slug} />;
}

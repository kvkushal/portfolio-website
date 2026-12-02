import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { getProject, projects } from "@/content/projects";
import { OG_SIZE, OgCard } from "@/features/projects/og/OgCard";

export const size = OG_SIZE;
export const contentType = "image/png";

// Geist (SIL OFL 1.1, license next to the files), read once at module scope.
const FONT_DIR = join(process.cwd(), "src/features/projects/og/fonts");
const fonts = Promise.all([
  readFile(join(FONT_DIR, "Geist-Regular.ttf")),
  readFile(join(FONT_DIR, "Geist-SemiBold.ttf")),
  readFile(join(FONT_DIR, "GeistMono-Medium.ttf")),
]);

/** One cover per project, with its own alt text. */
export function generateImageMetadata({ params }: { params: { slug: string } }) {
  const project = getProject(params.slug);
  return [
    {
      id: "cover",
      size: OG_SIZE,
      contentType,
      alt: project ? `${project.title}, P${project.p}: ${project.oneLiner}` : "Kushal KV, case study",
    },
  ];
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const project = getProject(slug);
  if (!project) return new Response("Not found", { status: 404 });
  const [regular, semibold, mono] = await fonts;
  return new ImageResponse(<OgCard project={project} total={projects.length} />, {
    ...OG_SIZE,
    fonts: [
      { name: "Geist", data: regular, weight: 400, style: "normal" },
      { name: "Geist", data: semibold, weight: 600, style: "normal" },
      { name: "Geist Mono", data: mono, weight: 500, style: "normal" },
    ],
  });
}

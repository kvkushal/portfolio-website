import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { projectBySlug, projects } from "@/content/projects";
import type { LinkRef, MediaImage, Project, ProjectSlug } from "@/content/types";
import { cn } from "@/lib/utils";
import { FlowDiagram } from "./diagram/FlowDiagram";
import { ProjectMiniViz } from "./mini/ProjectMiniViz";
import { BackLink } from "./page/BackLink";
import { DemoVideo } from "./page/DemoVideo";
import { formatBytes, formatDuration, VIDEO_FILES } from "./page/media";
import { ProjectSceneMode } from "./page/ProjectSceneMode";
import { splitLead } from "./page/text";
import { ProjectTitleTransition, ProjectVizTransition } from "./transitions";

/**
 * Project deep-dive page. A server component: every word and number comes
 * from src/content/projects, the page reads fully without JavaScript, and the
 * client islands (diagram, mini visual, video) only add motion and controls.
 */

/**
 * Page gutters. On large screens the site's timing tower is fixed at the left
 * edge (TOWER_WIDTH in features/home, 12rem), so content starts after it.
 * --tower-w is read if the root ever defines it.
 */
export const PAGE_GUTTERS = "px-5 sm:px-8 lg:pr-10 lg:pl-[calc(var(--tower-w,13.5rem)+2.5rem)]";
const PAGE_INNER = "mx-auto w-full max-w-[1400px]";

function Section({
  id,
  index,
  title,
  wide = false,
  children,
}: {
  id: string;
  index: number;
  title: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const headingId = `${id}-title`;
  return (
    <section id={id} aria-labelledby={headingId} className="grid scroll-mt-20 grid-cols-12 gap-x-6 gap-y-8 border-t border-rule py-14 md:py-20">
      <div className={cn("col-span-12", !wide && "lg:col-span-3")}>
        <h2 id={headingId} className={cn("flex items-baseline gap-3", !wide && "lg:sticky lg:top-24")}>
          <span className="label tabular text-signal">{String(index).padStart(2, "0")}</span>
          <span className="text-[clamp(1.5rem,2.2vw,2rem)] leading-tight font-semibold tracking-[-0.02em] text-paper">
            {title}
          </span>
        </h2>
      </div>
      <div className={cn("col-span-12 min-w-0", !wide && "lg:col-span-9")}>{children}</div>
    </section>
  );
}

/** Projects whose own logic runs on the Lab page, and where to land there. */
const LAB_TOOLS: Partial<Record<ProjectSlug, { label: string; href: string }>> = {
  halo: { label: "Try HALO's maths in the Lab", href: "/lab#tool-lora" },
  g2p: { label: "Try the phoneme folding in the Lab", href: "/lab#tool-folding" },
};

function ExternalLink({ link }: { link: LinkRef }) {
  return (
    <a
      href={link.href}
      target="_blank"
      rel="noopener noreferrer"
      className="group inline-flex items-center gap-2 rounded-sm border border-rule-strong px-3.5 py-2.5 font-mono text-[13px] text-paper transition-colors hover:border-mist"
    >
      {link.label}
      <span aria-hidden="true" className="text-mist transition-colors group-hover:text-signal">
        ↗
      </span>
      <span className="visually-hidden">(opens in a new tab)</span>
    </a>
  );
}

function Header({ project, total }: { project: Project; total: number }) {
  const meta: { term: string; detail: ReactNode }[] = [
    { term: "Context", detail: project.context },
    ...(project.team ? [{ term: "Team", detail: project.team.note }] : []),
    ...(project.award ? [{ term: "Award", detail: project.award }] : []),
    {
      term: "Stack",
      detail: (
        <ul className="flex flex-wrap gap-1.5" aria-label="Stack">
          {project.stack.map((item) => (
            <li key={item} className="rounded-xs border border-rule px-2 py-1 font-mono text-[12px] leading-none text-mist">
              {item}
            </li>
          ))}
        </ul>
      ),
    },
  ];

  return (
    <header className="grid grid-cols-12 gap-x-6 gap-y-10 pt-24 pb-14 md:pt-28 md:pb-20">
      <div className="col-span-12 flex items-center justify-between gap-4">
        <BackLink slug={project.slug}>Pit wall</BackLink>
        <p className="label tabular text-ash">
          P{project.p} <span aria-hidden="true">/</span>
          <span className="visually-hidden"> of </span> {String(total).padStart(2, "0")}
        </p>
      </div>

      <div className="col-span-12 lg:col-span-7 lg:row-start-2">
        <p className="label flex items-center gap-3">
          <span className="tabular rounded-xs border border-signal/60 px-1.5 py-1 leading-none text-signal">P{project.p}</span>
          <span className="text-mist">{project.kicker}</span>
        </p>
        <ProjectTitleTransition slug={project.slug}>
          <h1 className="mt-6 text-[clamp(2.25rem,min(12.5vw,max(3rem,7.4vw)),7rem)] leading-[0.92] font-semibold tracking-[-0.035em] text-balance">
            {project.title}
          </h1>
        </ProjectTitleTransition>
        <p className="mt-7 max-w-[40ch] text-[20px] leading-[1.4] text-pretty text-paper md:text-[23px]">
          {project.oneLiner}
        </p>
      </div>

      {/* Second in reading order, so phones see the visual before the details. */}
      <div className="col-span-12 lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-2 lg:pt-10">
        <ProjectVizTransition slug={project.slug}>
          <div>
            <ProjectMiniViz slug={project.slug} />
          </div>
        </ProjectVizTransition>
      </div>

      <div className="col-span-12 lg:col-span-7 lg:row-start-3">
        <dl className="grid max-w-[44rem] gap-x-6 gap-y-4 sm:grid-cols-[6.5rem_minmax(0,1fr)]">
          {meta.map(({ term, detail }) => (
            <div key={term} className="contents">
              <dt className="label pt-1 text-ash">{term}</dt>
              <dd className="text-[15px] leading-relaxed text-mist">{detail}</dd>
            </div>
          ))}
        </dl>

        <ul className="mt-9 flex flex-wrap gap-2.5" aria-label="Links">
          {project.links.map((link) => (
            <li key={link.href}>
              <ExternalLink link={link} />
            </li>
          ))}
          {LAB_TOOLS[project.slug] ? (
            <li>
              <Link
                href={LAB_TOOLS[project.slug]!.href}
                className="group inline-flex items-center gap-2 rounded-sm border border-signal/60 px-3.5 py-2.5 font-mono text-[13px] text-paper transition-colors hover:border-signal"
              >
                {LAB_TOOLS[project.slug]!.label}
                <span aria-hidden="true" className="text-signal">
                  →
                </span>
              </Link>
            </li>
          ) : null}
        </ul>
      </div>
    </header>
  );
}

function Bullets({ items, size = "base" }: { items: string[]; size?: "base" | "lead" }) {
  return (
    <ul className={cn("max-w-[68ch]", size === "lead" ? "space-y-5" : "space-y-3")}>
      {items.map((item) => (
        <li
          key={item}
          className={cn(
            "relative pl-6 leading-relaxed text-pretty",
            size === "lead" ? "text-[18px] text-paper md:text-[19px]" : "text-[16px] text-mist",
          )}
        >
          <span aria-hidden="true" className="absolute top-[0.8em] left-0 h-px w-3 bg-ash" />
          {item}
        </li>
      ))}
    </ul>
  );
}

function HowItWorks({ project }: { project: Project }) {
  return (
    <div className="space-y-10">
      {project.built.map((section) => (
        <div
          key={section.heading}
          className="grid gap-x-8 gap-y-4 border-t border-rule pt-6 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]"
        >
          <h3 className="text-[17px] leading-snug font-medium text-paper">{section.heading}</h3>
          <Bullets items={section.points} />
        </div>
      ))}
    </div>
  );
}

function Metrics({ project }: { project: Project }) {
  return (
    <dl className="grid grid-cols-1 gap-x-10 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
      {project.metrics.map((metric) => (
        <div key={metric.label} className="flex flex-col border-t border-rule pt-5">
          <dt className="order-2 mt-4 text-[15px] leading-snug text-paper">{metric.label}</dt>
          <dd className="order-1 flex items-baseline gap-2 font-mono leading-none">
            <span className="tabular text-[clamp(2.75rem,5vw,4.25rem)] font-light tracking-[-0.03em]">{metric.value}</span>
            {metric.unit ? <span className="text-[18px] text-mist">{metric.unit}</span> : null}
          </dd>
          {metric.context ? <dd className="order-3 mt-1.5 text-[14px] leading-snug text-mist">{metric.context}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

function Decisions({ items }: { items: string[] }) {
  return (
    <ol className="grid gap-x-10 gap-y-10 md:grid-cols-2">
      {items.map((decision, i) => {
        const { lead, rest } = splitLead(decision);
        return (
          <li key={decision} className="border-t border-rule pt-5">
            <p className="label tabular text-ash">{String(i + 1).padStart(2, "0")}</p>
            <p className="mt-3 text-[18px] leading-snug font-medium text-pretty text-paper">{lead}</p>
            {rest ? <p className="mt-2 text-[16px] leading-relaxed text-pretty text-mist">{rest}</p> : null}
          </li>
        );
      })}
    </ol>
  );
}

function Demo({ project }: { project: Project }) {
  const video = project.video;
  const file = VIDEO_FILES[project.slug];
  if (!video || !file) return null;
  const portrait = file.height > file.width;
  const captionId = `${project.slug}-demo-caption`;
  return (
    <figure
      className={cn(
        "grid items-start gap-x-10 gap-y-5",
        portrait ? "sm:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]" : "grid-cols-1",
      )}
    >
      <DemoVideo
        src={video.src}
        poster={video.poster}
        width={file.width}
        height={file.height}
        describedBy={captionId}
        label={`${project.title} demo recording`}
      />
      <figcaption id={captionId} className="max-w-[62ch]">
        <p className="text-[16px] leading-relaxed text-pretty text-mist">{video.caption}</p>
        <p className="label mt-3 text-ash tabular">
          {formatDuration(file.seconds)} · {formatBytes(file.bytes)} · loads when you press play
        </p>
      </figcaption>
    </figure>
  );
}

function Gallery({ images }: { images: MediaImage[] }) {
  const portrait = images.every((img) => img.height > img.width);
  const oddLandscape = !portrait && images.length % 2 === 1;
  return (
    <ul className={cn("grid gap-x-6 gap-y-10", portrait ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-1 md:grid-cols-2")}>
      {images.map((img, i) => {
        const full = oddLandscape && i === 0;
        const sizes = portrait
          ? "(min-width: 1024px) 22vw, (min-width: 640px) 30vw, 100vw"
          : full
            ? "(min-width: 1024px) 70vw, 100vw"
            : "(min-width: 1024px) 35vw, (min-width: 768px) 50vw, 100vw";
        return (
          <li key={img.src} className={cn(full && "md:col-span-2")}>
            <figure>
              <Image
                src={img.src}
                alt={img.alt}
                width={img.width}
                height={img.height}
                sizes={sizes}
                className={cn(
                  "h-auto w-full rounded-sm border border-rule bg-panel",
                  portrait && "mx-auto max-w-[22rem]",
                )}
              />
              {img.caption ? (
                <figcaption className={cn("mt-3 text-[14px] leading-snug text-mist", portrait && "mx-auto max-w-[22rem]")}>
                  {img.caption}
                </figcaption>
              ) : null}
            </figure>
          </li>
        );
      })}
    </ul>
  );
}

function ProjectNav({ prev, next }: { prev: Project; next: Project }) {
  const card = (project: Project, direction: "prev" | "next") => (
    <Link
      href={`/work/${project.slug}`}
      prefetch
      className={cn(
        "group flex flex-col gap-3 border-t border-rule py-10 transition-colors md:py-14",
        direction === "next" && "md:items-end md:text-right",
      )}
    >
      <span className="label tabular text-ash">
        {direction === "prev" ? (
          <>
            <span aria-hidden="true">← </span>Previous · P{project.p}
          </>
        ) : (
          <>
            Next · P{project.p}
            <span aria-hidden="true"> →</span>
          </>
        )}
      </span>
      <span className="text-[clamp(1.75rem,3.4vw,3rem)] leading-none font-semibold tracking-[-0.025em] text-paper transition-colors group-hover:text-signal">
        {project.title}
      </span>
      <span className="label text-mist">{project.kicker}</span>
    </Link>
  );
  return (
    <nav aria-label="More projects" className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
      {card(prev, "prev")}
      {card(next, "next")}
    </nav>
  );
}

export function ProjectPage({ slug }: { slug: ProjectSlug }) {
  const project = projectBySlug[slug];
  const index = projects.findIndex((p) => p.slug === slug);
  const prev = projects[(index - 1 + projects.length) % projects.length];
  const next = projects[(index + 1) % projects.length];

  const sections: { id: string; title: string; wide?: boolean; body: ReactNode }[] = [
    { id: "problem", title: "Problem", body: <Bullets items={project.problem} size="lead" /> },
    { id: "how-it-works", title: "How it works", body: <HowItWorks project={project} /> },
    {
      id: "architecture",
      title: "Architecture",
      wide: true,
      body: <FlowDiagram diagram={project.diagram} label={`${project.title} architecture`} />,
    },
    { id: "numbers", title: "Numbers", body: <Metrics project={project} /> },
    { id: "decisions", title: "Decisions", body: <Decisions items={project.decisions} /> },
  ];
  if (project.video && VIDEO_FILES[project.slug]) {
    sections.push({ id: "demo", title: "Demo", body: <Demo project={project} /> });
  }
  if (project.images.length) sections.push({ id: "images", title: "Images", body: <Gallery images={project.images} /> });

  return (
    <main className={cn(PAGE_GUTTERS, "pb-10")}>
      <div className={PAGE_INNER}>
        <ProjectSceneMode />
        <Header project={project} total={projects.length} />
        {sections.map((section, i) => (
          <Section key={section.id} id={section.id} index={i + 1} title={section.title} wide={section.wide}>
            {section.body}
          </Section>
        ))}
        <ProjectNav prev={prev} next={next} />
      </div>
    </main>
  );
}

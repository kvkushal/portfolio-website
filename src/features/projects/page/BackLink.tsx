"use client";

import Link from "next/link";
import type { ProjectSlug } from "@/content/types";
import { chapterElementId } from "@/lib/ActionRouter";

/** Back to this project's chapter on the home page. */
export function BackLink({ slug, children }: { slug: ProjectSlug; children: React.ReactNode }) {
  return (
    <Link
      href={`/#${chapterElementId(slug)}`}
      className="label inline-flex items-center gap-2 text-mist transition-colors hover:text-paper"
    >
      <span aria-hidden="true">←</span>
      {children}
    </Link>
  );
}

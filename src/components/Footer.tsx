import Link from "next/link";
import type { CSSProperties } from "react";
import { profile } from "@/content/profile";
import { TOWER_WIDTH } from "@/features/home/layout";
import { cn } from "@/lib/utils";
import "./components.css";
import { IstClock } from "./IstClock";

/** The deployed commit (Vercel system env), or "local" in development. */
function build(): { label: string; href?: string } {
  const sha = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA;
  if (!sha) return { label: "local" };
  const owner = process.env.NEXT_PUBLIC_VERCEL_GIT_REPO_OWNER;
  const repo = process.env.NEXT_PUBLIC_VERCEL_GIT_REPO_SLUG;
  const provider = process.env.NEXT_PUBLIC_VERCEL_GIT_PROVIDER;
  const short = sha.slice(0, 7);
  return owner && repo && provider === "github"
    ? { label: short, href: `https://github.com/${owner}/${repo}/commit/${sha}` }
    : { label: short };
}

const linkClass = "text-mist transition-colors hover:text-paper";

/**
 * Site footer: name and place, the contact links, the time in Bengaluru and
 * the build. Works as a server component; only the clock runs on the client.
 */
export function Footer({ className }: { className?: string }) {
  const b = build();
  const external = (kind: string) => kind === "github" || kind === "linkedin";

  return (
    <footer
      className={cn("relative border-t border-rule bg-night", className)}
      style={{ "--tower-w": TOWER_WIDTH } as CSSProperties}
    >
      <div className="grid grid-cols-4 gap-x-4 gap-y-8 px-5 pt-10 pb-24 sm:px-8 md:grid-cols-12 md:gap-x-6 md:px-10 md:pb-12 lg:pr-12 lg:pl-[calc(var(--tower-w)+3rem)]">
        <div className="col-span-full md:col-span-3">
          <p className="text-base font-medium text-paper">{profile.name}</p>
          <p className="label mt-2 text-ash">{profile.location}</p>
        </div>

        <nav aria-label="Elsewhere" className="col-span-full md:col-span-5 md:col-start-4">
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {profile.links.map((l) => (
              <li key={l.kind}>
                <a
                  href={l.href}
                  className={linkClass}
                  target={external(l.kind) || l.kind === "resume" ? "_blank" : undefined}
                  rel={external(l.kind) || l.kind === "resume" ? "noopener noreferrer" : undefined}
                >
                  {l.label}
                  {external(l.kind) || l.kind === "resume" ? <span className="visually-hidden"> (opens in a new tab)</span> : null}
                </a>
              </li>
            ))}
            <li>
              <Link href="/lab" className={linkClass}>
                Lab
              </Link>
            </li>
            <li>
              <Link href="/privacy" className={linkClass}>
                Privacy
              </Link>
            </li>
          </ul>
        </nav>

        {/* Columns 11 and 12 stay empty on large screens: Chip docks in that corner. */}
        <dl className="label col-span-full grid w-fit grid-cols-[auto_auto] gap-x-4 gap-y-2 text-ash md:col-span-4 md:col-start-9 lg:col-span-3 lg:col-start-9">
          <dt>Bengaluru</dt>
          <dd className="flex items-center gap-2 text-mist tabular">
            <span aria-hidden="true" className={cn("size-1.5 rounded-full bg-p2", "kv-live")} />
            <IstClock />
            <span className="text-ash">IST</span>
          </dd>
          <dt>Build</dt>
          <dd className="text-mist tabular">
            {b.href ? (
              <a href={b.href} className={linkClass} target="_blank" rel="noopener noreferrer">
                {b.label}
                <span className="visually-hidden"> (commit on GitHub, opens in a new tab)</span>
              </a>
            ) : (
              b.label
            )}
          </dd>
        </dl>
      </div>
    </footer>
  );
}

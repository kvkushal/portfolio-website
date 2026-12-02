"use client";

import { useId } from "react";
import { chapterById } from "@/content/chapters";
import { profile } from "@/content/profile";
import type { LinkRef } from "@/content/types";
import { ArrowUpRight, RadioIcon } from "@/components/icons";
import { buttonClass } from "@/components/ui";
import { dispatch } from "@/lib/actions";
import { chapterElementId } from "@/lib/ActionRouter";
import { SignalText } from "@/lib/motion/SignalText";
import { cn } from "@/lib/utils";
import { Grid } from "../Grid";
import { ContactForm } from "./ContactForm";

const ORDER: readonly LinkRef["kind"][] = ["email", "linkedin", "github", "resume"];

/** What a channel row shows: the address itself, without the scheme. */
function shown(link: LinkRef): string {
  if (link.kind === "email") return link.href.replace(/^mailto:/, "");
  if (link.kind === "resume") return link.href.split("/").pop() ?? link.href;
  return link.href.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
}

export function Radio({ full }: { full: boolean }) {
  const titleId = useId();
  const chapter = chapterById.radio;
  const links = ORDER.map((kind) => profile.links.find((l) => l.kind === kind)).filter(
    (l): l is LinkRef => l !== undefined,
  );

  return (
    <section
      id={chapterElementId("radio")}
      aria-labelledby={titleId}
      className={cn("relative", full ? "pt-[40vh] pb-[18vh]" : "border-t border-rule")}
    >
      <Grid className={full ? "" : "py-20 md:py-28"}>
        <div
          className={cn(
            "col-span-full grid gap-x-6 gap-y-14 md:grid-cols-12",
            full && "rounded-xs border border-rule bg-night/90 px-5 py-8 sm:px-8 md:px-10 md:py-12",
          )}
        >
          <div className="md:col-span-5">
            <p className="label flex items-center gap-3 text-ash">
              <span className="text-signal">{chapter.label}</span>
              <span aria-hidden="true" className="h-px w-8 bg-rule-strong" />
              <span>{chapter.kicker}</span>
            </p>
            <h2 id={titleId} className="mt-4 font-serif text-[clamp(3rem,6vw,5.5rem)] leading-[0.95] text-paper italic">
              <SignalText text="Box, box." duration={0.7} />
            </h2>
            <p className="mt-5 max-w-[38ch] text-[1.0625rem] leading-[1.6] text-mist">
              Email reaches me directly. If you would rather not open a mail app, the form works too.
            </p>

            <ul className="mt-9 border-t border-rule">
              {links.map((link) => {
                const external = link.kind === "github" || link.kind === "linkedin";
                const opensTab = external || link.kind === "resume";
                return (
                  <li key={link.kind} className="border-b border-rule">
                    <a
                      href={link.href}
                      target={opensTab ? "_blank" : undefined}
                      rel={opensTab ? "noopener noreferrer" : undefined}
                      className="group grid grid-cols-[5.5rem_minmax(0,1fr)_1rem] items-center gap-3 py-3.5 transition-colors hover:bg-panel/60"
                    >
                      <span className="label text-ash">{link.label}</span>
                      <span className="truncate font-mono text-sm text-paper">{shown(link)}</span>
                      <ArrowUpRight className="text-ash transition-colors group-hover:text-signal" />
                      {opensTab ? <span className="visually-hidden"> (opens in a new tab)</span> : null}
                    </a>
                  </li>
                );
              })}
            </ul>

            <div className="mt-9 flex flex-wrap items-center gap-x-5 gap-y-3">
              <button type="button" className={buttonClass("secondary")} onClick={() => dispatch({ type: "openRadio" })}>
                <RadioIcon className="text-signal" />
                Open the team radio
              </button>
              <p className="max-w-[34ch] text-sm leading-relaxed text-ash">
                Chip answers questions about my work from what this site says.
              </p>
            </div>
          </div>

          <div className="md:col-span-6 md:col-start-7 md:pt-9">
            <ContactForm />
          </div>
        </div>
      </Grid>
    </section>
  );
}

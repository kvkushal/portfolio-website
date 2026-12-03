import { profile } from "@/content/profile";
import { cn } from "@/lib/utils";

/** Skills from the resume, grouped. Shown in the About chapter. */
export function SkillsBoard({ className }: { className?: string }) {
  return (
    <section aria-labelledby="profile-skills" className={cn("rounded-xs border border-rule bg-night p-5 md:p-6", className)}>
      <h3 id="profile-skills" className="label text-signal">
        Skills
      </h3>
      <dl className="mt-5 grid gap-4">
        {profile.skills.map((g) => (
          <div key={g.group} className="grid gap-1.5 sm:grid-cols-[9.5rem_minmax(0,1fr)] sm:gap-4">
            <dt className="label pt-[0.3rem] text-ash">{g.group}</dt>
            <dd className="text-[0.9375rem] leading-relaxed text-paper">{g.items.join(" · ")}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

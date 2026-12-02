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

/** Leadership roles and awards. Shown in the Experience chapter under the stint chart. */
export function LeadershipAwards({ className }: { className?: string }) {
  return (
    <div className={cn("grid gap-px overflow-hidden rounded-xs border border-rule bg-rule lg:grid-cols-12", className)}>
      <section aria-labelledby="profile-leadership" className="bg-night p-5 md:p-6 lg:col-span-8">
        <h3 id="profile-leadership" className="label text-signal">
          Leadership
        </h3>
        <ul className="mt-5 grid gap-5 md:grid-cols-3 md:gap-6">
          {profile.leadership.map((l) => (
            <li key={`${l.role}-${l.org}`}>
              <p className="text-[0.9375rem] leading-snug text-paper">
                {l.role}, {l.org}
              </p>
              <p className="label mt-1.5 text-ash">{l.periodLabel}</p>
              <p className="mt-2 text-sm leading-relaxed text-mist">{l.note}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="profile-awards" className="bg-night p-5 md:p-6 lg:col-span-4">
        <h3 id="profile-awards" className="label text-signal">
          Awards
        </h3>
        <ul className="mt-5 grid gap-4">
          {profile.awards.map((a) => (
            <li key={a} className="text-[0.9375rem] leading-snug text-paper">
              {a}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

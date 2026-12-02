import { profile } from "@/content/profile";
import { cn } from "@/lib/utils";

const KINDS = ["resume", "github", "linkedin"] as const;

/** Resume and social links, always one tap away in the tower and phone bar. */
export function QuickLinks({ className }: { className?: string }) {
  const links = KINDS.map((kind) => profile.links.find((l) => l.kind === kind)).filter(
    (l): l is NonNullable<typeof l> => Boolean(l),
  );
  return (
    <ul className={cn("flex flex-wrap items-center gap-x-4 gap-y-1.5", className)} aria-label="Resume and profiles">
      {links.map((l) => (
        <li key={l.kind}>
          <a
            href={l.href}
            target="_blank"
            rel="noopener noreferrer"
            className="label inline-flex items-center gap-1 text-mist transition-colors hover:text-paper"
          >
            {l.label}
            <span aria-hidden="true" className="text-ash">
              ↗
            </span>
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

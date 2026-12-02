import type { ReactNode } from "react";

/** One full-width tool section on the lab page. Server component. */
export function Bench(props: {
  id: string;
  index: string;
  name: string;
  title: string;
  summary: ReactNode;
  /** Hardware or source line, e.g. "RA-02 (SX1278) · 433 MHz". */
  spec?: string;
  credit?: ReactNode;
  children: ReactNode;
}) {
  const { id, index, name, title, summary, spec, credit, children } = props;
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-6 border-t border-rule">
      <div className="mx-auto max-w-[1360px] px-5 py-16 md:px-10 md:py-24">
        <header className="grid grid-cols-12 gap-x-6 gap-y-4">
          <div className="col-span-12 md:col-span-4 lg:col-span-3">
            <p className="label text-mist">
              Tool {index} · {name}
            </p>
            {spec ? <p className="label mt-2 text-mist/80">{spec}</p> : null}
          </div>
          <div className="col-span-12 md:col-span-8 lg:col-span-9">
            <h2 id={`${id}-title`} className="text-[clamp(1.75rem,3.2vw,2.75rem)] leading-[1.05] font-semibold tracking-[-0.025em] text-balance">
              {title}
            </h2>
            <div className="mt-4 max-w-[68ch] text-[15px] leading-relaxed text-mist md:text-base">{summary}</div>
            {credit ? <p className="mt-3 text-[13px] text-mist/80">{credit}</p> : null}
          </div>
        </header>
        <div className="mt-10 md:mt-14">{children}</div>
      </div>
    </section>
  );
}

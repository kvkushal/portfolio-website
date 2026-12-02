"use client";

import { useEffect, useRef, useState } from "react";
import { EXAMPLES, FAMILIES, LANGUAGES, type G2PExample } from "@/features/g2p";
import { gsap } from "@/lib/motion/gsap";
import { VizFrame } from "./Frame";
import { useReducedMotion } from "./loop";

/** Examples with one Devanagari word per rule family; all are in the root layout's Devanagari font. */
const PICKS = ["hi-avaz", "mr-rushi", "hi-gunj"];

function pickExamples(): G2PExample[] {
  const chosen = PICKS.map((id) => EXAMPLES.find((e) => e.id === id)).filter((e): e is G2PExample => !!e);
  if (chosen.length) return chosen;
  return EXAMPLES.filter((e) => LANGUAGES[e.lang].script === "deva" && e.changes.length > 0).slice(0, 3);
}

const familyShort = new Map(FAMILIES.map((f) => [f.id, f.short]));
const PICKED = pickExamples();

/**
 * P2 G2P: a word from the project's lexicon splits into written syllables,
 * each syllable gives its baseline phonemes, and the folding rules then
 * rewrite the phonemes they cover (for example the nukta z becomes j).
 */
export function G2PViz({ active = true, className }: { active?: boolean; className?: string }) {
  const examples = PICKED;
  const [index, setIndex] = useState(0);
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const example = examples[index % Math.max(1, examples.length)];

  useEffect(() => {
    const el = root.current;
    if (!el || !example) return;
    const q = gsap.utils.selector(el);
    if (reduced) {
      gsap.set(q("[data-word], [data-chip], [data-rule]"), { opacity: 1, y: 0 });
      gsap.set(q("[data-seg]"), { marginRight: 12 });
      gsap.set(q("[data-from]"), { opacity: 0, y: -6 });
      gsap.set(q("[data-to]"), { opacity: 1, y: 0 });
      gsap.set(q("[data-changed]"), { borderColor: "var(--color-signal)" });
      return;
    }

    const many = examples.length > 1;
    const tl = gsap.timeline({
      paused: true,
      onComplete: () => (many ? setIndex((i) => (i + 1) % examples.length) : tl.restart()),
    });
    // Starting state lives in the timeline so a restart resets it.
    tl.set(el.children, { opacity: 1 }, 0)
      .set(q("[data-word]"), { opacity: 0 }, 0)
      .set(q("[data-seg]"), { marginRight: 0 }, 0)
      .set(q("[data-chip], [data-rule]"), { opacity: 0, y: -6 }, 0)
      .set(q("[data-to]"), { opacity: 0, y: 6 }, 0)
      .set(q("[data-from]"), { opacity: 1, y: 0 }, 0)
      .set(q("[data-changed]"), { borderColor: "var(--color-rule-strong)" }, 0)
      .to(q("[data-word]"), { opacity: 1, duration: 0.5, ease: "power1.out" }, 0.2)
      .to(q("[data-seg]"), { marginRight: 12, duration: 0.7, ease: "expoOut" }, 0.95)
      .to(q("[data-chip]"), { opacity: 1, y: 0, duration: 0.45, stagger: 0.05, ease: "expoOut" }, 1.45)
      .to(q("[data-changed]"), { borderColor: "var(--color-signal)", duration: 0.25 }, 2.7)
      .to(q("[data-from]"), { opacity: 0, y: -6, duration: 0.3, ease: "power2.in" }, 2.85)
      .to(q("[data-to]"), { opacity: 1, y: 0, duration: 0.45, ease: "expoOut" }, 3.05)
      .to(q("[data-rule]"), { opacity: 1, y: 0, duration: 0.45, stagger: 0.08, ease: "expoOut" }, 3.1)
      .to(el.children, { opacity: 0, duration: 0.4, ease: "power1.in" }, 6.1);
    // Paint the starting state now; the timeline repeats it on restart.
    gsap.set(q("[data-word]"), { opacity: 0 });
    gsap.set(q("[data-chip], [data-rule]"), { opacity: 0, y: -6 });
    gsap.set(q("[data-to]"), { opacity: 0, y: 6 });

    let onScreen = false;
    const update = () => {
      if (active && onScreen && !document.hidden) tl.play();
      else tl.pause();
    };
    const io = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      update();
    });
    io.observe(el);
    document.addEventListener("visibilitychange", update);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", update);
      tl.kill();
    };
  }, [example, examples.length, reduced, active]);

  if (!example) {
    return (
      <VizFrame className={className} title="G2P" description="Phoneme folding: 57 symbols into 39 classes with 19 rules.">
        <div className="label absolute inset-0 grid place-items-center text-mist">57 → 39 classes</div>
      </VizFrame>
    );
  }

  const lang = LANGUAGES[example.lang];
  // Index of each syllable's first phoneme in the whole word.
  const segments = example.segments.map((seg, i) => ({
    seg,
    start: example.segments.slice(0, i).reduce((sum, s) => sum + s.phonemes.length, 0),
  }));
  const changedAt = new Map(example.changes.map((c) => [c.index, c.rule]));
  const rules = [...new Map(example.changes.map((c) => [`${c.rule.from}>${c.rule.to}`, c.rule])).values()];

  return (
    <VizFrame
      className={className}
      title={`G2P · ${lang.tag}`}
      tag="Lexicon word"
      description={`${lang.name} word ${example.word} (${example.romanisation}, "${example.gloss}") split into syllables and baseline phonemes ${example.baseline.join(" ")}, then folded to ${example.folded.join(" ")}.`}
      footer={
        <>
          <span className="normal-case tracking-normal">
            {example.romanisation} · {example.gloss}
          </span>
          <span>57 → 39 classes · 19 rules</span>
        </>
      }
    >
      <div ref={root} key={example.id} className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-4">
        <div className="flex items-end justify-center">
          {segments.map(({ seg, start }, si) => (
            <div key={si} data-seg className="flex flex-col items-center">
              <span
                data-word
                lang={example.lang}
                className="font-deva text-[clamp(30px,13cqi,60px)] leading-[1.15] text-paper"
              >
                {seg.text}
              </span>
              <span className="mt-3 flex gap-1">
                {seg.phonemes.map((p, pi) => {
                  const rule = changedAt.get(start + pi);
                  return (
                    <span
                      key={pi}
                      data-chip
                      {...(rule ? { "data-changed": "" } : {})}
                      className="relative grid h-[22px] min-w-[22px] place-items-center rounded-xs border border-rule-strong px-1 font-mono text-[12px] leading-none text-paper"
                    >
                      {rule ? (
                        <>
                          <span data-from className="col-start-1 row-start-1">
                            {p}
                          </span>
                          <span data-to className="col-start-1 row-start-1 text-signal">
                            {seg.folded[pi]}
                          </span>
                        </>
                      ) : (
                        p
                      )}
                    </span>
                  );
                })}
              </span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap justify-center gap-x-3 gap-y-1">
          {rules.map((rule) => (
            <span key={rule.from} data-rule className="label text-mist">
              <span className="normal-case tracking-normal text-signal">
                {rule.from} → {rule.to}
              </span>{" "}
              {familyShort.get(rule.family)}
            </span>
          ))}
        </div>
      </div>
    </VizFrame>
  );
}

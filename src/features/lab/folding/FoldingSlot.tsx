"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { FAMILIES, FoldingViz, INVENTORY, RULES, foldSymbol } from "@/features/g2p";
import { useSite } from "@/lib/store";
import { BenchButton, Slider } from "../ui/controls";

const SYMBOLS = INVENTORY.length;
const CLASSES = new Set(INVENTORY.map((s) => foldSymbol(s.symbol))).size;
const FOLD_MS = 2400;

/** Fold progress 0..1 outside React: the viz polls it per frame, only the slider subscribes. */
function createProgress(initial: number) {
  let value = initial;
  let raf = 0;
  const listeners = new Set<() => void>();
  const set = (v: number) => {
    value = Math.min(1, Math.max(0, v));
    for (const l of listeners) l();
  };
  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  return {
    get: () => value,
    set,
    stop,
    /** Ease to target (0 or 1) after delayMs, taking longer the further it has to go. */
    animate(target: number, delayMs = 0) {
      stop();
      const from = value;
      const span = Math.abs(target - from);
      if (span === 0) return;
      const start = performance.now() + delayMs;
      const dur = FOLD_MS * span;
      const frame = (now: number) => {
        const u = Math.min(1, Math.max(0, (now - start) / dur));
        const e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
        set(from + (target - from) * e);
        raf = u < 1 ? requestAnimationFrame(frame) : 0;
      };
      raf = requestAnimationFrame(frame);
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}
type ProgressStore = ReturnType<typeof createProgress>;

/**
 * Tool 04: the G2P workstream's FoldingViz, driven by a scrub slider and a
 * Fold button. If the viz renders nothing, the 19 rules show as a table.
 */
export function FoldingSlot() {
  const reduced = useSite((s) => s.reducedMotion);
  const [store] = useState(() => createProgress(0));
  const vizRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    const el = vizRef.current;
    if (!el) return;
    const check = () => setEmpty(el.childElementCount === 0);
    const mo = new MutationObserver(check);
    mo.observe(el, { childList: true });
    const id = requestAnimationFrame(check);
    return () => {
      mo.disconnect();
      cancelAnimationFrame(id);
    };
  }, []);

  // Fold once, the first time the tool comes into view.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || reduced) return;
    let done = false;
    const io = new IntersectionObserver(
      (entries) => {
        if (done || !entries.some((e) => e.isIntersecting)) return;
        done = true;
        io.disconnect();
        if (store.get() === 0) store.animate(1, 500);
      },
      // Fires once the panel's top passes 60 % of the viewport, however tall the panel is.
      { rootMargin: "0px 0px -40% 0px", threshold: 0 },
    );
    io.observe(root);
    return () => {
      io.disconnect();
      store.stop();
    };
  }, [reduced, store]);

  return (
    <div ref={rootRef} className="overflow-hidden rounded-sm border border-rule bg-panel">
      {!empty && !reduced ? (
        <div className="flex flex-col gap-4 border-b border-rule p-5 sm:flex-row sm:items-end md:p-6">
          <FoldButton store={store} onFold={() => store.animate(1)} onUnfold={() => store.animate(0)} />
          <FoldSlider
            store={store}
            onScrub={(v) => {
              store.stop();
              store.set(v);
            }}
          />
        </div>
      ) : null}
      <div ref={vizRef} className="p-5 empty:hidden md:p-6">
        <FoldingViz getProgress={store.get} showTitle={false} />
      </div>
      {empty ? (
        <>
          <dl className="flex gap-8 border-b border-rule p-5 font-mono md:p-6">
            <div>
              <dt className="label text-mist/80">Symbols</dt>
              <dd className="mt-1 text-2xl tabular text-paper">{SYMBOLS}</dd>
            </div>
            <div>
              <dt className="label text-mist/80">Rules</dt>
              <dd className="mt-1 text-2xl tabular text-paper">{RULES.length}</dd>
            </div>
            <div>
              <dt className="label text-mist/80">Classes</dt>
              <dd className="mt-1 text-2xl tabular text-paper">{CLASSES}</dd>
            </div>
          </dl>
          <div className="grid gap-px bg-rule sm:grid-cols-2 lg:grid-cols-4">
            {FAMILIES.map((family) => (
              <div key={family.id} className="bg-panel p-5">
                <p className="label text-mist/80">{family.label}</p>
                <ul className="mt-3 flex flex-wrap gap-2 font-mono text-[13px] text-paper">
                  {RULES.filter((r) => r.family === family.id).map((r) => (
                    <li key={r.from} className="rounded-xs border border-rule-strong px-2 py-1">
                      {r.from} → {r.to}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

function FoldSlider({ store, onScrub }: { store: ProgressStore; onScrub: (v: number) => void }) {
  const p = useSyncExternalStore(store.subscribe, store.get, store.get);
  return (
    <Slider
      className="w-full sm:max-w-sm"
      label="Fold"
      value={Math.round(p * 100)}
      min={0}
      max={100}
      onChange={(v) => onScrub(v / 100)}
      format={(v) => `${v} %`}
    />
  );
}

function FoldButton({ store, onFold, onUnfold }: { store: ProgressStore; onFold: () => void; onUnfold: () => void }) {
  const folded = useSyncExternalStore(
    store.subscribe,
    () => store.get() > 0.5,
    () => false,
  );
  return (
    <BenchButton onClick={folded ? onUnfold : onFold} className="w-28 shrink-0">
      {folded ? "Unfold" : "Fold"}
    </BenchButton>
  );
}

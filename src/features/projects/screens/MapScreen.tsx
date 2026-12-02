"use client";

import { blend, CLASS_MIX, DISTRICT_CLASSES, VOLATILE_VARIANCE } from "../mini/aadhaar-grid";
import { DistrictGrid } from "../mini/AadhaarViz";
import { ScreenSurface } from "./Surface";

/**
 * SCREEN_MAP (1600 × 900): the Aadhaar N.E.X.U.S national view on the pit
 * wall. The live dashboard is a dark Streamlit app with a sidebar; this keeps
 * that layout. The grid is an illustration (43 x 15 cells, not one per
 * district): a scan scores the cells on the Digital Equity Index, a second
 * pass places each in one of the four classes and volatile cells are ringed.
 * The real count, 824 districts, is what the live dashboard shows.
 */

const METRICS = [
  { name: "Digital Equity Index", direction: "higher is better" },
  { name: "Access Health Score", direction: "higher is better" },
  { name: "Update Load Score", direction: "lower is better" },
  { name: "Stability Score", direction: "lower is better" },
] as const;

export function MapScreen({ active }: { active: boolean }) {
  return (
    <ScreenSurface
      name="SCREEN_MAP"
      label="Aadhaar N.E.X.U.S national view: an illustrative grid scored on the Digital Equity Index and placed in four classes. The dashboard covers 824 districts."
      className="flex bg-[#0e1117] font-sans text-[#fafafa]"
    >
      <aside className="flex w-[380px] flex-col bg-[#262730] px-10 py-11">
        <p className="text-[30px] leading-tight font-semibold">Aadhaar N.E.X.U.S</p>
        <p className="mt-2 text-[17px] leading-snug text-[#b6b8c0]">National Equity eXecution &amp; Utilization System</p>

        <p className="mt-10 text-[16px] text-[#b6b8c0]">Region</p>
        <div className="mt-2 flex items-center justify-between rounded-md bg-[#1b1c24] px-4 py-3 text-[19px]">
          National view
          <svg viewBox="0 0 12 8" className="h-2 w-3" aria-hidden="true">
            <path d="M1 1.5 6 6.5 11 1.5" fill="none" stroke="#fafafa" strokeWidth="1.6" />
          </svg>
        </div>

        <div className="mt-10 grid grid-cols-2 gap-6">
          <div>
            <p className="text-[16px] text-[#b6b8c0]">States and UTs</p>
            <p className="tabular mt-1 text-[48px] leading-none font-light">36</p>
          </div>
          <div>
            <p className="text-[16px] text-[#b6b8c0]">Districts</p>
            <p className="tabular mt-1 text-[48px] leading-none font-light">824</p>
          </div>
        </div>

        <p className="mt-11 text-[20px] font-semibold">Risk classes</p>
        <ul className="mt-4 space-y-3">
          {DISTRICT_CLASSES.map((c) => (
            <li
              key={c.id}
              className="flex items-center gap-3 rounded-md px-4 py-3 text-[18px]"
              style={{ background: blend("#262730", c.color, 0.16), color: blend("#fafafa", c.color, 0.35) }}
            >
              <span className="h-3 w-3 rounded-[2px]" style={{ background: blend("#8a9099", c.color, CLASS_MIX + 0.2) }} />
              {c.label}
            </li>
          ))}
        </ul>
        <p className="mt-auto text-[15px] leading-snug text-[#9a9ca6]">
          Rule-based classes. Scores are normalized within each state.
        </p>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col px-12 py-11">
        <div className="flex items-baseline justify-between">
          <p className="text-[40px] leading-none font-semibold tracking-[-0.01em]">District Digital Equity Index</p>
          <p className="rounded-md border border-[#3a3c48] px-3 py-1.5 font-mono text-[15px] tracking-[0.1em] text-[#b6b8c0] uppercase">
            Illustrative scores
          </p>
        </div>
        <p className="mt-3 text-[19px] text-[#b6b8c0]">
          One cell per district. The index combines access stress, update burden and stability risk into one score from 0 to 1.
        </p>

        <div className="mt-9">
          <DistrictGrid cols={43} rows={15} seed={23} loop={13} active={active} stillAt={9} className="h-auto w-full" />
        </div>

        <div className="mt-7 flex items-center gap-7 text-[17px] whitespace-nowrap text-[#d0d2d8]">
          <div className="flex items-center gap-3">
            <span className="font-mono text-[15px] text-[#9a9ca6]">0</span>
            <span className="flex h-3 w-[180px] overflow-hidden rounded-[2px]">
              {Array.from({ length: 10 }, (_, i) => (
                <span
                  key={i}
                  className="h-full flex-1"
                  style={{ background: `rgb(${38 + 16.3 * i} ${42 + 16.2 * i} ${49 + 15.9 * i})` }}
                />
              ))}
            </span>
            <span className="font-mono text-[15px] text-[#9a9ca6]">1</span>
            <span className="text-[#9a9ca6]">DEI</span>
          </div>
          {DISTRICT_CLASSES.map((c) => (
            <span key={c.id} className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-[2px]" style={{ background: blend("#8a9099", c.color, CLASS_MIX + 0.2) }} />
              {c.label}
            </span>
          ))}
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-3.5 rounded-full border-2 border-[#fafafa]" />
            Monthly variance &gt; {VOLATILE_VARIANCE}
          </span>
        </div>

        <div className="mt-auto grid grid-cols-2 gap-4 text-[18px]">
          <div className="rounded-md border border-[#2b2d38] px-5 py-4">
            <p className="text-[15px] text-[#9a9ca6]">Pipeline</p>
            <p className="mt-1.5">Records rolled up from pincode to district to state, with legacy district names mapped and missing months handled</p>
          </div>
          <div className="rounded-md border border-[#2b2d38] px-5 py-4">
            <p className="text-[15px] text-[#9a9ca6]">Each district view</p>
            <p className="mt-1.5">Assessment, recommended action and a downloadable PDF report</p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-4 gap-4">
          {METRICS.map((m) => (
            <div key={m.name} className="rounded-md bg-[#1b1c24] px-4 py-3.5">
              <p className="text-[17px] leading-tight">{m.name}</p>
              <p className="mt-1 text-[15px] text-[#9a9ca6]">{m.direction}</p>
            </div>
          ))}
        </div>
      </main>
    </ScreenSurface>
  );
}

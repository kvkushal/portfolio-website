"use client";

import { useRef } from "react";
import { useLoop } from "../mini/loop";
import { easeOut, span } from "../mini/math";
import { ScreenSurface } from "./Surface";

/**
 * SCREEN_STRATEGY (1600 × 900): the F1 Race Predictor on the pit wall,
 * showing the app's own prediction for round 5 of 2025, the Saudi Arabian
 * Grand Prix: the predicted race order, podium chances for the top three,
 * the constructor order and the weather it used. Every row is transcribed
 * from the app's screenshot (public/projects/f1/prediction-results.png on
 * the old site). The board fills in as if the models just ran, then holds.
 */

const ROW_H = 29;
const LOOP = 12.5;

const TEAM_COLOUR = {
  McLaren: "#ff8000",
  Ferrari: "#e8002d",
  "Red Bull Racing": "#3671c6",
  Mercedes: "#27f4d2",
  Williams: "#64c4ff",
  "Kick Sauber": "#52e252",
  Alpine: "#ff87bc",
  "Aston Martin": "#229971",
  "Racing Bulls": "#6692ff",
  "Haas F1 Team": "#b6babd",
} as const;

type Team = keyof typeof TEAM_COLOUR;

interface Entry {
  number: number;
  driver: string;
  team: Team;
  /** Podium probability in percent; the app shows it for the top three. */
  podium?: number;
}

const ORDER: readonly Entry[] = [
  { number: 81, driver: "Oscar Piastri", team: "McLaren", podium: 67 },
  { number: 4, driver: "Lando Norris", team: "McLaren", podium: 62 },
  { number: 16, driver: "Charles Leclerc", team: "Ferrari", podium: 50 },
  { number: 1, driver: "Max Verstappen", team: "Red Bull Racing" },
  { number: 63, driver: "George Russell", team: "Mercedes" },
  { number: 44, driver: "Lewis Hamilton", team: "Ferrari" },
  { number: 55, driver: "Carlos Sainz", team: "Williams" },
  { number: 22, driver: "Yuki Tsunoda", team: "Red Bull Racing" },
  { number: 12, driver: "Andrea Kimi Antonelli", team: "Mercedes" },
  { number: 27, driver: "Nico Hulkenberg", team: "Kick Sauber" },
  { number: 10, driver: "Pierre Gasly", team: "Alpine" },
  { number: 23, driver: "Alex Albon", team: "Williams" },
  { number: 14, driver: "Fernando Alonso", team: "Aston Martin" },
  { number: 30, driver: "Liam Lawson", team: "Racing Bulls" },
  { number: 31, driver: "Esteban Ocon", team: "Haas F1 Team" },
  { number: 87, driver: "Oliver Bearman", team: "Haas F1 Team" },
  { number: 6, driver: "Isack Hadjar", team: "Racing Bulls" },
  { number: 18, driver: "Lance Stroll", team: "Aston Martin" },
  { number: 7, driver: "Jack Doohan", team: "Alpine" },
  { number: 5, driver: "Gabriel Bortoleto", team: "Kick Sauber" },
];

const CONSTRUCTORS: readonly Team[] = [
  "McLaren",
  "Ferrari",
  "Red Bull Racing",
  "Mercedes",
  "Williams",
  "Kick Sauber",
  "Alpine",
  "Aston Martin",
  "Racing Bulls",
  "Haas F1 Team",
];

const INPUTS = [
  "Qualifying times for the 2025 season",
  "Track-type strengths: street, technical, power",
  "Championship form",
  "Trained models: driver position, constructor position",
] as const;

const COLUMNS = "grid-cols-[64px_64px_minmax(0,1fr)_210px_150px]";

export function StrategyScreen({ active }: { active: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const rows = useRef<(HTMLDivElement | null)[]>([]);
  const chances = useRef<(HTMLSpanElement | null)[]>([]);
  const status = useRef<HTMLSpanElement>(null);
  const lastStatus = useRef("");

  const frame = (time: number) => {
    const t = time % LOOP;
    // Clear the board just before the loop restarts, then fill it top to bottom.
    const out = span(t, LOOP - 0.9, LOOP - 0.1);
    ORDER.forEach((e, i) => {
      const el = rows.current[i];
      if (!el) return;
      const start = 0.8 + i * 0.09;
      const k = easeOut(span(t, start, start + 0.45)) * (1 - out);
      el.style.opacity = k.toFixed(3);
      el.style.transform = `translateX(${((1 - k) * -14).toFixed(2)}px)`;
      const chance = chances.current[i];
      if (chance && e.podium) {
        const c = easeOut(span(t, 2.9, 4.1)) * (1 - out);
        chance.textContent = `${Math.round(e.podium * c)}%`;
      }
    });
    const label = t < 0.8 || t >= LOOP - 0.9 ? "Running the models" : "Predicted race order";
    if (label !== lastStatus.current && status.current) {
      status.current.textContent = label;
      lastStatus.current = label;
    }
  };

  useLoop(root, frame, { active, stillAt: 7 });

  return (
    <ScreenSurface
      name="SCREEN_STRATEGY"
      label="Race predictor board for the 2025 Saudi Arabian Grand Prix: the predicted race order of all twenty drivers, with podium chances for the top three, the constructor order and the weather."
      className="bg-[#0b0d10] font-sans text-[#eceded]"
    >
      <div ref={root} className="absolute inset-0 flex flex-col px-12 py-10">
        <header className="flex items-end justify-between border-b border-[#23272e] pb-5">
          <div>
            <p className="font-mono text-[16px] tracking-[0.14em] text-[#5e656d] uppercase">Round 5 · 2025 season</p>
            <p className="mt-2 text-[38px] leading-none font-semibold tracking-[-0.01em]">
              Saudi Arabian Grand Prix · <span ref={status}>Predicted race order</span>
            </p>
          </div>
          <p className="font-mono text-[15px] tracking-[0.12em] text-[#5e656d] uppercase">Output from the app</p>
        </header>

        <div className="mt-6 grid flex-1 grid-cols-[minmax(0,1fr)_440px] gap-12">
          <section>
            <div className={`grid ${COLUMNS} gap-x-5 pb-2 font-mono text-[14px] tracking-[0.12em] text-[#5e656d] uppercase`}>
              <span>Pos</span>
              <span>No.</span>
              <span>Driver</span>
              <span>Team</span>
              <span className="text-right">Podium chance</span>
            </div>
            <div className="relative" style={{ height: ORDER.length * ROW_H }}>
              {ORDER.map((e, i) => (
                <div
                  key={e.driver}
                  ref={(el) => void (rows.current[i] = el)}
                  className={`absolute inset-x-0 grid ${COLUMNS} items-center gap-x-5 border-b border-[#16191d]`}
                  style={{ top: i * ROW_H, height: ROW_H, boxShadow: `inset 3px 0 0 ${TEAM_COLOUR[e.team]}` }}
                >
                  <span className="tabular pl-3 font-mono text-[18px] text-[#9aa1a9]">P{i + 1}</span>
                  <span className="tabular font-mono text-[18px] font-medium" style={{ color: TEAM_COLOUR[e.team] }}>
                    {e.number}
                  </span>
                  <span className="truncate text-[19px] font-medium">{e.driver}</span>
                  <span className="truncate text-[16px]" style={{ color: TEAM_COLOUR[e.team] }}>
                    {e.team}
                  </span>
                  <span className="text-right">
                    {e.podium ? (
                      <span
                        ref={(el) => void (chances.current[i] = el)}
                        className="tabular inline-block min-w-[64px] rounded-[4px] bg-[#2a2410] px-2 py-0.5 text-center font-mono text-[16px] text-[#f5c542]"
                      >
                        {e.podium}%
                      </span>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <aside className="flex flex-col gap-5">
            <div className="rounded-[6px] border border-[#23272e] bg-[#111317] px-6 py-5">
              <p className="font-mono text-[14px] tracking-[0.14em] text-[#5e656d] uppercase">Weather for round 5</p>
              <div className="mt-4 grid grid-cols-3 gap-4">
                {[
                  ["Air", "28", "°C"],
                  ["Track", "36", "°C"],
                  ["Humidity", "28", "%"],
                ].map(([k, v, u]) => (
                  <div key={k}>
                    <p className="text-[16px] text-[#9aa1a9]">{k}</p>
                    <p className="tabular mt-1 font-mono text-[34px] leading-none font-light">
                      {v}
                      <span className="ml-1 text-[18px] text-[#9aa1a9]">{u}</span>
                    </p>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[17px] text-[#9aa1a9]">Clear · OpenWeatherMap</p>
            </div>

            <div className="rounded-[6px] border border-[#23272e] bg-[#111317] px-6 py-5">
              <p className="font-mono text-[14px] tracking-[0.14em] text-[#5e656d] uppercase">Constructor order</p>
              <ol className="mt-3 grid grid-flow-col grid-cols-2 grid-rows-5 gap-x-6 gap-y-2">
                {CONSTRUCTORS.map((team, i) => (
                  <li key={team} className="flex items-center gap-3 text-[17px] leading-snug">
                    <span className="tabular w-5 font-mono text-[#5e656d]">{i + 1}</span>
                    <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: TEAM_COLOUR[team] }} />
                    <span className="truncate">{team}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="rounded-[6px] border border-[#23272e] bg-[#111317] px-6 py-5">
              <p className="font-mono text-[14px] tracking-[0.14em] text-[#5e656d] uppercase">Inputs, in priority order</p>
              <ol className="mt-3 space-y-2.5">
                {INPUTS.map((input, i) => (
                  <li key={input} className="flex gap-3 text-[18px] leading-snug">
                    <span className="tabular font-mono text-[#ff5a1f]">{i + 1}</span>
                    {input}
                  </li>
                ))}
              </ol>
            </div>
          </aside>
        </div>

        <footer className="mt-5 border-t border-[#23272e] pt-4 font-mono text-[15px] text-[#5e656d]">
          LightGBM models behind a FastAPI backend · data from FastF1, the Ergast API and OpenWeatherMap
        </footer>
      </div>
    </ScreenSurface>
  );
}

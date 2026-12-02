import { FallDetectorTool } from "./fall/FallDetector";
import { FALL } from "./fall/detector";
import { FoldingSlot } from "./folding/FoldingSlot";
import { LabSceneMode } from "./LabSceneMode";
import { LabTelemetry } from "./LabTelemetry";
import { AirtimeCalculator } from "./lora/AirtimeCalculator";
import { PpgPlayground } from "./ppg/PpgPlayground";
import { PPG } from "./ppg/pipeline";
import { HALO_BINARY_BYTES, HALO_TEXT_BYTES, haloSettings, timeOnAir } from "./lora/airtime";
import { Bench } from "./ui/Bench";
import { fmt } from "./ui/format";

const TOOLS = [
  { id: "tool-lora", index: "01", name: "LoRa airtime", hint: "Semtech time-on-air formula" },
  { id: "tool-ppg", index: "02", name: "PPG filter", hint: "Band-pass and beat checks" },
  { id: "tool-fall", index: "03", name: "Fall detector", hint: "Impact, stillness, turn" },
  { id: "tool-folding", index: "04", name: "Phoneme folding", hint: "57 symbols into 39" },
] as const;

/** The /lab page: tools taken from HALO's firmware and the G2P project. */
export function Lab() {
  const binaryMs = timeOnAir(haloSettings(HALO_BINARY_BYTES)).totalMs;
  const textMs = timeOnAir(haloSettings(HALO_TEXT_BYTES)).totalMs;

  return (
    <main id="main" className="min-h-dvh bg-night pb-24">
      <LabTelemetry />
      <LabSceneMode />
      <header className="mx-auto max-w-[1360px] px-5 pt-28 pb-14 md:px-10 md:pt-36 md:pb-20">
        <p className="label text-mist/80">Kushal KV · Lab</p>
        <div className="mt-6 grid grid-cols-12 items-end gap-x-6 gap-y-6">
          <h1 className="col-span-12 text-display font-semibold md:col-span-5">Lab</h1>
          <div className="col-span-12 md:col-span-7 md:pb-3">
            <p className="max-w-[46ch] text-lg leading-snug text-mist md:text-xl">
              Four tools built from HALO&apos;s firmware and the G2P project at Samsung R&amp;D. Each one runs the same formulas and
              thresholds as the original code, in your browser.
            </p>
            <p className="mt-4 max-w-[60ch] text-[13px] leading-relaxed text-mist/80">
              HALO was a team capstone I worked on with Hemanth Raj MV and Rohan R. G2P was a team project during my internship at
              Samsung R&amp;D Institute India.
            </p>
          </div>
        </div>
        <nav aria-label="Tools on this page" className="mt-14 grid grid-cols-2 border-t border-rule md:grid-cols-4">
          {TOOLS.map((t, i) => (
            <a
              key={t.id}
              href={`#${t.id}`}
              className={`group flex flex-col gap-1 border-rule py-4 pr-4 ${i % 2 === 1 ? "pl-4" : ""} ${i > 0 ? "md:border-l md:pl-4" : ""} ${i % 2 === 1 ? "border-l" : ""} ${i > 1 ? "border-t md:border-t-0" : ""}`}
            >
              <span className="label text-mist/80 transition-colors group-hover:text-signal">{t.index}</span>
              <span className="text-[15px] font-medium text-paper">{t.name}</span>
              <span className="text-[13px] text-mist">{t.hint}</span>
            </a>
          ))}
        </nav>
      </header>

      <Bench
        id="tool-lora"
        index="01"
        name="LoRa airtime"
        spec="RA-02 (SX1278) · 433 MHz"
        title="LoRa time on air"
        summary={
          <p>
            HALO&apos;s chest strap sends its readings to the gateway over LoRa. Switching from a text packet to a {HALO_BINARY_BYTES}-byte binary
            one cut each packet from {fmt(textMs, 1)}&nbsp;ms to {fmt(binaryMs, 1)}&nbsp;ms on air. The calculator uses the Semtech SX127x
            time-on-air formula, and the two HALO buttons load the chest strap&apos;s radio settings.
          </p>
        }
      >
        <AirtimeCalculator />
      </Bench>

      <Bench
        id="tool-ppg"
        index="02"
        name="PPG filter"
        spec={`MAX30102 · IR · ${PPG.FS} Hz`}
        title="Heart rate from a noisy PPG"
        summary={
          <p>
            The arm strap reads a MAX30102 pulse sensor {PPG.FS} times a second. The vendor&apos;s heart-rate algorithm was off by up to 65&nbsp;bpm,
            so the firmware has its own pipeline: a {PPG.HP_HZ} to {PPG.LP_HZ}&nbsp;Hz band-pass, a peak detector with a {PPG.REFRACTORY_S}&nbsp;s
            refractory period, beat-interval checks and a motion gate that holds the value while the arm moves. In lab tests it stayed within
            2&nbsp;bpm of a Samsung Galaxy Watch for 5 people at rest. Below, a TypeScript port of that pipeline runs on a synthetic signal.
          </p>
        }
      >
        <PpgPlayground />
      </Bench>

      <Bench
        id="tool-fall"
        index="03"
        name="Fall detector"
        spec="MPU6050 · 100 Hz · ±16 g"
        title="Three-stage fall detection"
        summary={
          <p>
            A hard knock on the arm looks like a fall for a moment. The arm strap confirms a fall only when an impact or a free fall is
            followed by {FALL.STILL_MS / 1000}&nbsp;s of stillness and by evidence: the arm turned at least {FALL.ORIENT_DEG}°, the impact
            reached {FALL.STRONG_G}&nbsp;g, or the free fall lasted {FALL.LONG_FF_MS}&nbsp;ms or longer. Fling the virtual strap, replay the test
            data from the report, or use your phone&apos;s motion sensors.
          </p>
        }
      >
        <FallDetectorTool />
      </Bench>

      <Bench
        id="tool-folding"
        index="04"
        name="Phoneme folding"
        spec="Hindi · Gujarati · Marathi"
        title="57 phonemes into 39"
        summary={
          <p>
            The G2P model turns Hindi, Gujarati and Marathi words into phonemes for text-to-speech. Nineteen folding rules merge long and short
            vowels, nukta variants, regional or rare symbols and nasals, so the inventory goes from 57 symbols to 39 classes. Phoneme error
            rate was 0.03% before folding and 0.08% after.
          </p>
        }
        credit="Team project at Samsung R&D Institute India."
      >
        <FoldingSlot />
      </Bench>
    </main>
  );
}

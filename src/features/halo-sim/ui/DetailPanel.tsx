"use client";

import { memo, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  BASE_LAT,
  BASE_LON,
  DISPLAY_BANDS,
  M_PER_DEG_LAT,
  TH,
  TX_INTERVAL_S,
  type AlertEvent,
  type HistoryPoint,
  type LiveRecord,
  type ResponderView,
} from "../engine";
import { AlertRow } from "./AlertLog";
import {
  activityTone,
  aqBand,
  aqValue,
  armValue,
  coBand,
  coValue,
  coreBand,
  coreValue,
  fmtAgo,
  fmtBool,
  fmtNum,
  heatIndexValue,
  heatTone,
  hrBand,
  hueVar,
  ppgValue,
  psiTone,
  psiValue,
  responderStatus,
  spo2Band,
  stillBand,
  twaBand,
  twaValue,
  warmupText,
  type Value,
} from "./format";
import { Icon, TYPE_ICON } from "./icons";
import { Banner, BandGauge, Card, Empty, Flag, Row, SevChip, Stat, StatusBadge, type GaugeZone } from "./primitives";
import { SCENARIO_LABEL } from "./scenarioLabels";
import { TimeChart, type Band, type RefLine, type Series } from "./TimeChart";

/**
 * Responder detail with VITALS / ENVIRONMENT / MOVEMENT / DEVICE / ALERTS
 * tabs (components/DeepDivePanel.js and the *Tab.js files).
 */

const CHART_POINTS = 120;

const TABS = [
  ["vitals", "Vitals"],
  ["environment", "Environment"],
  ["movement", "Movement"],
  ["device", "Device"],
  ["alerts", "Alerts"],
] as const;
type TabKey = (typeof TABS)[number][0];

type S = Series<HistoryPoint>;

// Constant chart props keep the memoised charts from re-rendering for nothing.
const HR_SERIES: readonly S[] = [{ key: "hr", name: "HR", color: "var(--hc-red-fill)", get: (p) => p.hr, unit: "bpm", digits: 0 }];
const HR_LINES: readonly RefLine[] = [
  { y: TH.HR_CRITICAL, label: `P0 > ${TH.HR_CRITICAL}`, color: "var(--hc-red)", above: true },
  { y: TH.HR_HIGH, label: `P1 > ${TH.HR_HIGH}`, color: "var(--hc-amber)" },
  { y: TH.HR_LOW, label: `P1 < ${TH.HR_LOW}`, color: "var(--hc-amber)", above: true },
];
const SPO2_SERIES: readonly S[] = [{ key: "spo2", name: "SpO₂", color: "var(--hc-blue-fill)", get: (p) => p.spo2, unit: "%", digits: 0 }];
const SPO2_LINES: readonly RefLine[] = [
  { y: TH.SPO2_WARNING, label: `P1 < ${TH.SPO2_WARNING}`, color: "var(--hc-amber)", above: true },
  { y: TH.SPO2_CRITICAL, label: `P0 < ${TH.SPO2_CRITICAL}`, color: "var(--hc-red)" },
];
const CORE_SERIES: readonly S[] = [
  { key: "core", name: "Core (est.)", color: "var(--hc-orange-fill)", get: (p) => p.core, unit: "°C", digits: 2 },
];
const CORE_LINES: readonly RefLine[] = [
  { y: TH.CORE_WARNING, label: `P1 > ${TH.CORE_WARNING}`, color: "var(--hc-amber)" },
  { y: TH.CORE_CRITICAL, label: `P0 > ${TH.CORE_CRITICAL}`, color: "var(--hc-red)", above: true },
];
const PSI_SERIES: readonly S[] = [{ key: "psi", name: "PSI", color: "var(--hc-purple-fill)", get: (p) => p.psi, unit: "/10", digits: 1 }];
const PSI_BANDS: readonly Band[] = [
  { y1: 5, y2: 7, fill: "var(--hc-amber-fill)", opacity: 0.08 },
  { y1: 7, y2: 9, fill: "var(--hc-orange-fill)", opacity: 0.1 },
  { y1: 9, y2: 10, fill: "var(--hc-red-fill)", opacity: 0.1 },
];
const CO_SERIES: readonly S[] = [
  { key: "co", name: "CO", color: "var(--hc-orange-fill)", get: (p) => p.co, unit: "ppm", digits: 1 },
  { key: "twa", name: "15-min TWA", color: "var(--hc-text-muted)", get: (p) => p.twa, unit: "ppm", digits: 1, dashed: true },
];
const CO_LINES: readonly RefLine[] = [
  { y: TH.CO_WARNING_PPM, label: `P1 > ${TH.CO_WARNING_PPM}`, color: "var(--hc-amber)" },
  { y: TH.CO_CRITICAL_PPM, label: `P0 > ${TH.CO_CRITICAL_PPM}`, color: "var(--hc-red)" },
];
const AQ_SERIES: readonly S[] = [{ key: "aq", name: "Index", color: "var(--hc-purple-fill)", get: (p) => p.aq, digits: 0 }];
const AQ_BANDS: readonly Band[] = [
  { y1: DISPLAY_BANDS.AQ_MODERATE, y2: TH.AQI_POOR, fill: "var(--hc-purple-fill)", opacity: 0.05 },
  { y1: TH.AQI_POOR, y2: TH.AQI_HAZARDOUS, fill: "var(--hc-purple-fill)", opacity: 0.11 },
  { y1: TH.AQI_HAZARDOUS, y2: 500, fill: "var(--hc-amber-fill)", opacity: 0.14 },
];
const AQ_LINES: readonly RefLine[] = [{ y: TH.AQI_HAZARDOUS, label: `P1 > ${TH.AQI_HAZARDOUS}`, color: "var(--hc-amber)" }];
const HEAT_SERIES: readonly S[] = [
  { key: "heat", name: "Heat index", color: "var(--hc-orange-fill)", get: (p) => p.heat, unit: "°C", digits: 1 },
  { key: "temp", name: "Ambient", color: "var(--hc-text-muted)", get: (p) => p.temp, unit: "°C", digits: 1, dashed: true },
  { key: "hum", name: "Humidity", color: "var(--hc-teal-fill)", get: (p) => p.hum, unit: "%", digits: 0, axis: "right" },
];
const HEAT_LINES: readonly RefLine[] = [
  { y: TH.HEAT_DANGER, label: `P1 ${TH.HEAT_DANGER}`, color: "var(--hc-amber)" },
  { y: TH.HEAT_EXTREME, label: `P0 ${TH.HEAT_EXTREME}`, color: "var(--hc-red)", discard: true },
];
const ACT_SERIES: readonly S[] = [{ key: "act", name: "Activity", color: "var(--hc-blue-fill)", get: (p) => p.act, unit: "mg", digits: 0 }];
const ACT_BANDS: readonly Band[] = [
  { y1: DISPLAY_BANDS.ACT_LIGHT_MG, y2: DISPLAY_BANDS.ACT_MODERATE_MG, fill: "var(--hc-blue-fill)", opacity: 0.05 },
  { y1: DISPLAY_BANDS.ACT_MODERATE_MG, y2: DISPLAY_BANDS.ACT_VIGOROUS_MG, fill: "var(--hc-blue-fill)", opacity: 0.1 },
  { y1: DISPLAY_BANDS.ACT_VIGOROUS_MG, y2: 2000, fill: "var(--hc-blue-fill)", opacity: 0.16 },
];
const ACCEL_SERIES: readonly S[] = [
  { key: "accel", name: "|a|", color: "var(--hc-purple-fill)", get: (p) => p.accel, unit: "g", digits: 2 },
];
const HR_DOMAIN = [30, 200] as const;
const SPO2_DOMAIN = [80, 100] as const;
const CORE_DOMAIN = [36, 40.5] as const;
const PSI_DOMAIN = [0, 10] as const;
const FROM_ZERO = [0, "auto"] as const;
const AQ_DOMAIN = [0, 500] as const;
const PERCENT = [0, 100] as const;
const CO_ZONES: readonly GaugeZone[] = [
  { to: TH.CO_WARNING_PPM, fill: "var(--hc-green-fill)" },
  { to: DISPLAY_BANDS.CO_PEL_PPM, fill: "var(--hc-amber-fill)" },
  { to: TH.CO_CRITICAL_PPM, fill: "var(--hc-orange-fill)" },
  { to: 250, fill: "var(--hc-red-fill)" },
];
const STILL_ZONES: readonly GaugeZone[] = [
  { to: TH.NO_MOTION_P1_S, fill: "var(--hc-green-fill)" },
  { to: TH.NO_MOTION_P0_S, fill: "var(--hc-amber-fill)" },
  { to: 90, fill: "var(--hc-red-fill)" },
];

const M_PER_DEG_LON = 111_320.0 * Math.cos((BASE_LAT * Math.PI) / 180);
const CP: readonly [number, number] = [-50, 46];
const POINTS16 = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

/** Distance and bearing from the command post, e.g. "86 m at 142° SE". */
function fromCp(r: LiveRecord): string {
  if (r.lat === undefined || r.lon === undefined) return "--";
  const x = (r.lon - BASE_LON) * M_PER_DEG_LON - CP[0];
  const y = (r.lat - BASE_LAT) * M_PER_DEG_LAT - CP[1];
  const d = Math.hypot(x, y);
  const b = ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
  return `${Math.round(d)} m at ${String(Math.round(b) % 360).padStart(3, "0")}° ${POINTS16[Math.round(b / 22.5) % 16]} of CP`;
}

function spanText(points: readonly HistoryPoint[]): string {
  if (points.length < 2) return points.length === 1 ? "1 reading" : "no readings yet";
  return `last ${fmtAgo(points[points.length - 1].t - points[0].t)}`;
}

function ChartCard({ title, span, children }: { title: string; span: string; children: ReactNode }) {
  return (
    <Card title={title} meta={span}>
      {children}
    </Card>
  );
}

interface TabProps {
  r: ResponderView;
  live: LiveRecord;
  points: readonly HistoryPoint[];
  span: string;
  formatT: (t: number) => string;
  now: number;
  compact: boolean;
}

function VitalsTab({ live, points, span, formatT }: TabProps) {
  const hr = ppgValue(live, "hr");
  const spo2 = ppgValue(live, "spo2");
  const core = coreValue(live);
  const psi = psiValue(live);
  return (
    <>
      <div className="hc-stat-grid">
        <Stat label="Heart rate" v={hr} unit="bpm" tone={hrBand(hr.value)} />
        <Stat label="SpO₂" v={spo2} unit="%" tone={spo2Band(spo2.value)} />
        <Stat label="Core temp (est.)" v={core} unit="°C" tone={coreBand(core.value)} />
        <Stat label="PSI" v={psi} unit="/ 10" tone={psiTone(psi.value)} />
      </div>
      {live.armOk !== false ? (
        <div className="hc-flags">
          <Flag state={live.skin === true ? "ok" : live.skin === false ? "off" : "unknown"}>
            {live.skin === true ? "On skin" : live.skin === false ? "Not on skin" : "Skin --"}
          </Flag>
          {live.ppgMotion ? <Flag state="warn">Motion hold</Flag> : null}
          <Flag state={live.ppgQ === undefined ? "unknown" : live.ppgQ >= 40 ? "ok" : "off"}>PPG quality {fmtNum(live.ppgQ)}</Flag>
        </div>
      ) : null}
      <ChartCard title="Heart rate" span={span}>
        <TimeChart
          points={points}
          series={HR_SERIES}
          yDomain={HR_DOMAIN}
          refLines={HR_LINES}
          formatT={formatT}
          height={120}
          ariaLabel={`Heart rate, ${span}. Latest ${hr.text} bpm; P1 above ${TH.HR_HIGH}, P0 above ${TH.HR_CRITICAL}.`}
        />
      </ChartCard>
      <ChartCard title="SpO₂" span={span}>
        <TimeChart
          points={points}
          series={SPO2_SERIES}
          yDomain={SPO2_DOMAIN}
          refLines={SPO2_LINES}
          formatT={formatT}
          height={100}
          ariaLabel={`SpO2, ${span}. Latest ${spo2.text} %; P1 below ${TH.SPO2_WARNING}, P0 below ${TH.SPO2_CRITICAL}.`}
        />
      </ChartCard>
      <ChartCard title="Core temperature (est.)" span={span}>
        <TimeChart
          points={points}
          series={CORE_SERIES}
          yDomain={CORE_DOMAIN}
          refLines={CORE_LINES}
          formatT={formatT}
          height={100}
          ariaLabel={`Estimated core temperature, ${span}. Latest ${core.text} °C; P1 above ${TH.CORE_WARNING}, P0 above ${TH.CORE_CRITICAL}.`}
        />
      </ChartCard>
      <ChartCard title="Physiological strain (PSI)" span={span}>
        <TimeChart
          points={points}
          series={PSI_SERIES}
          yDomain={PSI_DOMAIN}
          bands={PSI_BANDS}
          formatT={formatT}
          height={100}
          ariaLabel={`Physiological strain index, ${span}. Latest ${psi.text} of 10.`}
        />
      </ChartCard>
    </>
  );
}

function EnvironmentTab({ live, points, span, formatT }: TabProps) {
  const co = coValue(live, live.co !== undefined && live.co >= 100 ? 0 : 1);
  const twa = twaValue(live, 1);
  const aq = aqValue(live);
  const hi = heatIndexValue(live, 1);
  const amb = armValue(live, "temp", "bme", 1);
  const hum = armValue(live, "hum", "bme", 0);
  const pres = armValue(live, "pressure", "bme", 1);
  const balt = armValue(live, "bmeAlt", "bme", 0);
  const coB = coBand(co.value, live.coSat);
  const fire = live.activeAlerts.find((a) => a.type === "FIRE_SUSPECTED");
  const withUnit = (v: Value, unit: string) => (v.value !== null ? `${v.text} ${unit}` : v.text);
  return (
    <>
      {fire ? (
        <Banner tone="p1" icon="flame">
          {fire.reason}
        </Banner>
      ) : null}
      <Card title="Carbon monoxide" icon="wind">
        <div className="hc-stat-grid">
          <Stat label="CO now" v={co} unit="ppm" tone={coB} big />
          <Stat label="15-min TWA" v={twa} unit="ppm" tone={twaBand(twa.value)} />
        </div>
        <BandGauge
          value={co.value}
          max={250}
          zones={CO_ZONES}
          ticks={[TH.CO_WARNING_PPM, DISPLAY_BANDS.CO_PEL_PPM, TH.CO_CRITICAL_PPM]}
          label={`CO ${co.text} ppm`}
        />
        <TimeChart
          points={points}
          series={CO_SERIES}
          yDomain={FROM_ZERO}
          refLines={CO_LINES}
          formatT={formatT}
          height={130}
          ariaLabel={`CO and 15-minute average, ${span}. Latest ${co.text} ppm; P1 above ${TH.CO_WARNING_PPM}, P0 above ${TH.CO_CRITICAL_PPM}.`}
        />
      </Card>
      <Card title="Air quality" icon="cloudFog" meta={span}>
        <Stat label="Air index (MQ135, relative)" v={aq} tone={aqBand(aq.value)} />
        <TimeChart
          points={points}
          series={AQ_SERIES}
          yDomain={AQ_DOMAIN}
          bands={AQ_BANDS}
          refLines={AQ_LINES}
          formatT={formatT}
          height={100}
          ariaLabel={`Air quality index, ${span}. Latest ${aq.text}; P1 above ${TH.AQI_HAZARDOUS}.`}
        />
      </Card>
      <Card title="Heat" icon="thermometerSun">
        <div className="hc-stat-grid">
          <Stat label="Heat index" v={hi} unit="°C" tone={heatTone(hi.value)} big />
          <div className="hc-rows">
            <Row label="Ambient" value={withUnit(amb, "°C")} note={amb.note} />
            <Row label="Humidity" value={withUnit(hum, "%")} note={hum.note} />
          </div>
        </div>
        <TimeChart
          points={points}
          series={HEAT_SERIES}
          refLines={HEAT_LINES}
          yDomainRight={PERCENT}
          formatT={formatT}
          height={120}
          ariaLabel={`Heat index, ambient temperature and humidity, ${span}. Latest heat index ${hi.text} °C; P1 from ${TH.HEAT_DANGER}.`}
        />
      </Card>
      <Card title="Atmosphere" icon="mountain">
        <div className="hc-rows">
          <Row label="Pressure" value={withUnit(pres, "hPa")} note={pres.note} />
          <Row label="Barometric altitude" value={withUnit(balt, "m")} note={balt.note} />
          <Row
            label="GPS altitude"
            value={live.alt !== undefined ? `${fmtNum(live.alt)} m` : "--"}
            note={live.alt !== undefined && !live.gpsOk ? "last fix" : null}
          />
        </div>
      </Card>
    </>
  );
}

function MovementTab({ r, live, points, span, formatT, now }: TabProps) {
  const down = live.armOk === false ? "ARM OFFLINE" : live.sensors.imu === false ? "IMU OFFLINE" : null;
  const still = armValue(live, "stillS", "imu", 0);
  const nm = still.value !== null ? stillBand(still.value, live.skin, live.fall) : null;
  const nmLevel = nm && (nm.level === 1 || nm.level === 3) ? nm.level : null;
  const act = armValue(live, "activityMg", "imu", 0);
  const accel = armValue(live, "accel", "imu", 2);
  const armed = live.skin === true || live.fall;
  const fix = live.lat === undefined ? "none" : live.gpsOk && !r.lost ? "fresh" : "stale";
  const fixAge = live.gpsAgeS !== undefined ? now - live.t + live.gpsAgeS : null;
  return (
    <>
      <Card title="Fall detection" icon="siren">
        {down ? (
          <>
            <div className="hc-stat-num" style={{ color: "var(--hc-amber)", fontSize: 18 }}>
              UNAVAILABLE
            </div>
            <span className="hc-stat-note" style={{ color: "var(--hc-amber)" }}>
              {down}
            </span>
            {live.fall ? <div style={{ color: "var(--hc-red)", fontWeight: 700 }}>FALL DETECTED (latched)</div> : null}
          </>
        ) : (
          <div className="hc-stat-num" style={{ color: live.fall ? "var(--hc-red)" : "var(--hc-green)", fontSize: 18 }}>
            {live.fall ? "FALL DETECTED" : "NO FALL"}
          </div>
        )}
      </Card>
      <Card title="No motion (man-down)" icon="hourglass">
        <Stat
          label="Still for"
          v={{ ...still, text: still.value !== null ? fmtAgo(still.value) : still.text }}
          tone={nmLevel !== null ? nm : null}
          extra={
            nmLevel !== null ? (
              <span className="hc-stat-note" style={{ color: nmLevel === 3 ? "var(--hc-red)" : "var(--hc-amber)" }}>
                {nmLevel === 3 ? "P0 MAYDAY" : "P1 WARNING"}
              </span>
            ) : null
          }
        />
        <BandGauge
          value={still.value}
          max={90}
          zones={STILL_ZONES}
          ticks={[TH.NO_MOTION_P1_S, TH.NO_MOTION_P0_S]}
          label={`Still for ${still.text} s`}
        />
        <div className="hc-flags">
          {down ? <Flag state="warn">Timer unavailable</Flag> : <Flag state={armed ? "ok" : "off"}>Timer armed</Flag>}
        </div>
      </Card>
      <Card title="Activity" icon="footprints" meta={span}>
        <Stat label="Now" v={act} unit="mg" tone={act.value !== null ? activityTone(act.value) : null} />
        <TimeChart
          points={points}
          series={ACT_SERIES}
          yDomain={FROM_ZERO}
          bands={ACT_BANDS}
          formatT={formatT}
          height={100}
          ariaLabel={`Activity, ${span}. Latest ${act.text} milli-g.`}
        />
      </Card>
      <Card title="Acceleration" icon="activity" meta={span}>
        <Stat label="Now" v={accel} unit="g" />
        <TimeChart
          points={points}
          series={ACCEL_SERIES}
          yDomain={FROM_ZERO}
          formatT={formatT}
          height={90}
          ariaLabel={`Acceleration magnitude, ${span}. Latest ${accel.text} g.`}
        />
      </Card>
      <Card title="GPS position" icon="mapPin">
        <div className="hc-rows">
          <Row label="Position" value={fromCp(live)} />
          <Row
            label="Fix"
            value={fix === "none" ? "no fix" : fix}
            color={fix === "fresh" ? "var(--hc-green)" : fix === "stale" ? "var(--hc-amber)" : undefined}
          />
          <Row label="Fix age" value={fixAge !== null ? `${fmtAgo(fixAge)} ago` : "--"} />
          <Row label="Accuracy" value={live.gpsAccM !== null ? `±${Math.round(live.gpsAccM)} m` : "--"} />
          <Row label="GPS altitude" value={live.alt !== undefined ? `${Math.round(live.alt)} m` : "--"} />
        </div>
      </Card>
    </>
  );
}

function DeviceTab({ r, live }: TabProps) {
  const armOff = live.armOk === false;
  const s = live.sensors;
  const sensor = (v: boolean | undefined) => (v === true ? "ok" : v === false ? "off" : "unknown");
  return (
    <>
      <Card title="Arm link" icon="unplug">
        <div className="hc-rows">
          <Row label="Arm strap" value={armOff ? "OFFLINE" : fmtBool(live.armOk, "connected", "offline")} color={armOff ? "var(--hc-amber)" : undefined} />
          <Row label="ESP-NOW loss" value={live.armLossPct !== undefined ? `${live.armLossPct} %` : "--"} />
          <Row label="Skin contact" value={armOff ? "--" : fmtBool(live.skin, "on skin", "not on skin")} />
          <Row label="PPG quality" value={!armOff && live.ppgQ !== undefined ? `${live.ppgQ} / 100` : "--"} />
          <Row label="Motion hold" value={armOff ? "--" : fmtBool(live.ppgMotion, "HR/SpO₂ held", "no")} />
        </div>
      </Card>
      <Card title="Sensors present" icon="cpu">
        <div className="hc-flags">
          <Flag state={sensor(s.imu)}>IMU (MPU6050)</Flag>
          <Flag state={sensor(s.bme)}>BME280</Flag>
          <Flag state={sensor(s.ppg)}>MAX30102</Flag>
          <Flag state={sensor(s.gpsUart)}>GPS NMEA</Flag>
        </div>
      </Card>
      <Card title="LoRa link" icon="radioTower">
        <div className="hc-rows">
          <Row label="RSSI" value={live.rssi !== undefined ? `${Math.round(live.rssi)} dBm` : "--"} />
          <Row label="SNR" value={live.snr !== undefined ? `${live.snr.toFixed(1)} dB` : "--"} />
          <Row label="Chest priority" value={`P${r.chestPriority}`} note={`sends every ${TX_INTERVAL_S[r.chestPriority]} s`} />
          <Row label="Sequence" value={String(live.seq)} />
        </div>
      </Card>
      <Card title="GPS" icon="satellite">
        <div className="hc-rows">
          <Row label="Satellites" value={live.gpsSats !== undefined ? String(live.gpsSats) : "--"} />
          <Row label="HDOP" value={live.gpsHdop !== undefined ? live.gpsHdop.toFixed(1) : "--"} />
          <Row label="Accuracy" value={live.gpsAccM !== null ? `±${Math.round(live.gpsAccM)} m` : "--"} />
          <Row label="NMEA from module" value={fmtBool(s.gpsUart, "yes", "no data")} />
        </div>
      </Card>
      <Card title="Data source" icon="database">
        <div className="hc-rows">
          <Row label="Source" value="simulator, in this browser" />
          <Row
            label="CO sensor"
            value={live.coRawMv !== undefined ? `${live.coRawMv} mV` : "--"}
            note={live.mqWarmupS ? "warming up" : live.coSat ? "saturated" : null}
          />
          <Row label="MQ135 sensor" value={live.aqRawMv !== undefined ? `${live.aqRawMv} mV` : "--"} note={live.mqWarmupS ? "warming up" : null} />
          <Row label="MQ warm-up" value={r.warmupLeftS ? warmupText(r.warmupLeftS) : "done"} />
        </div>
      </Card>
    </>
  );
}

function AlertsTab({ r, now, formatT, log }: TabProps & { log: readonly AlertEvent[] }) {
  const mine = log.filter((a) => a.responderId === r.id);
  return (
    <>
      <Card title="Active now" icon="bellRing" meta={`${r.activeAlerts.length}`}>
        {r.activeAlerts.length === 0 ? (
          <div className="hc-note">No active alerts.</div>
        ) : (
          <div className="hc-rows">
            {r.activeAlerts.map((a) => {
              const hue = a.severity === 0 ? "red" : "amber";
              return (
                <div key={a.type} className="hc-row">
                  <span className="hc-row-label" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <span style={{ color: hueVar(hue, ""), display: "inline-flex" }}>
                      <Icon name={TYPE_ICON[a.type]} size={14} />
                    </span>
                    <SevChip priority={a.severity} />
                    <span style={{ color: hueVar(hue, ""), fontWeight: 600 }}>{a.reason}</span>
                  </span>
                  <span className="hc-row-value">{fmtAgo(now - a.sinceT)}</span>
                </div>
              );
            })}
          </div>
        )}
      </Card>
      <Card title="Alert log" meta={`${mine.length}`}>
        {mine.length === 0 ? (
          <Empty>No alerts logged for {r.id}.</Empty>
        ) : (
          <ul className="hc-feed-list" style={{ overflow: "visible" }}>
            {mine.slice(0, 40).map((a) => (
              <AlertRow key={a.id} a={a} formatT={formatT} showResponder={false} />
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function DetailPanelInner({
  r,
  now,
  log,
  formatT,
  compact,
}: {
  r: ResponderView | null;
  now: number;
  log: readonly AlertEvent[];
  formatT: (t: number) => string;
  compact: boolean;
}) {
  const [tab, setTab] = useState<TabKey>("vitals");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const baseId = useId();
  // The history array changes only when a packet arrives, so the charts skip the other renders.
  const history = r?.history;
  const points = useMemo(
    () => (!history ? [] : history.length > CHART_POINTS ? history.slice(history.length - CHART_POINTS) : history),
    [history],
  );

  if (!r || !r.live) {
    return (
      <section className="hc-panel hc-area-deep" aria-label="Responder detail">
        <Empty title="No responder selected" />
      </section>
    );
  }
  const live = r.live;
  const st = responderStatus(live.priority, r.lost);
  const span = spanText(points);
  const age = r.lastPacketT !== null ? fmtAgo(now - r.lastPacketT) : null;
  const props: TabProps = { r, live, points, span, formatT, now, compact };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.findIndex(([k]) => k === tab);
    let next = i;
    if (e.key === "ArrowRight") next = (i + 1) % TABS.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = TABS.length - 1;
    else return;
    e.preventDefault();
    setTab(TABS[next][0]);
    tabRefs.current[next]?.focus();
  };

  return (
    <section className="hc-panel hc-area-deep" aria-label={`Responder ${r.id}`}>
      <header className="hc-dd-head">
        <div className="hc-dd-title">
          <h2 className="hc-dd-id">{r.id}</h2>
          <StatusBadge st={st} age={st.lost ? age : null} />
        </div>
        <div className="hc-dd-meta">
          {age !== null ? `Updated ${age} ago` : "No packet yet"} · simulator
          {r.scenarios.length ? ` · ${r.scenarios.map((sc) => `${SCENARIO_LABEL[sc.name]} scenario`).join(", ")}` : ""}
        </div>
      </header>
      <div className="hc-dd-tabs" role="tablist" aria-label="Responder detail" onKeyDown={onKey}>
        {TABS.map(([key, label], i) => (
          <button
            key={key}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${baseId}-tab-${key}`}
            aria-controls={`${baseId}-panel`}
            aria-selected={tab === key}
            tabIndex={tab === key ? 0 : -1}
            className="hc-tab"
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="hc-dd-body" role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-tab-${tab}`}>
        {tab === "vitals" ? <VitalsTab {...props} /> : null}
        {tab === "environment" ? <EnvironmentTab {...props} /> : null}
        {tab === "movement" ? <MovementTab {...props} /> : null}
        {tab === "device" ? <DeviceTab {...props} /> : null}
        {tab === "alerts" ? <AlertsTab {...props} log={log} /> : null}
      </div>
    </section>
  );
}

export const DetailPanel = memo(DetailPanelInner);

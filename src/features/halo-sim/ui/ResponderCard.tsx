"use client";

import { memo } from "react";
import type { ResponderId, ResponderView } from "../engine";
import {
  aqBand,
  aqValue,
  armValue,
  coBand,
  coValue,
  coreBand,
  coreValue,
  fmtAgo,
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
} from "./format";
import { Icon } from "./icons";
import { Banner, StatusBadge, Tile } from "./primitives";
import { SCENARIO_LABEL } from "./scenarioLabels";

/** Responder card (components/ResponderCard.js). */
function ResponderCardInner({
  r,
  now,
  selected,
  onSelect,
}: {
  r: ResponderView;
  now: number;
  selected: boolean;
  onSelect: (id: ResponderId) => void;
}) {
  const live = r.live;
  if (!live) {
    return (
      <div className="hc-resp-card" aria-disabled="true">
        <div className="hc-rc-head">
          <span className="hc-rc-dot" style={{ background: "var(--hc-gray-fill)" }} aria-hidden="true" />
          <span className="hc-rc-id">{r.id}</span>
          <span className="hc-rc-src">SIM</span>
        </div>
        <div className="hc-note">Waiting for the first packet</div>
      </div>
    );
  }
  const st = responderStatus(live.priority, r.lost);
  const hr = ppgValue(live, "hr");
  const spo2 = ppgValue(live, "spo2");
  const co = coValue(live);
  const amb = armValue(live, "temp", "bme", 1);
  const hum = armValue(live, "hum", "bme", 0);
  const aq = aqValue(live);
  const psi = psiValue(live);
  const twa = twaValue(live);
  const core = coreValue(live);
  const heat = heatTone(live.heatIndex);
  const still = live.armOk !== false && live.stillS !== undefined ? stillBand(live.stillS, live.skin, live.fall) : null;
  const noMotion = still && (still.level === 3 || still.level === 1) ? still.level : null;
  const lastHue = st.priority === 0 ? "red" : st.priority === 1 ? "amber" : "green";
  const outline = hueVar(st.lost ? lastHue : st.hue, "-fill");
  const age = r.lastPacketT !== null ? fmtAgo(now - r.lastPacketT) : null;
  const scenario = r.scenarios[0];

  return (
    <div
      role="button"
      tabIndex={0}
      className="hc-resp-card"
      aria-pressed={selected}
      data-p0={!st.lost && st.priority === 0 ? "true" : undefined}
      data-lost={st.lost ? "true" : undefined}
      onClick={() => onSelect(r.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(r.id);
        }
      }}
      aria-label={`${r.id}, ${st.lost ? `link lost, last ${st.priority === 0 ? "mayday" : st.priority === 1 ? "warning" : "nominal"}` : st.label.toLowerCase()}`}
      style={st.lost ? { borderColor: outline } : { borderLeftColor: outline }}
    >
      <div className="hc-rc-head">
        <span className="hc-rc-dot" style={{ background: st.lost ? "var(--hc-gray-fill)" : hueVar(st.hue, "-fill") }} aria-hidden="true" />
        <span className="hc-rc-id">{r.id}</span>
        <span
          className="hc-rc-src"
          title={scenario ? `Simulated responder, ${SCENARIO_LABEL[scenario.name].toLowerCase()} scenario running` : "Simulated responder"}
        >
          SIM
        </span>
        <span style={{ marginLeft: "auto" }}>
          <StatusBadge st={st} age={st.lost ? age : null} />
        </span>
      </div>

      {live.fall ? (
        <Banner tone="p0" icon="siren" live={!r.lost}>
          FALL DETECTED{r.lost ? " (last known)" : ""}
        </Banner>
      ) : null}
      {noMotion !== null ? (
        <Banner tone={noMotion === 3 ? "p0" : "p1"} icon="hourglass" live={!r.lost && noMotion === 3}>
          NO MOTION {live.stillS} s
        </Banner>
      ) : null}

      <div className="hc-rc-grid">
        <Tile label="HR" v={hr} unit="bpm" tone={hrBand(hr.value)} />
        <Tile label="SpO₂" v={spo2} unit="%" tone={spo2Band(spo2.value)} />
        <Tile label="CO" v={co} unit="ppm" tone={coBand(co.value, live.coSat)} />
        <Tile
          label="AMB"
          v={amb}
          unit="°C"
          tone={heat.level > 0 ? heat : undefined}
          title={live.heatIndex !== null ? `Heat index ${live.heatIndex.toFixed(1)} °C (${heat.label})` : "Heat index --"}
        />
        <Tile label="HUM" v={hum} unit="%" />
        <Tile label="AQ" v={aq} unit="idx" tone={aqBand(aq.value)} />
      </div>

      <div className="hc-rc-sub">
        <Tile label="PSI" v={psi} tone={psiTone(psi.value)} title="Physiological strain index" />
        <Tile label="TWA" v={twa} unit="ppm" tone={twaBand(twa.value)} title="CO 15-min TWA" />
        <Tile label="CORE" v={core} unit="°C" tone={coreBand(core.value)} title="Core temperature (est.)" />
      </div>

      <div className="hc-rc-dev">
        {live.armOk === false ? (
          <span className="hc-armoff">
            <Icon name="unplug" size={12} />
            ARM OFFLINE
          </span>
        ) : null}
        {live.armOk !== false && live.sensors.imu === false ? (
          <span className="hc-armoff">
            <Icon name="axis" size={12} />
            IMU OFFLINE
          </span>
        ) : null}
      </div>

      <div className="hc-rc-line" title={live.snr !== undefined ? `SNR ${live.snr.toFixed(1)} dB` : undefined}>
        <Icon name="signal" size={14} />
        <span>{live.rssi !== undefined ? `LoRa RSSI ${Math.round(live.rssi)} dBm` : "LoRa --"}</span>
      </div>
      <GpsLine r={r} now={now} />
    </div>
  );
}

function GpsLine({ r, now }: { r: ResponderView; now: number }) {
  const live = r.live;
  if (!live || live.lat === undefined) {
    return (
      <div className="hc-rc-line">
        <Icon name="mapPinOff" size={14} />
        <span>No GPS fix yet</span>
      </div>
    );
  }
  if (live.gpsOk && !r.lost) {
    return (
      <div className="hc-rc-line">
        <span style={{ color: "var(--hc-green)", display: "inline-flex" }}>
          <Icon name="mapPin" size={14} />
        </span>
        <span>
          GPS fresh{live.gpsAccM !== null ? ` ±${Math.round(live.gpsAccM)} m` : ""}
          {live.gpsSats !== undefined ? ` · ${live.gpsSats} sats` : ""}
        </span>
      </div>
    );
  }
  const fixAge = live.gpsAgeS !== undefined ? now - live.t + live.gpsAgeS : null;
  return (
    <div className="hc-rc-line" style={{ color: "var(--hc-amber)" }}>
      <Icon name="mapPin" size={14} />
      <span>{fixAge !== null ? `Last fix ${fmtAgo(fixAge)} ago` : "Stale fix"}</span>
    </div>
  );
}

export const ResponderCard = memo(ResponderCardInner);

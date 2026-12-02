import type { ReactNode } from "react";
import type { AlertEventKind, AlertType } from "../engine";

/**
 * Line icons drawn on a 24 px grid, 2 px strokes with round ends, in the
 * style of the dashboard's lucide set. Decorative: always aria-hidden.
 */

const PATHS = {
  shield: <path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6L12 3Z" />,
  shieldCheck: (
    <>
      <path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6L12 3Z" />
      <path d="m8.8 12 2.2 2.2 4.2-4.4" />
    </>
  ),
  shieldAlert: (
    <>
      <path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6L12 3Z" />
      <path d="M12 8v4.5M12 16h.01" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" />
      <path d="M16 4.7a3.5 3.5 0 0 1 0 6.6M18.5 14.9c1.6.8 2.7 2.5 3 5.1" />
    </>
  ),
  map: (
    <>
      <path d="m3 6.5 6-3 6 3 6-3v14l-6 3-6-3-6 3v-14Z" />
      <path d="M9 3.5v14M15 6.5v14" />
    </>
  ),
  scan: (
    <>
      <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
      <circle cx="11.5" cy="11.5" r="3.5" />
      <path d="m14 14 2.5 2.5" />
    </>
  ),
  bellRing: (
    <>
      <path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5l1.5-1.5Z" />
      <path d="M10 20.5a2.2 2.2 0 0 0 4 0M3.5 7.5A9 9 0 0 1 6 3.8M20.5 7.5A9 9 0 0 0 18 3.8" />
    </>
  ),
  bell: (
    <>
      <path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5l1.5-1.5Z" />
      <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
    </>
  ),
  siren: (
    <>
      <path d="M7 18v-6a5 5 0 0 1 10 0v6" />
      <path d="M5 21h14v-1.5a1.5 1.5 0 0 0-1.5-1.5h-11A1.5 1.5 0 0 0 5 19.5V21Z" />
      <path d="M12 2.5v1.5M4.2 5.2l1 1M19.8 5.2l-1 1M2.5 12h1.5M20 12h1.5M12 12v6" />
    </>
  ),
  hourglass: (
    <>
      <path d="M6 3h12M6 21h12" />
      <path d="M7.5 3v3.2c0 1 .4 1.9 1.1 2.6L12 12l3.4-3.2c.7-.7 1.1-1.6 1.1-2.6V3M7.5 21v-3.2c0-1 .4-1.9 1.1-2.6L12 12l3.4 3.2c.7.7 1.1 1.6 1.1 2.6V21" />
    </>
  ),
  wind: (
    <path d="M3 8.5h11a2.5 2.5 0 1 0-2.5-2.5M3 12.5h15.5a2.5 2.5 0 1 1-2.5 2.5M3 16.5h8a2.5 2.5 0 1 1-2.5 2.5" />
  ),
  cloudFog: (
    <>
      <path d="M6.5 14a4 4 0 0 1-.4-8 5.5 5.5 0 0 1 10.6 1.5h.3a3.3 3.3 0 0 1 0 6.5" />
      <path d="M5 17.5h14M7 21h10" />
    </>
  ),
  flame: (
    <path d="M12 21.5c-3.9 0-6.5-2.6-6.5-6.2 0-2.6 1.5-4.5 3-6 .3 1.6 1.2 2.8 2.4 3.3C10.4 9 11.5 5.6 14 2.5c.6 3.2 4.5 6 4.5 11 0 4.4-2.7 8-6.5 8Z" />
  ),
  activity: <path d="M2.5 12h4l2.5-7 4.5 14 2.5-7h5.5" />,
  heartPulse: (
    <>
      <path d="M19.4 12.6 12 20l-7.4-7.4A4.6 4.6 0 0 1 12 6.5a4.6 4.6 0 0 1 7.4 6.1Z" />
      <path d="M3.5 12h4.2l1.6-2.6 2.6 5 1.6-2.4h3" />
    </>
  ),
  thermometer: (
    <>
      <path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0Z" />
      <path d="M12 17.5v-6" />
    </>
  ),
  thermometerSun: (
    <>
      <path d="M15.5 15.3V7a2 2 0 0 0-4 0v8.3a4 4 0 1 0 4 0Z" />
      <path d="M4 4l1.4 1.4M2.5 10h2M4 16l1.4-1.4M8 2.5v1.5" />
    </>
  ),
  unplug: (
    <>
      <path d="m19 5 2.5-2.5M2.5 21.5 5 19M7.5 13.5 10 11M10.5 16.5 13 14" />
      <path d="M12.5 18.5 8 23M5.5 11.5 10 16a2.1 2.1 0 0 1 0 3l-1 1M11.5 5.5l7 7M14 4l6 6-2.5 2.5a4.2 4.2 0 0 1-6 0 4.2 4.2 0 0 1 0-6L14 4Z" />
    </>
  ),
  gauge: (
    <>
      <path d="M4.2 17.5a8.5 8.5 0 1 1 15.6 0" />
      <path d="m12 14 3.5-4.5" />
      <circle cx="12" cy="14" r="1.2" />
    </>
  ),
  radioTower: (
    <>
      <path d="M5 4.5a10 10 0 0 0 0 11M19 4.5a10 10 0 0 1 0 11M8 7.5a5.5 5.5 0 0 0 0 5M16 7.5a5.5 5.5 0 0 1 0 5" />
      <circle cx="12" cy="10" r="1.5" />
      <path d="m10 21.5 2-9 2 9M9.5 18.5h5" />
    </>
  ),
  signal: <path d="M4 20v-2M9 20v-5M14 20v-8M19 20V5" />,
  mapPin: (
    <>
      <path d="M19 10c0 5.2-7 11.5-7 11.5S5 15.2 5 10a7 7 0 0 1 14 0Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  mapPinOff: (
    <>
      <path d="M8.3 4A7 7 0 0 1 19 10c0 1.3-.4 2.6-1 3.9M15.2 18c-1.6 2-3.2 3.5-3.2 3.5S5 15.2 5 10c0-.9.2-1.8.5-2.6" />
      <path d="m3 3 18 18" />
    </>
  ),
  axis: (
    <>
      <path d="M4 4v14.5a1.5 1.5 0 0 0 1.5 1.5H20" />
      <path d="m4 20 7-7M17 17l3 3-3 3M1 7l3-3 3 3" />
    </>
  ),
  repeat: (
    <>
      <path d="m17 2.5 3.5 3.5-3.5 3.5" />
      <path d="M3.5 11.5V10a4 4 0 0 1 4-4h13M7 21.5 3.5 18 7 14.5" />
      <path d="M20.5 12.5V14a4 4 0 0 1-4 4h-13" />
    </>
  ),
  arrowUpDown: <path d="m3.5 8 4-4 4 4M7.5 4v16M20.5 16l-4 4-4-4M16.5 20V4" />,
  checkCircle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12.2 2.4 2.4 4.6-4.9" />
    </>
  ),
  locate: (
    <>
      <circle cx="12" cy="12" r="6.5" />
      <circle cx="12" cy="12" r="2" />
      <path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
      <path d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  play: <path d="M7 4.5v15l12.5-7.5L7 4.5Z" />,
  pause: <path d="M8 5v14M16 5v14" />,
  rotateCcw: (
    <>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5" />
      <path d="M3.5 3.5v5h5" />
    </>
  ),
  barChart: <path d="M4 3.5V20h16.5M8.5 16v-5M13 16V7.5M17.5 16v-3" />,
  lightbulb: (
    <>
      <path d="M9 18h6M10 21.5h4" />
      <path d="M8.5 14.5a6 6 0 1 1 7 0c-.8.6-1.5 1.5-1.5 2.5v.5h-4V17c0-1-.7-1.9-1.5-2.5Z" />
    </>
  ),
  footprints: (
    <>
      <path d="M5 16V13c-1-1.5-1.5-3.2-1.5-5 0-2.5 1-4.5 3-4.5s3 1.8 3 4.4c0 1.7-.6 3.5-1.5 5.1V16" />
      <path d="M5 16h3.5v2a1.8 1.8 0 0 1-3.5 0v-2ZM19 19.5v-3c1-1.5 1.5-3.2 1.5-5 0-2.5-1-4.5-3-4.5s-3 1.8-3 4.4c0 1.7.6 3.5 1.5 5.1v3" />
      <path d="M19 19.5h-3.5v1a1.8 1.8 0 0 0 3.5 0v-1Z" />
    </>
  ),
  satellite: (
    <>
      <path d="m13.5 6.5 4 4-7 7-4-4 7-7ZM16.5 3.5l4 4-2.5 2.5-4-4 2.5-2.5ZM6.5 13.5l-3 3 4 4 3-3" />
      <path d="M15 21a6 6 0 0 0 6-6M15 17.5a2.5 2.5 0 0 0 2.5-2.5" />
    </>
  ),
  cpu: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="1.5" />
      <rect x="9.5" y="9.5" width="5" height="5" />
      <path d="M9.5 2.5V6M14.5 2.5V6M9.5 18v3.5M14.5 18v3.5M2.5 9.5H6M2.5 14.5H6M18 9.5h3.5M18 14.5h3.5" />
    </>
  ),
  database: (
    <>
      <ellipse cx="12" cy="5.5" rx="7.5" ry="2.5" />
      <path d="M4.5 5.5v13c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-13M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5" />
    </>
  ),
  mountain: <path d="m3 19.5 6.5-11 4 6.5 2-3 5.5 7.5H3Z" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={{ flexShrink: 0 }}
    >
      {PATHS[name]}
    </svg>
  );
}

export const TYPE_ICON: Record<AlertType, IconName> = {
  FALL: "siren",
  NO_MOTION: "hourglass",
  CO: "wind",
  CO_TWA: "wind",
  AIR: "cloudFog",
  FIRE_SUSPECTED: "flame",
  SPO2: "activity",
  HR: "heartPulse",
  CORE_TEMP: "thermometer",
  HEAT: "thermometerSun",
  ARM_LINK: "unplug",
  ARM_IMU: "axis",
  CO_SENSOR: "gauge",
  LINK: "radioTower",
};

export const EVENT_ICON: Record<AlertEventKind, IconName> = {
  raised: "bellRing",
  changed: "arrowUpDown",
  ongoing: "repeat",
  cleared: "checkCircle",
};

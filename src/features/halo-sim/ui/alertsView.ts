import type { ActiveAlert, AlertKind } from "../engine";

const KIND_RANK: Record<AlertKind, number> = { health: 0, env: 0, link: 1, device: 2 };

/** lib/status.js compareActive across responders: most severe, then health/env before link/device, newest first. */
export function compareActiveAlerts(x: ActiveAlert & { responderId: string }, y: ActiveAlert & { responderId: string }): number {
  if (x.severity !== y.severity) return x.severity - y.severity;
  const k = KIND_RANK[x.kind] - KIND_RANK[y.kind];
  if (k !== 0) return k;
  if (x.sinceT !== y.sinceT) return y.sinceT - x.sinceT;
  const a = `${x.responderId}/${x.type}`;
  const b = `${y.responderId}/${y.type}`;
  return a < b ? -1 : a > b ? 1 : 0;
}

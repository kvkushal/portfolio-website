import type { Project } from "../types";
import { cell, gridSize } from "./diagram";

/** P6. Facts: docs/CONTENT-SOURCES.md, "P6 HLS Monitor" and the HLS additions. */
export const hlsMonitor: Project = {
  slug: "hls-monitor",
  p: 6,
  title: "HLS Monitor",
  kicker: "Streaming · Observability",
  oneLiner:
    "A live dashboard that polls HLS video streams every 7 seconds, catches stale playlists and media-sequence jumps, and rolls them into a health score from 0 to 100 for each stream.",
  context: "Amagination 2025, Amagi Learning Hub",
  award: "Finalist, awarded at Amagination 2025",
  team: {
    note: "Team project built for Amagi Learning Hub. The main repository is Suraj-B12/HLS_Monitor, and my copy is a fork of it.",
  },
  stack: ["Node.js", "Express", "React", "MongoDB", "Socket.io", "FFmpeg", "Docker"],
  problem: [
    "An uptime check only says that a stream answers. It misses media-level faults such as a media sequence that stops advancing, discontinuities, stale manifests and silent audio.",
    "Operators watching many channels need a health score and live diagnostics they can act on, which raw logs do not give them.",
  ],
  built: [
    {
      heading: "Monitoring loop",
      points: [
        "A worker polls each stream every 7 seconds. It fetches the master manifest, resolves the variant playlist and checks that the media sequence keeps advancing.",
        "It flags sequence jumps and resets, discontinuities and stale manifests. Each cycle finishes before the next one is scheduled.",
      ],
    },
    {
      heading: "Health score",
      points: [
        "Each stream gets a score from 0 to 100. An offline, failing or stale stream loses points at once, and a sliding window of about the last 12 minutes counts sequence jumps, resets and errors.",
        "Penalties decay as time passes since the last error, so an old fault stops pulling a stream's score down.",
      ],
    },
    {
      heading: "Media checks and live updates",
      points: [
        "FFprobe reads every new segment for container, codec, frame rate, bitrate, audio channels, peak and average level, and silence. FFmpeg makes the live thumbnails.",
        "At most 4 FFmpeg processes run at a time, to avoid memory spikes.",
        "Updates reach the React dashboard over Socket.io. MongoDB keeps 7 days of metrics history and audit logs, and TTL indexes delete anything older.",
      ],
    },
  ],
  metrics: [
    { value: "7", unit: "s", label: "Polling interval per stream", source: "HLS-Monitoring-Dashboard README" },
    {
      value: "0–100",
      label: "Health score per stream",
      context: "about 12 minutes of history, with decay",
      source: "HLS-Monitoring-Dashboard README",
    },
    {
      value: "4",
      label: "FFmpeg processes at most",
      context: "running in parallel",
      source: "HLS-Monitoring-Dashboard README",
    },
    {
      value: "7",
      unit: "days",
      label: "Metrics and audit log retention",
      context: "MongoDB TTL indexes",
      source: "HLS-Monitoring-Dashboard README",
    },
  ],
  decisions: [
    "A 7-second polling interval, as a balance between server load and how quickly a fault shows up.",
    "A sliding window with decay in place of running totals, so the score reflects how the stream is doing now.",
    "A cap of 4 FFmpeg processes. Without it, a burst of new segments could cause a memory spike.",
    "Live updates pushed over Socket.io, so dashboards do not poll the server.",
    "TTL indexes in MongoDB. Old history expires on its own, and the database does not keep growing.",
  ],
  diagram: {
    ...gridSize(5, 2),
    nodes: [
      { id: "streams", label: "HLS streams", sublabel: "playlists, segments", ...cell(0, 0.5), kind: "external" },
      { id: "monitor", label: "Monitor worker", sublabel: "every 7 s", ...cell(1, 0), kind: "service" },
      { id: "processor", label: "Segment processor", sublabel: "FFprobe, FFmpeg", ...cell(1, 1), kind: "service" },
      { id: "health", label: "Health score", sublabel: "0 to 100, with decay", ...cell(2, 0), kind: "service" },
      { id: "server", label: "Express + Socket.io", sublabel: "live events, REST", ...cell(3, 0.5), kind: "service" },
      { id: "dashboard", label: "React dashboard", sublabel: "cards, charts, logs", ...cell(4, 0), kind: "ui" },
      { id: "mongo", label: "MongoDB", sublabel: "7-day TTL history", ...cell(4, 1), kind: "store" },
    ],
    edges: [
      { from: "streams", to: "monitor", label: "manifests", animated: true },
      { from: "streams", to: "processor", label: "segments", animated: true },
      { from: "monitor", to: "processor", label: "new segment", animated: true },
      { from: "monitor", to: "health", label: "sequence checks", animated: true },
      { from: "health", to: "server", label: "stream:update", animated: true },
      { from: "processor", to: "server", label: "stream:signal", animated: true },
      { from: "server", to: "dashboard", label: "Socket.io", animated: true },
      { from: "server", to: "mongo", label: "metrics, audit log", animated: true },
    ],
  },
  links: [
    { label: "Live demo", href: "https://hls-monitor.onrender.com/", kind: "live" },
    { label: "GitHub (team repo)", href: "https://github.com/Suraj-B12/HLS_Monitor", kind: "github" },
    { label: "GitHub (my fork)", href: "https://github.com/kvkushal/HLS-Monitoring-Dashboard", kind: "github" },
  ],
  video: {
    src: "https://res.cloudinary.com/dywnxdmgf/video/upload/demo_k96uee.mp4",
    poster: "/images/projects/hls-monitor/demo-poster.webp",
    caption:
      "Screen recording without narration: the wall of monitored streams with health scores, one stream's live signal and history, its error log and a downloaded daily log.",
  },
  images: [
    {
      src: "/images/projects/hls-monitor/stream-detail.webp",
      width: 1809,
      height: 1020,
      alt: "Stream detail page for a public weather channel: a live thumbnail, the playlist URL, a health score of 94 marked healthy, buttons to download the daily log and play the stream, and live meters for video bitrate, audio bitrate, frame rate and health.",
      caption: "One stream's detail page, with its health score and live signal meters.",
    },
    {
      src: "/images/projects/hls-monitor/stream-diagnostics.webp",
      width: 1749,
      height: 1437,
      alt: "Signal history charts for video bitrate and signal strength over 600 samples, panels for health, video, audio and container details from FFprobe, and an error log listing media-sequence jumps with the size of each gap.",
      caption: "Signal history, FFprobe details and the error log of media-sequence jumps.",
    },
  ],
  chipNotes: [
    "HLS Monitor was a team project for Amagi Learning Hub. It was a finalist, awarded at Amagination 2025.",
    "It polls each stream's HLS manifests every 7 s and checks media-sequence progress, jumps, resets, discontinuities and stale playlists.",
    "The health score runs from 0 to 100: offline, error and stale states cost points at once, a sliding window covers about 12 minutes, and penalties decay after the last error.",
    "FFprobe reads codec, frame rate, bitrate, audio channels, levels and silence from each new segment, and FFmpeg makes thumbnails, with at most 4 processes at once.",
    "The stack is Node.js and Express, React, Socket.io for live updates, MongoDB with a 7-day TTL for metrics and audit logs, and Docker.",
    "The API uses Helmet headers, rate limiting, input validation and a confirmation phrase before a stream is deleted.",
    "The live demo is at hls-monitor.onrender.com. The main repository is Suraj-B12/HLS_Monitor.",
  ],
};

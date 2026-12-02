import type { Project } from "../types";
import { cell, gridSize } from "./diagram";

/**
 * P5. Facts: docs/CONTENT-SOURCES.md, "P5 Aadhaar N.E.X.U.S" and the Aadhaar
 * additions. The README's per-zone coverage table does not add up, so no zone
 * counts are used. The district count is 824, the figure on the live
 * dashboard's national overview (Kushal confirmed it on 2026-12-02), not the
 * 645+ in the README and the resume.
 */
export const aadhaarNexus: Project = {
  slug: "aadhaar-nexus",
  p: 5,
  title: "Aadhaar N.E.X.U.S",
  kicker: "Governance analytics",
  oneLiner:
    "A Streamlit dashboard that scores how evenly Aadhaar enrolment and update services reach people in 824 districts across 36 States and UTs, and flags the districts that need attention first.",
  context: "UIDAI Hackathon 2026",
  stack: ["Python", "Pandas", "Streamlit", "Plotly"],
  problem: [
    "Stress on Aadhaar enrolment and update services builds up unevenly across regions.",
    "Raw transaction counts miss quality, equity and strain on the system.",
    "There was no structured early warning to decide which districts need help first.",
    "The data is operational metadata only, with no citizen-level records and no ground-truth labels.",
  ],
  built: [
    {
      heading: "Data pipeline",
      points: [
        "The pipeline takes UIDAI enrolment, demographic update and biometric update records.",
        "District names are normalized with a map of legacy names so that no district's records are lost. The records are then aggregated from pincode to district to state.",
        "The pipeline also aligns the monthly series and handles missing months.",
      ],
    },
    {
      heading: "Scores and classes",
      points: [
        "Four indicators per district: the Digital Equity Index, Access Health, Update Load and Stability, normalized within each state.",
        "The Digital Equity Index combines access stress, update burden and stability risk into one score from 0 to 1.",
        "Rules place every district in one class: Healthy, Access Stress, Update Burden or Stability Risk. A district whose monthly variance is above 0.45 is flagged as volatile.",
      ],
    },
    {
      heading: "Dashboard",
      points: [
        "A Streamlit and Plotly app with a national view, state drill-down, district rankings, a scores table and a risk matrix of update load against stability.",
        "Each district gets an assessment, a recommended action and a downloadable PDF report.",
      ],
    },
  ],
  metrics: [
    { value: "36", label: "States and UTs", source: "R-Aadhaar; UIDAI-Hackathon README" },
    {
      value: "824",
      label: "Districts scored",
      source: "Aadhaar-VIDEO and live dashboard national overview; Kushal confirmed 2026-12-02",
    },
    {
      value: "4",
      label: "District classes",
      context: "Healthy, Access Stress, Update Burden, Stability Risk",
      source: "R-Aadhaar",
    },
    {
      value: "0.45",
      label: "Monthly variance that flags a volatile district",
      source: "R-Aadhaar",
    },
    {
      value: "0–1",
      label: "Digital Equity Index scale",
      context: "access, update burden and stability combined",
      source: "R-Aadhaar",
    },
  ],
  decisions: [
    "Rule-based scores and classes instead of a predictive model, for explainability and policy transparency.",
    "Scores are normalized within each state, to avoid unfair comparisons between states.",
    "Operational metadata only, with no citizen-level data, to protect privacy.",
  ],
  diagram: {
    ...gridSize(6, 1),
    nodes: [
      { id: "records", label: "UIDAI records", sublabel: "enrolment, updates", ...cell(0, 0), kind: "external" },
      { id: "clean", label: "Clean and map", sublabel: "legacy district names", ...cell(1, 0), kind: "service" },
      { id: "aggregate", label: "Aggregate", sublabel: "pincode → district → state", ...cell(2, 0), kind: "service" },
      { id: "score", label: "Score and classify", sublabel: "DEI · 4 classes", ...cell(3, 0), kind: "service" },
      { id: "table", label: "District table", sublabel: "consolidated CSV", ...cell(4, 0), kind: "store" },
      { id: "dashboard", label: "Streamlit dashboard", sublabel: "drill-down, reports", ...cell(5, 0), kind: "ui" },
    ],
    edges: [
      { from: "records", to: "clean", animated: true },
      { from: "clean", to: "aggregate", animated: true },
      { from: "aggregate", to: "score", label: "per district", animated: true },
      { from: "score", to: "table", animated: true },
      { from: "table", to: "dashboard", label: "Pandas", animated: true },
    ],
  },
  links: [
    { label: "Live dashboard", href: "https://aadhaar-nexus.streamlit.app/", kind: "live" },
    { label: "GitHub", href: "https://github.com/kvkushal/Aadhaar-N.E.X.U.S", kind: "github" },
  ],
  video: {
    src: "https://res.cloudinary.com/dywnxdmgf/video/upload/demo_qy1rc4.mp4",
    poster: "/images/projects/aadhaar-nexus/demo-poster.webp",
    caption:
      "Screen recording, no sound: the national view, a state drill-down, the district table and detail view, a downloaded district report and the risk matrix.",
  },
  images: [
    {
      src: "/images/projects/aadhaar-nexus/district-ranking.webp",
      width: 1755,
      height: 892,
      alt: "Aadhaar N.E.X.U.S dashboard for Andhra Pradesh: a sidebar with 26 districts and the count in each class, a bar chart ranking the districts by Digital Equity Index, and a donut chart of the four classes.",
      caption: "District ranking and class mix for one state.",
    },
    {
      src: "/images/projects/aadhaar-nexus/district-scores.webp",
      width: 1810,
      height: 913,
      alt: "District scores table with DEI, access, update load, stability and status columns, and below it the score breakdown for one district with its difference from the state average and a Download PDF Report button.",
      caption: "The scores table and one district's breakdown.",
    },
    {
      src: "/images/projects/aadhaar-nexus/risk-matrix.webp",
      width: 1788,
      height: 932,
      alt: "Assessment and recommended action for a district flagged for update overload, above a risk matrix that plots each district by update load score and stability score, coloured by DEI.",
      caption: "A district's assessment and the risk matrix for its state.",
    },
    {
      src: "/images/projects/aadhaar-nexus/state-summary.webp",
      width: 1726,
      height: 954,
      alt: "State performance summary for Andhra Pradesh: the four scores with status badges and a list of state-level insights and recommendations, including the best and the weakest district.",
      caption: "State summary with the insights the dashboard writes from the scores.",
    },
  ],
  chipNotes: [
    "Aadhaar N.E.X.U.S was built for the UIDAI Hackathon 2026. N.E.X.U.S stands for National Equity eXecution & Utilization System.",
    "It covers 36 States and UTs and 824 districts.",
    "The Digital Equity Index combines access stress, update burden and stability risk into one normalized score from 0 to 1.",
    "Every district is classed Healthy, Access Stress, Update Burden or Stability Risk; monthly variance above 0.45 flags it as volatile.",
    "Scoring is rule-based for explainability, normalized within each state, and uses operational metadata only, with no citizen-level data.",
    "The stack is Python, Pandas, Streamlit and Plotly. The live dashboard is at aadhaar-nexus.streamlit.app.",
    "The dashboard has state drill-down, KPI views, a risk matrix and downloadable district reports.",
    "The data has no ground-truth labels, so the classes come from rules and thresholds.",
  ],
};

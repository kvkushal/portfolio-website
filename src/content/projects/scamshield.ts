import type { Project } from "../types";
import { cell, gridSize } from "./diagram";

/**
 * P4. Facts: docs/CONTENT-SOURCES.md, "P4 ScamShield" and the ScamShield
 * additions. ScamShield runs on Langflow and OpenRouter; it does not use
 * FastAPI. No model name is given because the sources disagree on it.
 */
export const scamshield: Project = {
  slug: "scamshield",
  p: 4,
  title: "ScamShield",
  kicker: "GenAI · Heuristics",
  oneLiner:
    "A job-scam checker for India that scores a posting with 50+ heuristic indicators, live domain checks and an LLM, then labels it SAFE, SUSPICIOUS or SCAM with the reasons.",
  context: "GenAI Hackathon 2025",
  award: "Special Mention, GenAI Hackathon 2025",
  stack: ["Python", "Langflow", "OpenRouter", "Web scraping", "JavaScript", "HTML/CSS"],
  problem: [
    "Fake job offers reach job seekers in India over WhatsApp, Telegram and unverified sites. They often come with an upfront fee, pressure to act fast and an unrealistic salary.",
    "Many of these postings look legitimate, and checking the company, the domain and the offer by hand is slow.",
    "A job seeker needs a quick answer with reasons they can check.",
  ],
  built: [
    {
      heading: "Three checks in parallel",
      points: [
        "A heuristic scorer looks for 50+ scam indicators, such as upfront fees, urgency, unrealistic salaries, phone numbers, poor grammar and missing company details.",
        "A domain validator visits the URLs in the posting and reads the job description. It checks trusted job portals and company email domains, and flags recruiting over WhatsApp or Telegram.",
        "An LLM called through OpenRouter reads the posting for emotional manipulation and names the type of scam.",
      ],
    },
    {
      heading: "Scoring",
      points: [
        "The layers are weighted 30% heuristics, 30% domain and 40% LLM. Two or more critical flags shift the weights to 50/25/25, and a domain score above 70 shifts them to 25/50/25.",
        "Confidence depends on how far apart the three scores are: under 20 points is high, under 40 medium, and 40 or more low.",
        "Scores of 0 to 25 are SAFE, 26 to 60 SUSPICIOUS and 61 to 100 SCAM. Each report lists the layer scores, the weights applied, the findings and recommended next steps.",
        "Domain trust checks, salary sanity filters and the confidence estimate kept false positives under 5% in internal validation.",
      ],
    },
    {
      heading: "Pipeline and front end",
      points: [
        "The pipeline is a Langflow flow: a text processor, the three analyzers, an LLM parser, a score combiner and a result formatter.",
        "An HTML, CSS and JavaScript page sends postings to the flow and has sample test cases to try. Nothing is stored, and no account is needed.",
      ],
    },
  ],
  metrics: [
    {
      value: "95",
      unit: "%",
      label: "Classification accuracy",
      context: "approximate, from internal validation",
      source: "R-ScamShield",
    },
    {
      value: "<3",
      unit: "s",
      label: "Time per check",
      source: "R-ScamShield; scamshield README",
    },
    {
      value: "<5",
      unit: "%",
      label: "False positives",
      context: "internal validation",
      source: "R-ScamShield",
    },
    {
      value: "50+",
      label: "Heuristic scam indicators",
      source: "R-ScamShield; scamshield README",
    },
    {
      value: "30/30/40",
      label: "Layer weights",
      context: "heuristics, domain, LLM",
      source: "R-ScamShield; scamshield README",
    },
  ],
  decisions: [
    "Dynamic weights. Rule-based checks are the most reliable on obvious scams, so two or more critical flags (an upfront fee, a request to send money) give the heuristics 50%. When the platform looks wrong (recruiting from a Gmail address, a suspicious URL), the domain check gets 50%. Mixed or subtle postings give the LLM the largest share, 40%.",
    "Confidence from agreement. When the three layers disagree by 40 points or more, the report marks its confidence as low.",
    "Every verdict shows its parts, the score from each layer and the weights applied, so a job seeker can see why a posting was flagged.",
  ],
  diagram: {
    ...gridSize(5, 3),
    nodes: [
      { id: "posting", label: "Posting", sublabel: "text or link", ...cell(0, 1), kind: "ui" },
      { id: "processor", label: "Text processor", sublabel: "Langflow", ...cell(1, 1), kind: "service" },
      { id: "heuristics", label: "Heuristic scorer", sublabel: "50+ indicators", ...cell(2, 0), kind: "service" },
      { id: "domain", label: "Domain validator", sublabel: "visits the URLs", ...cell(2, 1), kind: "service" },
      { id: "llm", label: "LLM", sublabel: "via OpenRouter", ...cell(2, 2), kind: "model" },
      { id: "combiner", label: "Score combiner", sublabel: "30/30/40, rebalanced", ...cell(3, 1), kind: "service" },
      { id: "report", label: "Report", sublabel: "SAFE · SUSPICIOUS · SCAM", ...cell(4, 1), kind: "ui" },
    ],
    edges: [
      { from: "posting", to: "processor", animated: true },
      { from: "processor", to: "heuristics", animated: true },
      { from: "processor", to: "domain", animated: true },
      { from: "processor", to: "llm", animated: true },
      { from: "heuristics", to: "combiner", label: "30%", animated: true },
      { from: "domain", to: "combiner", label: "30%", animated: true },
      { from: "llm", to: "combiner", label: "40%", animated: true },
      { from: "combiner", to: "report", label: "score + reasons", animated: true },
    ],
  },
  links: [{ label: "GitHub", href: "https://github.com/kvkushal/ScamShield", kind: "github" }],
  video: {
    src: "https://res.cloudinary.com/dywnxdmgf/video/upload/v1767200326/demo_sso1we.mp4",
    poster: "/images/projects/scamshield/demo-poster.webp",
    caption:
      "Screen recording, no sound: sample postings and links run through the analyzer, from an obvious scam to a real listing, each with its score breakdown.",
  },
  images: [
    {
      src: "/images/projects/scamshield/langflow-pipeline.webp",
      width: 1842,
      height: 781,
      alt: "Langflow canvas with the ScamShield flow: Chat Input feeds a Text Processor, which feeds a Heuristic Scorer, a Domain Validator and an OpenRouter LLM node with an LLM Parser. All three join in a Score Combiner, then a Result Formatter and Chat Output. Each node shows its run time.",
      caption: "The flow in Langflow. In this run the LLM step took 1.47 s and the domain check 348 ms.",
    },
  ],
  chipNotes: [
    "ScamShield won a Special Mention at the GenAI Hackathon 2025.",
    "Each posting goes through three layers: 50+ heuristic indicators, live domain validation and LLM reasoning, weighted 30/30/40.",
    "Two or more critical flags shift the weights to 50/25/25 toward the heuristics; a domain score above 70 shifts them to 25/50/25 toward the domain check.",
    "Verdicts: 0 to 25 is SAFE, 26 to 60 SUSPICIOUS and 61 to 100 SCAM, with a breakdown and reasons.",
    "Confidence is high when the three layer scores are under 20 points apart, medium under 40, and low otherwise.",
    "In internal validation it reached about 95% accuracy with under 5% false positives, and it answers in under 3 s.",
    "It is built with Langflow and OpenRouter, with an HTML, CSS and JavaScript front end. It does not use FastAPI.",
    "No data is stored and no account is needed.",
    "The domain validator visits the URLs in a posting and reads the job description.",
  ],
};

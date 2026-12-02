import type { Project } from "../types";
import { cell, gridSize } from "./diagram";

/**
 * P3. Facts: docs/CONTENT-SOURCES.md, "P3 DetectAI" and the DetectAI additions.
 * DetectAI calls existing Hugging Face models; it did not train classifiers.
 */
export const detectai: Project = {
  slug: "detectai",
  p: 3,
  title: "DetectAI",
  kicker: "Android · ML ensemble",
  oneLiner:
    "An Android app that checks whether a piece of text or an image is AI-generated, using Hugging Face detectors behind a Flask API.",
  context: "Android app and API, 2025",
  team: {
    note: "Team project with Rohan R and Hemanth Raj. The app's About screen credits all three.",
  },
  stack: ["Kotlin", "Android", "Python", "Flask", "Hugging Face", "Docker", "GitHub Actions"],
  problem: [
    "AI-generated text and images are getting harder to tell apart from human writing and real photos.",
    "Detection tools are often too technical for everyday users, so DetectAI puts the check in a phone app.",
  ],
  built: [
    {
      heading: "Android app",
      points: [
        "A Kotlin app with Image and Text tabs, built with Fragments, ViewBinding and RecyclerView.",
        "Each result shows a percentage, a label and the reasons behind it. Text results quote the sentences that drove the score; image results list checks such as missing camera EXIF data.",
        "Past checks are kept in a history on the phone. The app has light and dark themes and is released as an APK on GitHub.",
      ],
    },
    {
      heading: "Detection API",
      points: [
        "A Flask backend with GET /health, POST /analyze for text and POST /analyze-image for images.",
        "Text goes to Hello-SimpleAI/chatgpt-detector-roberta. Images go to two detectors, umm-maybe/AI-image-detector and Organika/sdxl-detector, and their results are combined through ensemble agreement and confidence aggregation.",
        "The API runs as a Docker Space on Hugging Face, synced from GitHub by GitHub Actions. Images and text are processed and not stored on the server.",
      ],
    },
  ],
  metrics: [
    {
      value: "3",
      label: "Hugging Face detectors",
      context: "1 for text, 2 for images",
      source: "R-DetectAI; DetectAI-App README",
    },
    {
      value: "2–4",
      unit: "s",
      label: "End-to-end time per check",
      source: "R-DetectAI",
    },
    {
      value: "100+",
      label: "Mixed test samples",
      context: "AI-generated and human-written",
      source: "R-DetectAI",
    },
  ],
  decisions: [
    "Results show a probability and the reasons behind it, in place of a bare AI or human label.",
    "The models run on the server instead of the phone, which keeps the app small.",
    "Existing Hugging Face detectors, with two of them combined for images. No classifier was trained for the app.",
  ],
  diagram: {
    ...gridSize(5, 3),
    nodes: [
      { id: "app", label: "Android app", sublabel: "Kotlin · history on device", ...cell(0, 1), kind: "ui" },
      { id: "api", label: "Flask API", sublabel: "Hugging Face Space", ...cell(1, 1), kind: "service" },
      { id: "text", label: "Text detector", sublabel: "chatgpt-detector-roberta", ...cell(2, 0), kind: "model" },
      { id: "image-a", label: "Image detector", sublabel: "AI-image-detector", ...cell(2, 1), kind: "model" },
      { id: "image-b", label: "Image detector", sublabel: "sdxl-detector", ...cell(2, 2), kind: "model" },
      { id: "ensemble", label: "Ensemble", sublabel: "agreement, confidence", ...cell(3, 1), kind: "service" },
      { id: "result", label: "Result screen", sublabel: "score, label, reasons", ...cell(4, 1), kind: "ui" },
      { id: "actions", label: "GitHub Actions", sublabel: "syncs the Space", ...cell(0, 2), kind: "external" },
    ],
    edges: [
      { from: "app", to: "api", label: "REST", animated: true },
      { from: "api", to: "text", label: "/analyze", animated: true },
      { from: "api", to: "image-a", label: "/analyze-image", animated: true },
      { from: "api", to: "image-b", animated: true },
      { from: "text", to: "ensemble", animated: true },
      { from: "image-a", to: "ensemble", animated: true },
      { from: "image-b", to: "ensemble", animated: true },
      { from: "ensemble", to: "result", label: "JSON", animated: true },
      { from: "actions", to: "api", label: "deploy", animated: false, dashed: true },
    ],
  },
  links: [
    { label: "GitHub", href: "https://github.com/kvkushal/DetectAI-App", kind: "github" },
    { label: "Download APK", href: "https://github.com/kvkushal/DetectAI-App/releases", kind: "apk" },
  ],
  video: {
    src: "https://res.cloudinary.com/dywnxdmgf/video/upload/v1767200263/demo_qctole.mp4",
    poster: "/images/projects/detectai/demo-poster.webp",
    caption:
      "Screen recording on an Android phone, no sound: an image check, a text check, the history list, settings and the help screen.",
  },
  images: [
    {
      src: "/images/projects/detectai/text-input.webp",
      width: 1080,
      height: 2241,
      alt: "DetectAI Text tab with a pasted paragraph about the history of Bengaluru and a Detect button.",
      caption: "Text check: paste a paragraph and tap Detect.",
    },
    {
      src: "/images/projects/detectai/text-result.webp",
      width: 1080,
      height: 2241,
      alt: "Text result screen: a ring at 76% with the label AI-Generated, and a Reasons list that quotes sentences from the paragraph, each marked as formulaic structure.",
      caption: "The text result quotes the sentences behind the score.",
    },
    {
      src: "/images/projects/detectai/image-result.webp",
      width: 1080,
      height: 2241,
      alt: "Image result screen: a ring at 67% with the label Real Image, and an Analysis list of no camera metadata, unusual dimensions, low resolution and an uncertainty note, with overall confidence low.",
      caption: "An image result with the checks it listed. Here the app reports low confidence.",
    },
  ],
  chipNotes: [
    "DetectAI is an Android app in Kotlin with a Flask backend that runs as a Docker Space on Hugging Face, synced from GitHub by GitHub Actions.",
    "Text goes to Hello-SimpleAI/chatgpt-detector-roberta. Images go to umm-maybe/AI-image-detector and Organika/sdxl-detector, combined as an ensemble.",
    "DetectAI uses existing Hugging Face models. It did not train classifiers of its own.",
    "The API has three endpoints: GET /health, POST /analyze for text and POST /analyze-image for images.",
    "The ensemble was tested on 100+ mixed AI-generated and human-written samples, and a check takes 2 to 4 s end to end.",
    "Results show a percentage, a label and reasons. History stays on the phone, and images and text are not stored on the server.",
    "DetectAI was a team project. The app's About screen credits Kushal KV, Rohan R and Hemanth Raj.",
    "The APK is on the releases page of github.com/kvkushal/DetectAI-App.",
    "The app needs an internet connection and accepts JPG, JPEG, PNG and WebP images up to 10 MB.",
  ],
};

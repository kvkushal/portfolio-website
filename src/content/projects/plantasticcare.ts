import type { Project } from "../types";
import { cell, gridSize } from "./diagram";

/** P7. Facts: docs/CONTENT-SOURCES.md, "P7 PlantasticCare" and the PlantasticCare additions. */
export const plantasticcare: Project = {
  slug: "plantasticcare",
  p: 7,
  title: "PlantasticCare",
  kicker: "Full stack · PWA",
  oneLiner:
    "A plant-care web app with a filterable library of 40+ indoor plants, care guides and a community forum, installable as a PWA that works offline.",
  context: "Full-stack web app, 2025",
  stack: ["JavaScript", "HTML/CSS", "Node.js", "Express", "MongoDB", "Mongoose", "JWT", "PWA"],
  problem: [
    "Plant-care advice is scattered across sites and often contradicts itself.",
    "Beginners have no single place to look up a plant, learn how to care for it and ask other growers.",
  ],
  built: [
    {
      heading: "Plant library and guides",
      points: [
        "The library has 40+ indoor plants with care details. Six filters (maintenance, sunlight, climate, soil, toxicity and watering) and search as you type narrow the list.",
        "Care guides cover watering, light, pests, propagation and troubleshooting.",
      ],
    },
    {
      heading: "Accounts and forum",
      points: [
        "Sign-up and login use JWT, with passwords hashed by bcrypt. Signed-in users keep favourites and a personal dashboard.",
        "Forum posts take up and down votes and comments, stored in MongoDB through Mongoose.",
      ],
    },
    {
      heading: "API and offline use",
      points: [
        "A Node.js and Express REST API has 14 endpoints for accounts, plants, favourites, the forum, a newsletter and a contact form, with rate limiting and XSS protection.",
        "A web app manifest and a service worker make the site installable on phones and desktops, and cached pages keep it usable offline.",
      ],
    },
  ],
  metrics: [
    { value: "40+", label: "Indoor plants in the library", source: "PlantasticCare README" },
    {
      value: "6",
      label: "Library filters",
      context: "maintenance, sunlight, climate, soil, toxicity, watering",
      source: "PlantasticCare-SHOT plant-library.png",
    },
    {
      value: "14",
      label: "REST endpoints",
      context: "accounts, plants, favourites, forum, newsletter, contact",
      source: "PlantasticCare README API tables",
    },
  ],
  decisions: [
    "Vanilla JavaScript instead of a framework, because I wanted to learn the fundamentals first.",
    "A PWA for offline use and installation, without the work of a native app.",
    "Search, filters and favourites came before personal features such as care reminders.",
  ],
  diagram: {
    ...gridSize(4, 2),
    nodes: [
      { id: "visitor", label: "Plant owner", sublabel: "phone or desktop", ...cell(0, 0), kind: "person" },
      { id: "web", label: "Web app", sublabel: "HTML, CSS, vanilla JS", ...cell(1, 0), kind: "ui" },
      { id: "worker", label: "Service worker", sublabel: "offline cache", ...cell(1, 1), kind: "service" },
      { id: "api", label: "Express API", sublabel: "JWT, rate limits", ...cell(2, 0), kind: "service" },
      { id: "db", label: "MongoDB", sublabel: "users, posts, favourites", ...cell(3, 0), kind: "store" },
    ],
    edges: [
      { from: "visitor", to: "web", label: "browse, post", animated: true },
      { from: "web", to: "worker", label: "cache", animated: false },
      { from: "web", to: "api", label: "REST + JWT", animated: true },
      { from: "api", to: "db", label: "Mongoose", animated: true },
    ],
  },
  links: [
    { label: "Live site", href: "https://plantasticcare.onrender.com/", kind: "live" },
    { label: "GitHub", href: "https://github.com/kvkushal/PlantasticCare", kind: "github" },
  ],
  video: {
    src: "https://res.cloudinary.com/dywnxdmgf/video/upload/v1767200997/demo_wol0l0.mp4",
    poster: "/images/projects/plantasticcare/demo-poster.webp",
    caption:
      "Screen recording, no sound: the home page, the plant library and its filters, the care guides, a new forum post and the user dashboard.",
  },
  images: [
    {
      src: "/images/projects/plantasticcare/plant-library.webp",
      width: 1892,
      height: 1715,
      alt: "PlantasticCare plant library: a navigation bar with search, a Find Your Perfect Plant panel with six filter dropdowns, and illustrated plant cards such as Moth Orchid, Nerve Plant and Croton, each with a heart button for favourites.",
      caption: "The plant library and its six filters.",
    },
    {
      src: "/images/projects/plantasticcare/forum.webp",
      width: 1892,
      height: 2015,
      alt: "Community forum page: a form to create a post with a title and content, and a post asking what is wrong with a spider plant, with up and down vote buttons and a comment box.",
      caption: "The forum: posting, voting and comments.",
    },
  ],
  chipNotes: [
    "PlantasticCare has a library of 40+ indoor plants with six filters: maintenance, sunlight, climate, soil, toxicity and watering.",
    "It also has care guides, a community forum with votes and comments, favourites and a personal dashboard.",
    "The front end is vanilla HTML, CSS and JavaScript. The backend is Node.js and Express on MongoDB with Mongoose.",
    "Accounts use JWT with bcrypt-hashed passwords, and the API has rate limiting and XSS protection.",
    "It is an installable PWA with a service worker for offline use.",
    "The REST API has 14 endpoints across accounts, plants, favourites, the forum, a newsletter and a contact form.",
    "The front end uses vanilla JavaScript instead of a framework, to learn the fundamentals first.",
    "The live site is plantasticcare.onrender.com.",
  ],
};

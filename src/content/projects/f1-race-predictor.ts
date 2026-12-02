import type { Project } from "../types";
import { cell, gridSize } from "./diagram";

/**
 * P8. Facts: docs/CONTENT-SOURCES.md, "P8 F1 Race Predictor" and the F1
 * additions. The README's model accuracy figures are not confirmed, so none
 * appear here. Motorsport wording only: no team names, drivers or event names,
 * and no demo video (it shows real team and driver names).
 */
export const f1RacePredictor: Project = {
  slug: "f1-race-predictor",
  p: 8,
  title: "F1 Race Predictor",
  kicker: "LightGBM · FastAPI",
  oneLiner:
    "A web app that predicts the qualifying and race finishing order for the 2025 season from past results, current form and live weather at the circuit.",
  context: "Personal project, 2025",
  stack: ["Python", "FastAPI", "LightGBM", "scikit-learn", "FastF1", "OpenWeatherMap", "React", "Docker"],
  problem: [
    "A race result depends on things that change from weekend to weekend: the weather, the type of track and recent form.",
    "Fans and analysts often go on instinct. The project tests how far structured historical data can go in predicting a finishing order.",
  ],
  built: [
    {
      heading: "Data and features",
      points: [
        "Lap times, tyre life and compounds come from FastF1, historical results from the Ergast API and race weather from OpenWeatherMap.",
        "The features are lap time, tyre life and compound, air and track temperature, humidity, qualifying position, driver and team encoding, and form over the last 5 races.",
      ],
    },
    {
      heading: "Models and API",
      points: [
        "Two LightGBM models: one predicts each driver's finishing position, the other each constructor's.",
        "Predictions draw on current-season qualifying times first, then track-type strengths (street, technical, power), then championship form, then the trained models.",
        "A FastAPI backend serves circuits, drivers and predictions with Pydantic schemas and has fallbacks for when the weather service fails. Pytest covers the endpoints, the services and those fallbacks.",
      ],
    },
    {
      heading: "Front end",
      points: [
        "The React 19 and Vite front end lists the 24 circuits on the 2025 calendar. Choosing one shows live weather at the track, the predicted order with podium and points probabilities, and the constructor ranking.",
      ],
    },
  ],
  metrics: [
    { value: "24", label: "Circuits on the 2025 calendar", source: "F1-Race-Predictor README (frontend features)" },
    {
      value: "2",
      label: "LightGBM models",
      context: "driver position and constructor position",
      source: "F1-Race-Predictor README (train models)",
    },
    {
      value: "3",
      label: "Data sources",
      context: "FastF1, Ergast API, OpenWeatherMap",
      source: "F1-Race-Predictor README",
    },
    { value: "5", label: "Races in the recent-form feature", source: "F1-Race-Predictor README (model features)" },
  ],
  decisions: [
    "LightGBM instead of deep learning, because it is faster to iterate on and easier to interpret on tabular race data.",
    "Rolling features for recent form, so predictions follow how the season is going.",
  ],
  diagram: {
    ...gridSize(5, 3),
    nodes: [
      { id: "fastf1", label: "FastF1", sublabel: "laps, tyres, qualifying", ...cell(0, 0), kind: "external" },
      { id: "ergast", label: "Ergast API", sublabel: "historical results", ...cell(0, 1), kind: "external" },
      { id: "features", label: "Feature engineering", sublabel: "form over 5 races", ...cell(1, 1), kind: "service" },
      { id: "weather", label: "OpenWeatherMap", sublabel: "race weather", ...cell(1, 2), kind: "external" },
      { id: "models", label: "LightGBM", sublabel: "driver, constructor", ...cell(2, 1), kind: "model" },
      { id: "api", label: "FastAPI", sublabel: "/predict/qualifying", ...cell(3, 1), kind: "service" },
      { id: "app", label: "React app", sublabel: "24 circuits", ...cell(4, 1), kind: "ui" },
    ],
    edges: [
      { from: "fastf1", to: "features", animated: true },
      { from: "ergast", to: "features", animated: true },
      { from: "weather", to: "features", label: "per race", animated: true },
      { from: "features", to: "models", label: "training data", animated: true },
      { from: "models", to: "api", label: "predictions", animated: true },
      { from: "weather", to: "api", label: "live", animated: true },
      { from: "api", to: "app", label: "JSON", animated: true },
    ],
  },
  links: [
    { label: "Live app", href: "https://f1raceprediction.netlify.app/", kind: "live" },
    { label: "GitHub", href: "https://github.com/kvkushal/F1-Race-Predictor", kind: "github" },
  ],
  images: [
    {
      src: "/images/projects/f1-race-predictor/race-picker.webp",
      width: 1919,
      height: 1004,
      alt: "F1 Race Predictor start screen: a dropdown of 2025 race weekends listed with country codes, from Australia to Singapore, next to a Predict Race button.",
      caption: "Picking a race weekend from the 2025 calendar.",
    },
    {
      src: "/images/projects/f1-race-predictor/race-weather.webp",
      width: 1228,
      height: 640,
      alt: "Prediction header for round 5 of the 2025 season, with the live weather panel: 28 °C air, 36 °C track, 28% humidity, clear.",
      caption: "Live weather for the selected round, from OpenWeatherMap.",
    },
  ],
  chipNotes: [
    "F1 Race Predictor predicts qualifying and race order for the 2025 season from historical results, current form and live weather.",
    "The backend is FastAPI with LightGBM and scikit-learn; the front end is React 19 with Vite.",
    "Data comes from FastF1, the Ergast API and OpenWeatherMap.",
    "Model features: lap time, tyre life and compound, air and track temperature, humidity, qualifying position, driver and team encoding, and form over the last 5 races.",
    "There are two models, one for driver position and one for constructor position.",
    "Predictions use current qualifying times first, then track-type strengths, then championship form, then the trained models.",
    "The model accuracy figures in the README have not been confirmed, so they are not quoted on this site.",
    "The live app is at f1raceprediction.netlify.app.",
  ],
};

import type { RadioAction } from "@/features/radio/protocol";
import type { ChapterId } from "../types";

/**
 * Suggested questions for the team radio, three per chapter, answered from
 * this file without calling the API. Facts come from src/content (and
 * docs/CONTENT-SOURCES.md); faq.test.ts checks every number against the
 * content files. Answers stay under 600 characters so they can go back to the
 * model as conversation history.
 */

export interface FaqEntry {
  id: string;
  question: string;
  answer: string;
  /** Chapter or project ids the answer links to. The first is the main one. */
  sources: readonly ChapterId[];
  /** Page action to run when the visitor picks this question. */
  action?: RadioAction;
}

export type FaqChapter = Exclude<ChapterId, "boot">;

type Three = readonly [FaqEntry, FaqEntry, FaqEntry];

export const FAQ: Readonly<Record<FaqChapter, Three>> = {
  hero: [
    {
      id: "hero-who",
      question: "Who is Kushal?",
      answer:
        "Kushal KV is a software engineer in Bengaluru who works on ML and backends. He studies Computer Science and Engineering (Data Science) at BMS College of Engineering and graduates in 2027. The site covers HALO, a team capstone wearable that sends a first responder's vital signs over LoRa, and team work on grapheme-to-phoneme conversion at Samsung R&D. At Amazon he built and launched a feature that records why customers leave a rewards program.",
      sources: ["hero", "halo", "experience"],
    },
    {
      id: "hero-start",
      question: "Where should I start?",
      answer:
        "P1 HALO, a team capstone: a two-strap ESP32 wearable and a LoRa gateway that send a first responder's vital signs, falls and gas readings to a command dashboard. After that, the Amazon and Samsung internships under Experience.",
      sources: ["halo", "experience"],
    },
    {
      id: "hero-numbers",
      question: "What do the three numbers mean?",
      answer:
        "369.7 ms is how long one HALO LoRa packet is on air, down from 963.6 ms for the old text packet. 0.03% is the phoneme error rate of the G2P model from Samsung R&D, on 5,476 test words. The 0 is from Amazon: no failed customer requests when he moved a live payments service to a new CDK pipeline, with 0 minutes of outage.",
      sources: ["hero", "halo", "experience"],
    },
  ],
  about: [
    {
      id: "about-study",
      question: "Where does Kushal study?",
      answer:
        "BMS College of Engineering in Bengaluru. He studies Computer Science and Engineering (Data Science) and graduates in 2027.",
      sources: ["about"],
    },
    {
      id: "about-skills",
      question: "What does he work with?",
      answer:
        "Mostly Java, Python and TypeScript. For web and cloud: AWS (Lambda, SQS, KMS, CloudWatch, CDK), FastAPI, Flask and React. For ML: PyTorch, TensorFlow, scikit-learn and Hugging Face. His skills list also covers ESP32, LoRa and ESP-NOW.",
      sources: ["about"],
    },
    {
      id: "about-internships",
      question: "Where has he interned?",
      answer:
        "Samsung R&D Institute India from January to June 2026, on grapheme-to-phoneme conversion for Indian-language text-to-speech. Then Amazon from July to December 2026, as a software development engineer intern on Shop with Points.",
      sources: ["experience", "g2p"],
    },
  ],
  halo: [
    {
      id: "halo-team",
      question: "Who built HALO?",
      answer:
        "A three-person team at BMS College of Engineering: Kushal KV, Hemanth Raj MV and Rohan R. HALO was their capstone project, Feb to Nov 2026.",
      sources: ["halo"],
    },
    {
      id: "halo-packet",
      question: "Why a binary packet?",
      answer:
        "Airtime. The old text packet was about 190 bytes and spent 963.6 ms on air. The 62-byte binary packet takes 369.7 ms, so at one packet a second the channel is busy 37.0% of the time instead of 96.4%. The shorter airtime made the 2 s and 5 s intervals possible.",
      sources: ["halo"],
    },
    {
      id: "halo-fall",
      question: "Show me a fall.",
      answer:
        "Running the fall scenario on the HALO command center. It's simulated data. On the real arm strap, a fall needs an impact above 2.5 g or a free fall, then 1.5 s of stillness, then an orientation change of at least 35°.",
      sources: ["halo"],
      action: { name: "startHaloScenario", args: { scenario: "fall" } },
    },
  ],
  g2p: [
    {
      id: "g2p-what",
      question: "What was the G2P project?",
      answer:
        "A team project from Kushal's R&D internship at Samsung R&D Institute India. One shared Transformer of about 1.4M parameters turns Hindi, Gujarati and Marathi words into phonemes for text-to-speech. Its phoneme error rate is 0.03% on 5,476 test words.",
      sources: ["g2p", "experience"],
    },
    {
      id: "g2p-folding",
      question: "What is phoneme folding?",
      answer:
        "Merging phonemes that are variants of one sound. 19 hand-written rules fold 57 symbols into 39 classes, 31.6% fewer. A long vowel folds into its short form, for example, and a nukta consonant into its base consonant. The phoneme error rate went from 0.03% to 0.08%.",
      sources: ["g2p"],
    },
    {
      id: "g2p-quality",
      question: "Did the smaller set hurt speech quality?",
      answer:
        "No. The test used 6 VITS voices, one per language and phoneme set, and DNSMOS scores for 176 paired utterances. Paired t-tests, Wilcoxon tests and bootstrap confidence intervals found no significant difference.",
      sources: ["g2p"],
    },
  ],
  detectai: [
    {
      id: "detectai-what",
      question: "What does DetectAI do?",
      answer:
        "It's an Android app that checks whether a piece of text or an image is AI-generated. The Kotlin app sends it to a Flask API that runs Hugging Face detectors, and the result comes back in 2 to 4 s as a percentage, a label and the reasons. It was a team project with Rohan R and Hemanth Raj.",
      sources: ["detectai"],
    },
    {
      id: "detectai-models",
      question: "Which models does it use?",
      answer:
        "Existing Hugging Face models; no classifier was trained for the app. Text goes to Hello-SimpleAI/chatgpt-detector-roberta. Images go to umm-maybe/AI-image-detector and Organika/sdxl-detector, and their results are combined.",
      sources: ["detectai"],
    },
    {
      id: "detectai-privacy",
      question: "Does it keep what I upload?",
      answer:
        "No. Images and text are processed on the server and not stored. The history of past checks stays on the phone.",
      sources: ["detectai"],
    },
  ],
  scamshield: [
    {
      id: "scamshield-score",
      question: "How does ScamShield score a posting?",
      answer:
        "Three layers run on every posting: 50+ heuristic scam indicators, a live domain check and an LLM read through OpenRouter. The scores are weighted 30/30/40, and the total lands in SAFE (0 to 25), SUSPICIOUS (26 to 60) or SCAM (61 to 100).",
      sources: ["scamshield"],
    },
    {
      id: "scamshield-weights",
      question: "When do the weights change?",
      answer:
        "Two or more critical flags, such as an upfront fee, shift them to 50/25/25 toward the heuristics. A domain score above 70 shifts them to 25/50/25 toward the domain check. Otherwise it's 30/30/40.",
      sources: ["scamshield"],
    },
    {
      id: "scamshield-accuracy",
      question: "How accurate is it?",
      answer:
        "About 95% accuracy with under 5% false positives, both from internal validation, and a check takes under 3 s. It won a Special Mention at the GenAI Hackathon 2025.",
      sources: ["scamshield"],
    },
  ],
  "aadhaar-nexus": [
    {
      id: "aadhaar-what",
      question: "What does Aadhaar N.E.X.U.S measure?",
      answer:
        "How evenly Aadhaar enrolment and update services reach people. It scores 824 districts across 36 States and UTs with a Digital Equity Index from 0 to 1, which combines access stress, update burden and stability risk.",
      sources: ["aadhaar-nexus"],
    },
    {
      id: "aadhaar-classes",
      question: "How are districts classified?",
      answer:
        "With rules, so every class can be explained. Each district is Healthy, Access Stress, Update Burden or Stability Risk, and a monthly variance above 0.45 flags it as volatile. Scores are normalized within each state.",
      sources: ["aadhaar-nexus"],
    },
    {
      id: "aadhaar-privacy",
      question: "Does it use personal data?",
      answer:
        "No. It works on operational metadata from enrolment and update records, with no citizen-level data.",
      sources: ["aadhaar-nexus"],
    },
  ],
  "hls-monitor": [
    {
      id: "hls-what",
      question: "What does HLS Monitor check?",
      answer:
        "Live HLS streams, every 7 seconds. It fetches each manifest, checks that the media sequence keeps advancing, and flags jumps, resets, discontinuities and stale playlists. Every stream gets a health score from 0 to 100.",
      sources: ["hls-monitor"],
    },
    {
      id: "hls-score",
      question: "How is the health score worked out?",
      answer:
        "An offline, failing or stale stream loses points at once. A sliding window of about the last 12 minutes counts jumps, resets and errors, and those penalties decay as time passes since the last error.",
      sources: ["hls-monitor"],
    },
    {
      id: "hls-team",
      question: "Was it a team project?",
      answer:
        "Yes. A team built it for Amagi Learning Hub, and it was a finalist, awarded at Amagination 2025. The main repository is Suraj-B12/HLS_Monitor, and Kushal's copy is a fork of it.",
      sources: ["hls-monitor"],
    },
  ],
  plantasticcare: [
    {
      id: "plantastic-what",
      question: "What is PlantasticCare?",
      answer:
        "A plant-care web app: a library of 40+ indoor plants with six filters, care guides and a community forum. It installs as a PWA and works offline.",
      sources: ["plantasticcare"],
    },
    {
      id: "plantastic-stack",
      question: "What's it built with?",
      answer:
        "Vanilla HTML, CSS and JavaScript in front, Node.js and Express on MongoDB behind. Sign-in uses JWT with bcrypt-hashed passwords, and the REST API has 14 endpoints.",
      sources: ["plantasticcare"],
    },
    {
      id: "plantastic-why",
      question: "Why no framework?",
      answer:
        "The aim was to learn the fundamentals first, so the front end is vanilla HTML, CSS and JavaScript. The PWA covers offline use without the work of a native app.",
      sources: ["plantasticcare"],
    },
  ],
  "f1-race-predictor": [
    {
      id: "f1-what",
      question: "What does the F1 predictor do?",
      answer:
        "It predicts the qualifying and race finishing order for the 2025 season from past results, current form and live weather at the circuit.",
      sources: ["f1-race-predictor"],
    },
    {
      id: "f1-model",
      question: "How does the model work?",
      answer:
        "Two LightGBM models, one for driver position and one for constructor position. The features include lap time, tyre life and compound, air and track temperature, humidity, qualifying position and form over the last 5 races.",
      sources: ["f1-race-predictor"],
    },
    {
      id: "f1-accuracy",
      question: "How accurate is it?",
      answer:
        "The accuracy figures in the repository's README haven't been confirmed yet, so this site doesn't quote them.",
      sources: ["f1-race-predictor"],
    },
  ],
  experience: [
    {
      id: "exp-amazon",
      question: "What did he build at Amazon?",
      answer:
        "As a software development engineer intern on Shop with Points, Jul to Dec 2026, he built and launched a feature that records why customers leave its rewards programs. It runs from a React dialog through a Java endpoint and a cross-account SQS queue to a Java Lambda that stores each answer once in Redshift.",
      sources: ["experience"],
    },
    {
      id: "exp-amazon-more",
      question: "What else did he handle at Amazon?",
      answer:
        "He set up GDPR deletion and data-access handling for the feedback store, which now serves 50K to 120K deletion requests a day. He also moved a live payments service (JCB Points) to a new CDK pipeline with 0 failed customer requests and 0 minutes of outage. And after finding that 34 of 65 alarms per stage watched metrics the service never emits, he rebuilt them on real metrics.",
      sources: ["experience"],
    },
    {
      id: "exp-samsung",
      question: "What did he do at Samsung?",
      answer:
        "He was an R&D intern at Samsung R&D Institute India from Jan to Jun 2026, on a team project: grapheme-to-phoneme conversion for Indic text-to-speech. A shared 1.4M-parameter Transformer handles Hindi, Gujarati and Marathi, and 19 folding rules cut the phoneme set from 57 to 39 classes.",
      sources: ["experience", "g2p"],
    },
  ],
  projects: [
    {
      id: "projects-count",
      question: "How many projects are there?",
      answer:
        "Eight, numbered P1 to P8: HALO, Multilingual G2P, DetectAI, ScamShield, Aadhaar N.E.X.U.S, HLS Monitor, PlantasticCare and the F1 Race Predictor. They are all on one page under Projects.",
      sources: ["projects"],
    },
    {
      id: "projects-live",
      question: "Which ones can I try?",
      answer:
        "Aadhaar N.E.X.U.S, HLS Monitor, PlantasticCare and the F1 Race Predictor have live links, and DetectAI has an APK on GitHub. On this site you can also run HALO's command center on simulated responders.",
      sources: ["projects", "halo"],
    },
    {
      id: "projects-first",
      question: "Which one should I look at first?",
      answer:
        "P1 HALO, a team capstone: two ESP32 straps and a LoRa gateway that send a first responder's vital signs, falls and gas readings to a command dashboard, with no mobile network needed.",
      sources: ["halo"],
    },
  ],
  radio: [
    {
      id: "radio-contact",
      question: "How do I reach Kushal?",
      answer: "Email: kushalkv2004@gmail.com. LinkedIn: linkedin.com/in/kushal-kv. Code: github.com/kvkushal.",
      sources: ["radio"],
    },
    {
      id: "radio-resume",
      question: "Can I see the resume?",
      answer: "Opening it in a new tab. It's a PDF on this site.",
      sources: ["radio"],
      action: { name: "openResume", args: {} },
    },
    {
      id: "radio-scope",
      question: "What can you answer?",
      answer:
        "Questions about Kushal's work: the eight projects, the Amazon and Samsung internships, his skills, education and how to reach him. Answers come from this site's content. If something isn't covered, I'll say so.",
      sources: ["radio"],
    },
  ],
};

/** Suggested questions for a chapter. The boot screen gets the hero's. */
export function faqFor(chapter: ChapterId): Three {
  return FAQ[chapter === "boot" ? "hero" : chapter];
}

/** Every entry by id. */
export const faqById: Readonly<Record<string, FaqEntry>> = Object.fromEntries(
  Object.values(FAQ).flatMap((entries) => entries.map((entry) => [entry.id, entry])),
);

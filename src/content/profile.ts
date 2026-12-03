import type { Profile } from "./types";

export const profile: Profile = {
  name: "Kushal KV",
  shortName: "Kushal",
  location: "Bengaluru, India",
  email: "kushalkv2004@gmail.com",
  links: [
    { label: "GitHub", href: "https://github.com/kvkushal", kind: "github" },
    { label: "LinkedIn", href: "https://www.linkedin.com/in/kushal-kv/", kind: "linkedin" },
    { label: "Email", href: "mailto:kushalkv2004@gmail.com", kind: "email" },
    { label: "Resume", href: "/resume/Kushal_KV_Resume.pdf", kind: "resume" },
  ],
  heroStats: [
    {
      value: "369.7",
      unit: "ms",
      label: "Time on air per HALO radio packet",
      context: "down from 963.6 ms as text",
      source: "HALO-POSTER results table",
    },
    {
      value: "0.03",
      unit: "%",
      label: "Phoneme error, Samsung R&D",
      context: "on 5,476 test words in Hindi, Gujarati and Marathi",
      source: "R-HALO, Samsung bullets",
    },
    {
      value: "0",
      unit: "failed requests",
      label: "Live Amazon payments migration",
      context: "0 minutes of outage, 23-second rollback",
      source: "R-HALO, Amazon bullets",
    },
  ],
  role: "Software engineer · ML and backends",
  // From src/content/experience.ts: Amazon (Jul to Dec 2026) and Samsung R&D Institute India (Jan to Jun 2026).
  credentials: "Interned at Amazon and Samsung R&D",
  intro:
    "When a first responder goes down, the HALO wearable my team built sends a MAYDAY within a second, with no mobile network to rely on. I also build speech models for Indian languages and payments software at Amazon.",
  // First person, from the OLD-SITE bio (personalInfo.bio) brought up to date with R-HALO.
  about: [
    "The problems I like most are the ones where models meet production constraints: messy data, delayed signals and systems that have to handle failure. I enjoy working end to end, from feature engineering and validation to serving a model through an API or a dashboard that people use. I care about clarity in code and in reasoning.",
    "I study Computer Science and Engineering (Data Science) at BMS College of Engineering. I interned at Samsung R&D Institute India from January to June 2026, in a team working on multilingual grapheme-to-phoneme conversion for Indic text-to-speech. Then I spent July to December as a software development engineer intern at Amazon, on Shop with Points.",
    "From September 2025 to October 2026 I was President of DSync, the Data Science Club at BMSCE, where I ran technical workshops and peer-learning sessions on applied ML and analytics.",
  ],
  education: {
    school: "BMS College of Engineering, Bengaluru",
    degree: "B.E. Computer Science and Engineering (Data Science)",
  },
  leadership: [
    {
      role: "President",
      org: "DSync, the Data Science Club at BMSCE",
      periodLabel: "Sep 2025 to Oct 2026",
      note: "Ran technical workshops and peer-learning sessions on applied ML and analytics, and planned club events.",
    },
    {
      role: "Department Coordinator",
      org: "PhaseShift, BMSCE technical fest",
      periodLabel: "Dec 2023 and Sep 2025",
      note: "Planning, budgeting and sponsorship coordination.",
    },
    {
      role: "Club Coordinator",
      org: "UTSAV, BMSCE cultural fest",
      periodLabel: "May 2025",
      note: "Event planning and sponsorship outreach.",
    },
  ],
  awards: [
    "Special Mention, GenAI Hackathon 2025 (ScamShield)",
    "Finalist, awarded at Amagination 2025 (HLS Monitor, Amagi Learning Hub)",
  ],
  skills: [
    { group: "Languages", items: ["Java", "Python", "TypeScript", "C++", "SQL", "JavaScript", "Kotlin", "R"] },
    {
      group: "Web and cloud",
      items: ["AWS (Lambda, SQS, KMS, CloudWatch, CDK)", "FastAPI", "Flask", "React", "REST APIs", "Docker"],
    },
    {
      group: "ML and data",
      items: ["PyTorch", "TensorFlow", "scikit-learn", "Hugging Face", "Pandas", "NumPy", "Matplotlib"],
    },
    { group: "IoT and embedded", items: ["ESP32", "Arduino", "LoRa", "ESP-NOW", "I2C", "SPI", "UART"] },
    {
      group: "Databases and tools",
      items: ["PostgreSQL", "Amazon Redshift", "MongoDB", "Firebase", "Git", "Linux", "Jupyter", "Power BI"],
    },
  ],
  resumeHref: "/resume/Kushal_KV_Resume.pdf",
  contactFormEndpoint: "https://formspree.io/f/mwvpekvg",
};

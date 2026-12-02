import type { RadioErrorCode, RadioMode } from "./protocol";

/** Visible text in the radio panel (humanizer pass 2026-12-01). */
export const COPY = {
  title: "Team radio",
  station: "Kushal's pit wall",
  scope: "Chip answers questions about Kushal's work from this site's content.",
  greeting: "Chip here. Ask about Kushal's projects and internships, or how to reach him.",
  suggested: "Suggested",
  placeholder: "Ask about Kushal's work",
  privacy:
    "Typed questions go to Google's Gemini API. On the free tier Google may use them to improve its products, so don't share personal details.",
  waiting: "Waiting for reply",
  slow: "Still waiting on the model. It's slow to answer right now.",
  stopped: "Stopped.",
  truncated: "Cut off here.",
  send: "Send",
  stop: "Stop",
  close: "Close the team radio",
  clear: "Clear",
  email: "Email Kushal",
  resume: "Open resume",
  repeatAction: "Run again",
} as const;

export const MODE_COPY: Readonly<Record<RadioMode, { label: string; hint: string }>> = {
  recruiter: { label: "Recruiter", hint: "60-second summary" },
  engineer: { label: "Engineer", hint: "Technical detail" },
};

export const ERROR_COPY: Readonly<Record<RadioErrorCode, { status: string; text: string; contact: boolean }>> = {
  "radio-offline": {
    status: "Link down",
    text: "The radio's down: the answer service isn't responding, so typed questions won't get through for now. The suggested questions still work, and you can reach Kushal directly.",
    contact: true,
  },
  "rate-limited": {
    status: "Rate limited",
    text: "Too many calls on this channel. Give it a minute and ask again, or reach Kushal directly.",
    contact: true,
  },
  "bad-request": {
    status: "Not sent",
    text: "That message didn't go through. Try again; messages can be up to 600 characters.",
    contact: false,
  },
};

/** Readout next to the waveform. */
export const SIGNAL_COPY = {
  standby: "Standby",
  waiting: "Waiting",
  speaking: "Receiving",
  down: "Link down",
  limited: "Rate limited",
} as const;

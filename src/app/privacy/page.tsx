import type { Metadata } from "next";
import Link from "next/link";
import { profile } from "@/content/profile";
import { AnalyticsToggle } from "@/features/privacy/AnalyticsToggle";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What this site collects, who processes it, and how to turn analytics off.",
  alternates: { canonical: "/privacy" },
};

const sections: { title: string; body: string[] }[] = [
  {
    title: "Analytics",
    body: [
      "I use Vercel Web Analytics and Speed Insights to count page views and see where visits come from (referrer, country, device and browser) and how fast pages load. Neither sets cookies.",
      "If behaviour analytics are switched on, PostHog also records which sections you reach, how far you scroll, what you click, page performance and errors, and replays of sessions with every typed input masked. The chat and the contact form are never captured. PostHog keeps its ids in session storage, so each visit is a separate session and nothing links your visits across days.",
      "If your browser sends Do Not Track or Global Privacy Control, or you turn analytics off below, nothing is sent: PostHog does not load, and the Vercel scripts drop their events.",
    ],
  },
  {
    title: "The team radio (Chip)",
    body: [
      "Questions you type into the team radio are sent to Google's Gemini API to write the answer. This site does not store them. On Gemini's free tier, Google may use them to improve its products, so please don't share personal details there.",
    ],
  },
  {
    title: "The contact form",
    body: ["Messages from the contact form go through Formspree, which delivers them to my inbox. Only what you write in the form is sent."],
  },
  {
    title: "Settings kept in your browser",
    body: [
      "Turning sound on or analytics off is remembered in this browser's local storage (kv-sound and kv-analytics-optout). Two flags in session storage make the boot sequence and Chip's hint show once per visit. None of these is sent anywhere.",
    ],
  },
  {
    title: "Hosting",
    body: ["The site runs on Vercel, which keeps standard request logs for operating the service."],
  },
];

export default function PrivacyPage() {
  const email = profile.email;
  return (
    <main className="min-h-dvh px-5 pt-28 pb-24 sm:px-8 lg:pr-12 lg:pl-[calc(var(--tower-w,13.5rem)+2.5rem)]">
      <div className="max-w-[46rem]">
        <p className="label text-ash">
          <span className="text-signal">Privacy</span> · what this site collects
        </p>
        <h1 className="mt-4 font-serif text-[clamp(3rem,7vw,5.5rem)] leading-[0.95] text-paper italic">Privacy</h1>
        <div className="mt-10 grid gap-10">
          {sections.map((s) => (
            <section key={s.title} aria-labelledby={`privacy-${s.title}`}>
              <h2 id={`privacy-${s.title}`} className="label text-signal">
                {s.title}
              </h2>
              <div className="mt-4 grid gap-4">
                {s.body.map((p) => (
                  <p key={p.slice(0, 24)} className="text-[1.0625rem] leading-[1.65] text-paper/90">
                    {p}
                  </p>
                ))}
              </div>
            </section>
          ))}
          <section aria-labelledby="privacy-choice">
            <h2 id="privacy-choice" className="label text-signal">
              Your choice
            </h2>
            <div className="mt-4">
              <AnalyticsToggle />
            </div>
          </section>
          <p className="text-[1.0625rem] leading-[1.65] text-mist">
            Questions about any of this: <a className="text-paper underline" href={`mailto:${email}`}>{email}</a>.{" "}
            <Link href="/" className="text-paper underline">
              Back to the pit wall
            </Link>
            .
          </p>
        </div>
      </div>
    </main>
  );
}

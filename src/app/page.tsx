import { profile } from "@/content/profile";
import { HomeChapters } from "@/features/home";
import { SITE_URL } from "@/lib/utils";

/** Person structured data for search engines (schema.org). */
const personJsonLd = {
  "@context": "https://schema.org",
  "@type": "Person",
  name: profile.name,
  url: SITE_URL,
  jobTitle: "Software engineer",
  description:
    "Software engineer in Bengaluru working on ML and backends: HALO, a LoRa wearable for first responders; multilingual G2P at Samsung R&D; backend work at Amazon.",
  address: { "@type": "PostalAddress", addressLocality: "Bengaluru", addressCountry: "IN" },
  alumniOf: { "@type": "CollegeOrUniversity", name: "BMS College of Engineering" },
  sameAs: profile.links.filter((l) => l.kind === "github" || l.kind === "linkedin").map((l) => l.href),
  knowsAbout: ["Machine learning", "Backend engineering", "Speech technology", "LoRa", "ESP32", "AWS"],
};

export default function HomePage() {
  return (
    <>
      <script
        type="application/ld+json"
        // Escape "<" so no string in the data can close the script tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(personJsonLd).replace(/</g, "\\u003c") }}
      />
      <HomeChapters />
    </>
  );
}

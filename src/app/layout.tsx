import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif, Noto_Sans_Devanagari } from "next/font/google";
import { profile } from "@/content/profile";
import { SITE_URL } from "@/lib/utils";
import { Footer } from "@/components/Footer";
import { Providers } from "./providers";
import "./globals.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });
const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  display: "swap",
});
// Only the G2P visuals use Devanagari, so it is not preloaded: the browser
// fetches it when those words first render.
const notoDeva = Noto_Sans_Devanagari({
  variable: "--font-noto-deva",
  subsets: ["devanagari"],
  weight: ["400", "500"],
  display: "swap",
  preload: false,
});

const description =
  "Kushal KV is a software engineer working on ML and backends: HALO, a LoRa wearable for first responders; multilingual G2P at Samsung R&D; backend work at Amazon.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${profile.name} · Software engineer`, template: `%s · ${profile.name}` },
  description,
  applicationName: profile.name,
  authors: [{ name: profile.name, url: SITE_URL }],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: profile.name,
    title: `${profile.name} · Software engineer`,
    description,
    locale: "en_IN",
  },
  twitter: { card: "summary_large_image", title: `${profile.name} · Software engineer`, description },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: "#0a0b0d",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geist.variable} ${geistMono.variable} ${instrumentSerif.variable} ${notoDeva.variable}`}
    >
      <body>
        {/* Vercel Analytics and Speed Insights only exist on Vercel; elsewhere
            their scripts 404 and would put errors in the console. */}
        <Providers analytics={Boolean(process.env.VERCEL)}>
          {children}
          <Footer />
        </Providers>
      </body>
    </html>
  );
}

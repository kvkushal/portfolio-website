import type { Metadata } from "next";
import { Lab } from "@/features/lab";

export const metadata: Metadata = {
  title: "Lab",
  description:
    "Tools built around the HALO and G2P projects: a LoRa airtime calculator, a PPG filter playground, a three-stage fall detector and phoneme folding.",
  alternates: { canonical: "/lab" },
};

export default function LabPage() {
  return <Lab />;
}

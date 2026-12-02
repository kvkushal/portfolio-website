import type { Metadata } from "next";
import { WorkIndex } from "@/features/work/WorkIndex";

export const metadata: Metadata = {
  title: "Projects",
  description:
    "All of Kushal KV's projects: HALO, multilingual G2P, DetectAI, ScamShield, Aadhaar N.E.X.U.S, HLS Monitor, PlantasticCare and the F1 Race Predictor.",
  alternates: { canonical: "/work" },
};

export default function WorkIndexPage() {
  return <WorkIndex />;
}

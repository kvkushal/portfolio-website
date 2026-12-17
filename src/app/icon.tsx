import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { Monogram, MONOGRAM_FONT } from "@/features/home/og/Monogram";

/** The favicon: a K monogram (see Monogram.tsx). 64 px stays sharp in high-density browser tabs. */
export const size = { width: 64, height: 64 };
export const contentType = "image/png";

const serif = await readFile(join(process.cwd(), MONOGRAM_FONT));

export default function Icon() {
  return new ImageResponse(<Monogram px={size.width} />, {
    ...size,
    fonts: [{ name: "Instrument Serif", data: serif, style: "italic", weight: 400 }],
  });
}

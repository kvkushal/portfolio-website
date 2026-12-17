import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { Monogram, MONOGRAM_FONT } from "@/features/home/og/Monogram";

/** The home-screen icon on iPhone and iPad: the same K monogram at 180 px. */
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

const serif = await readFile(join(process.cwd(), MONOGRAM_FONT));

export default function AppleIcon() {
  return new ImageResponse(<Monogram px={size.width} />, {
    ...size,
    fonts: [{ name: "Instrument Serif", data: serif, style: "italic", weight: 400 }],
  });
}

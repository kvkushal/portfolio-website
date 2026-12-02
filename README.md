# Kushal KV · portfolio

Source for [kushalkv.vercel.app](https://kushalkv.vercel.app).

On a laptop the home page is a 3D night garage. A pit wall of monitors shows the projects, and the workbench holds HALO, a LoRa wearable for first responders. Scrolling moves the camera from shot to shot like laps on a timing tower. Phones, browsers without WebGL and visitors who prefer reduced motion get a lighter version with pre-rendered stills of the same scenes.

Chip, the small robot in the corner, answers questions about my work over a "team radio". Its answers come from Gemini and are limited to what the site covers.

## Stack

- Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4
- three.js through React Three Fiber and drei, with postprocessing
- GSAP and Lenis for scroll and motion, zustand for state
- Web Audio for the sound design, all synthesized in code
- Gemini (`@google/genai`) behind one API route for Chip
- Blender 5.3 scripts for the garage and the HALO hardware models, compressed with gltf-transform
- Vitest and Playwright
- Hosted on Vercel, with Vercel Web Analytics and Speed Insights

## Running it locally

Requires Node 24 (see `.nvmrc` or `mise.toml`).

```sh
npm ci
npm run dev        # http://127.0.0.1:3000
```

Chip's free-text answers need a Gemini API key in `.env.local`:

```sh
GEMINI_API_KEY=your-key
```

Without it the site still works, and Chip answers its suggested questions.

Other scripts:

```sh
npm run check      # lint, typecheck, unit tests and a production build
npm run e2e        # Playwright smoke tests in Chromium, WebKit, Firefox and two phones
npm run assets:garage   # rebuild the garage model (needs Blender on the PATH)
npm run assets:halo     # rebuild the HALO hardware models
```

`?tier=full` or `?tier=lite` forces the 3D or the light version.

## Layout

- `src/app` routes: home, `/work` and a page per project, `/lab`, `/privacy`, and `/api/chat`
- `src/features/scene` the 3D garage, camera rail and in-scene screens
- `src/features/home` the home chapters and their overlays
- `src/features/projects` case study pages and the project screens
- `src/features/halo-sim` a simulator of the HALO command center
- `src/features/radio`, `src/features/chip` the team radio and its mascot
- `src/features/lab` interactive tools from HALO and G2P
- `src/lib/sound` the sound engine and cues
- `src/content` every project, number and line of copy
- `blender` the scripts that build the 3D models

## Credits

HALO was a team capstone project with Hemanth Raj MV and Rohan R at BMS College of Engineering. Textures and HDRIs are CC0 from Poly Haven (listed in `assets-src/ASSET-MANIFEST.md`). Fonts are Geist, Geist Mono, Instrument Serif and Noto Sans Devanagari, under the SIL Open Font License.

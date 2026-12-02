"use client";

import { gsap } from "gsap";
import { CustomEase } from "gsap/CustomEase";
import { ScrambleTextPlugin } from "gsap/ScrambleTextPlugin";
import { ScrollTrigger } from "gsap/ScrollTrigger";

/**
 * Register GSAP plugins once. Import gsap and plugins from this module only, so
 * registration always happens before use. Only the plugins the site uses are
 * registered (ScrollTrigger for the rail, ScrambleText for signal text,
 * CustomEase for the named eases); add one here when a feature needs it.
 */
let registered = false;

if (typeof window !== "undefined" && !registered) {
  gsap.registerPlugin(ScrollTrigger, CustomEase, ScrambleTextPlugin);
  CustomEase.create("expoOut", "0.16, 1, 0.3, 1");
  CustomEase.create("quartInOut", "0.76, 0, 0.24, 1");
  // Signal "lock-in": fast settle with a tiny overshoot.
  CustomEase.create("lock", "M0,0 C0.2,0.7 0.32,1.04 0.5,1.02 0.7,1 0.85,1 1,1");
  gsap.defaults({ ease: "expoOut", duration: 0.7 });
  registered = true;
}

export { CustomEase, gsap, ScrambleTextPlugin, ScrollTrigger };

import { createContext } from "react";

/** Wall-clock seconds at simulation time 0, for charts that put ticks on round clock times. */
export const ClockOffsetContext = createContext(0);

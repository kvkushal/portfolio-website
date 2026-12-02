import { initBotId } from "botid/client/core";

// Bot protection for the team radio (Vercel BotID, Basic level, free on all
// plans). Vercel routes the challenge itself; a local production build has
// no challenge route, and a protected fetch would fail there. So this runs
// only in Vercel builds made with RADIO_BOTID=on (NEXT_PUBLIC_BOTID is set in
// next.config.ts), and /api/chat checks the verdict under the same flag.
if (process.env.NEXT_PUBLIC_BOTID === "on") {
  initBotId({ protect: [{ path: "/api/chat", method: "POST" }] });
}
